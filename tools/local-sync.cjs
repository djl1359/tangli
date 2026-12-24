"use strict";

// local-sync.cjs — 官方升级对比与本机定制合并工具
//
// 背景：本机 tangli 在官方源码上做了多项定制（桌面双击隐藏图标、拖动人物到荷叶、
// 随音乐跃出水面、版本自动提升）。官方发布新版本时，直接覆盖会丢失这些定制。
// 本工具以「官方基线快照 + 三方合并」的方式解决该问题：
//
//   .local-sync/baseline-v1.3.0/   官方 v1.3.0 的干净源码（基线）
//   .local-sync/state.json         基线/版本/文件分类状态
//   .local-sync/reports/           对比记录（Markdown + unified diff）
//   .local-sync/previews/          sync 的合并预览（默认不落盘到项目）
//   .local-sync/backups/           --apply 前的自动备份
//
// 命令：
//   node tools/local-sync.cjs status
//   node tools/local-sync.cjs diff
//   node tools/local-sync.cjs check
//   node tools/local-sync.cjs init   --archive <zip> --version <x.y.z>
//   node tools/local-sync.cjs sync   [--version X | --archive <zip>] [--apply] [--force] [--json]
//   node tools/local-sync.cjs rebase --archive <zip> --version <x.y.z>
//   node tools/local-sync.cjs restore --backup <.local-sync/backups/...> [--json]
//
// sync 默认只做 dry-run：下载官方新版 → 生成对比记录 → 三方合并到预览目录。
// 只有显式 --apply 且无冲突时才会把合并结果写入项目并自动备份。
// --json 在 stdout 末尾追加一行 TANGLI_SYNC_RESULT:<json>，供更新中心主进程解析；
// restore 从 applyMerge 生成的备份恢复项目文件与旧基线，用于升级后校验失败时回退。

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { merge3 } = require("./merge3.cjs");
const { resolveConflict, transplantUpstreamChanges } = require("./conflict-resolve.cjs");

const root = path.resolve(__dirname, "..");
const syncDir = path.join(root, ".local-sync");
const stateFile = path.join(syncDir, "state.json");
const reportsDir = path.join(syncDir, "reports");
const previewsDir = path.join(syncDir, "previews");
const backupsDir = path.join(syncDir, "backups");

const REPO = "devin2255/tangli";
const RESULT_PREFIX = "TANGLI_SYNC_RESULT:";
// 本机已知：子进程退出码 0xC0000409 是误报，stdout 才是可靠信号。
const FAKE_EXIT = 3221226505;
const okExit = (r) => r.status === 0 || r.status === FAKE_EXIT;
// dist 为构建产物目录：其中的 payload/app.asar 会被 Electron 的 asar 文件系统
// 当成归档目录解析，三方合并复制本机新增文件时报「ENOENT, not found in ...app.asar」；
// 且构建产物不属于源码定制，不应进入合并预览或升级前备份。
const IGNORED_DIRS = new Set(["node_modules", ".git", ".local-sync", "dist"]);
const IGNORED_FILE_RE = /\.bak(?:-|$)|(?:^|-)smoke\.log$|^verify-.*\.log$/i;
const VERSION_FILES = new Set(["package.json", "package-lock.json"]);
const VERSION_MARK = "__LOCAL_VERSION__";

// 非功能性文件的冲突解算策略：这些文件三方合并出现冲突时不阻塞升级。
//   local    —— 本机维护的说明文档，保留本机版本（避免丢失定制说明）；
//   upstream —— 自动生成的下载统计数据，采用官方新版。
// 核心源码、配置与资源文件一律不作策略解算，有冲突仍禁止自动应用。
const CONFLICT_POLICY = Object.freeze({
  "README.md": "local",
  "docs/downloads/chart.svg": "upstream",
  "docs/downloads/history.json": "upstream",
});
function conflictPolicy(rel) {
  return CONFLICT_POLICY[String(rel).replace(/\\/g, "/")] || "";
}

const DESCRIPTIONS = {
  "desk-input.cs": "桌面双击切换系统图标 + 退出恢复",
  "main.js": "桌面图标恢复协议（stopDeskInput）",
  "preload.js": "拖动人物到荷叶：桌面可拖拽区域桥接",
  "web/pond.js": "拖动人物到荷叶 + 随音乐跃出水面",
  "package.json": "本地版本号（1.3.1 起）",
  "package-lock.json": "本地版本号（1.3.1 起）",
  "start-tangli.cmd": "本地启动脚本：版本检查 + Electron 启动",
  "tools/local-version.cjs": "源码指纹驱动的版本自动提升",
  "local-version.json": "版本状态与提升历史",
  "本地定制说明.md": "本地定制功能说明",
  "tools/local-sync.cjs": "官方升级对比与本机定制合并工具",
};

// ---------- 基础工具 ----------

function run(cmd, args, opts = {}) {
  const { allowMissing = false, ...spawnOpts } = opts;
  let r;
  try {
    r = spawnSync(cmd, args, {
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 128 * 1024 * 1024,
      ...spawnOpts,
    });
  } catch (e) {
    if (allowMissing) return { status: -1, stdout: "", stderr: "", error: e };
    throw e;
  }
  if (r.error && !allowMissing) throw r.error;
  return {
    status: r.status == null ? -1 : r.status,
    stdout: r.stdout || "",
    stderr: r.stderr || "",
    error: r.error,
  };
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function listFiles(dir, prefix = "") {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const rel = prefix ? prefix + "/" + entry.name : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(path.join(dir, entry.name), rel));
    else if (entry.isFile() && !IGNORED_FILE_RE.test(entry.name)) out.push(rel);
  }
  return out.sort();
}

function hashFile(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function copyFile(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function copyDir(src, dst) {
  for (const rel of listFiles(src)) copyFile(path.join(src, rel), path.join(dst, rel));
}

function describe(rel) {
  return DESCRIPTIONS[rel] || "";
}

// ---------- 状态与基线 ----------

function requireState() {
  if (!fs.existsSync(stateFile)) {
    throw new Error("尚未建立官方基线，请先运行：node tools/local-sync.cjs init --archive <zip> --version <x.y.z>");
  }
  const state = readJson(stateFile);
  // state.json 的 localVersion 可能陈旧（版本实际由 local-version.cjs 指纹机制提升）。
  // 三方合并用 restoreVersionText 还原 package.json 版本号时必须使用当前真实版本，
  // 否则升级原版基础会把定制版号回退到旧值，造成版本倒退。
  try {
    const current = readJson(path.join(root, "package.json")).version;
    if (current) state.localVersion = current;
  } catch (_) {}
  return state;
}

function baselineDir(state) {
  const rel = state.baseline.path || `.local-sync/baseline-v${state.baseline.version}`;
  return path.resolve(root, rel);
}

function normalizeVersionText(text) {
  try {
    const j = JSON.parse(text);
    j.version = VERSION_MARK;
    if (j.packages && j.packages[""]) j.packages[""].version = VERSION_MARK;
    return JSON.stringify(j, null, 2) + "\n";
  } catch (_) {
    return text;
  }
}

function restoreVersionText(text, version) {
  return text.split(VERSION_MARK).join(version);
}

function findPython() {
  // 某些环境里 python --version 输出被拦截，改用可执行的 -c 探针。
  for (const cmd of ["python", "py", "python3"]) {
    const r = run(cmd, ["-c", "print('ok')"], { allowMissing: true });
    if (/ok/.test(r.stdout)) return cmd;
  }
  throw new Error("未找到 Python（解压官方源码包需要 Python 的 zipfile 模块）");
}

function findCurl() {
  for (const cmd of ["curl.exe", "curl"]) {
    const r = run(cmd, ["--version"], { allowMissing: true });
    if (/curl/i.test(r.stdout)) return cmd;
  }
  return null;
}

const PY_EXTRACT = [
  "import sys, zipfile, os",
  "src, dst = sys.argv[1], sys.argv[2]",
  "z = zipfile.ZipFile(src)",
  "names = z.namelist()",
  "root = (names[0].split('/')[0] + '/') if names and '/' in names[0] else ''",
  "n = 0",
  "for info in z.infolist():",
  "    name = info.filename",
  "    if root and not name.startswith(root): continue",
  "    rel = name[len(root):] if root else name",
  "    if not rel or 'node_modules' in rel.split('/'): continue",
  "    target = os.path.join(dst, rel.replace('/', os.sep))",
  "    if info.is_dir():",
  "        os.makedirs(target, exist_ok=True)",
  "    else:",
  "        os.makedirs(os.path.dirname(target), exist_ok=True)",
  "        with open(target, 'wb') as f:",
  "            f.write(z.read(info))",
  "        n += 1",
  "print('EXTRACTED', n)",
].join("\n");

function extractArchive(archive, dest) {
  if (!fs.existsSync(archive)) throw new Error("源码包不存在：" + archive);
  fs.mkdirSync(dest, { recursive: true });
  const r = run(findPython(), ["-c", PY_EXTRACT, archive, dest]);
  if (!/EXTRACTED/.test(r.stdout)) throw new Error("解压失败：" + (r.stderr || r.stdout).slice(0, 800));
  return r.stdout.trim();
}

function classify(state) {
  const baseDir = baselineDir(state);
  const base = listFiles(baseDir);
  const local = listFiles(root);
  const baseSet = new Set(base);
  const localSet = new Set(local);
  const modified = [], same = [], deleted = [], added = [];

  for (const rel of base) {
    if (!localSet.has(rel)) { deleted.push(rel); continue; }
    const bp = path.join(baseDir, rel), lp = path.join(root, rel);
    if (hashFile(bp) === hashFile(lp)) same.push(rel);
    else modified.push(rel);
  }
  for (const rel of local) if (!baseSet.has(rel)) added.push(rel);

  return { base, local, baseSet, localSet, modified, same, deleted, added };
}

// ---------- 差异与合并 ----------

function unifiedDiff(oldFile, newFile) {
  const rel = (f) => path.relative(root, f).replace(/\\/g, "/");
  const args = ["diff", "--no-index", "--unified=3", "--",
    fs.existsSync(oldFile) ? rel(oldFile) : os.devNull,
    fs.existsSync(newFile) ? rel(newFile) : os.devNull];
  const r = run("git", args, { cwd: root, allowMissing: true });
  if (r.status < 0) return "(git 不可用，无法生成 diff)\n";
  return r.stdout;
}

function diffStat(text) {
  let add = 0, del = 0;
  for (const line of text.split(/\r?\n/)) {
    if (/^\+\+\+|^---/.test(line)) continue;
    if (line.startsWith("+")) add++;
    else if (line.startsWith("-")) del++;
  }
  return { add, del };
}

// git merge-file 不做行尾归一化：本机源码为 CRLF、官方基线为 LF 时，
// 会把整份文件判成「双方都改过」，产生整文件冲突（升级原版基础因此失败）。
// 合并前统一归一化为 LF，输出再还原本机行尾风格。
function normalizeEol(text) {
  return String(text == null ? "" : text).replace(/\r\n/g, "\n");
}
function restoreEol(text, sample) {
  const out = String(text == null ? "" : text);
  return String(sample || "").includes("\r\n") ? out.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n") : out;
}

function threeWayMerge(baseText, localText, upstreamText, label) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-merge-"));
  const a = path.join(tmp, "local");
  const o = path.join(tmp, "base");
  const b = path.join(tmp, "upstream");
  const labels = { local: label + "（本机）", base: label + "（官方基线）", upstream: label + "（官方新版）" };
  const base = normalizeEol(baseText), local = normalizeEol(localText), upstream = normalizeEol(upstreamText);
  try {
    fs.writeFileSync(a, local, "utf8");
    fs.writeFileSync(o, base, "utf8");
    fs.writeFileSync(b, upstream, "utf8");
    // 优先用 git merge-file；但源码版从桌面/IDE 启动时 PATH 里不一定有 git，
    // 失败时回退到内置的纯 JS 三方合并，保证「升级原版基础」不依赖外部命令。
    const r = run("git", ["merge-file", "-p", "--diff3",
      "-L", labels.local, "-L", labels.base, "-L", labels.upstream,
      a, o, b], { cwd: root, allowMissing: true });
    if (!r.error && r.status >= 0 && (r.stdout || !r.stderr)) {
      // 不依赖退出码（本机恒为误报码），直接检测冲突标记。
      const count = (r.stdout.match(/^<{7}/gm) || []).length;
      return { text: restoreEol(r.stdout, localText), conflicts: count > 0, count };
    }
    const merged = merge3(base, local, upstream, labels);
    return { text: restoreEol(merged.text, localText), conflicts: merged.conflicts > 0, count: merged.conflicts };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
  }
}

// ---------- 报告 ----------

function table(rows) {
  if (!rows.length) return "_（无）_\n";
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
  const line = (cells) => "| " + cells.map((c, i) => String(c).padEnd(widths[i])).join(" | ") + " |";
  const out = [line(rows[0]), "| " + widths.map((w) => "-".repeat(w)).join(" | ") + " |"];
  for (const r of rows.slice(1)) out.push(line(r));
  return out.join("\n") + "\n";
}

function generateDiffReport(state) {
  const c = classify(state);
  const dir = path.join(reportsDir, "diff-" + stamp());
  const diffDir = path.join(dir, "diffs");
  fs.mkdirSync(diffDir, { recursive: true });
  const baseDir = baselineDir(state);

  const rows = [["文件", "类型", "+行", "-行", "说明"]];
  for (const rel of c.modified) {
    const text = unifiedDiff(path.join(baseDir, rel), path.join(root, rel));
    const st = diffStat(text);
    fs.writeFileSync(path.join(diffDir, rel.replace(/[\\/]/g, "_") + ".diff"), text, "utf8");
    rows.push([rel, "本机修改", "+" + st.add, "-" + st.del, describe(rel)]);
  }
  for (const rel of c.added) rows.push([rel, "本机新增", "", "", describe(rel)]);
  for (const rel of c.deleted) rows.push([rel, "本机缺失", "", "", "官方基线中存在，本机已删除"]);

  const md = [
    "# 塘里 · 本机定制对比记录",
    "",
    "- 生成时间：" + new Date().toLocaleString("zh-CN"),
    "- 官方基线：**v" + state.baseline.version + "**（" + state.baseline.tag + "）",
    "- 本机版本：**" + state.localVersion + "**",
    "- 基线路径：`" + state.baseline.path + "`",
    "- 跟踪文件：" + c.base.length + " 个；未改动 " + c.same.length + " 个",
    "",
    "## 本机相对官方基线的变更",
    "",
    table(rows),
    "## 逐文件 diff",
    "",
    "完整 unified diff 见 `diffs/` 目录，文件名把路径分隔符替换为 `_`。",
    "",
  ].join("\n");
  fs.writeFileSync(path.join(dir, "local-vs-official.md"), md, "utf8");
  return { dir, md, classify: c };
}

async function fetchLatest() {
  const url = "https://api.github.com/repos/" + REPO + "/releases/latest";
  const res = await fetch(url, {
    headers: { "User-Agent": "tangli-local-sync", Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error("GitHub API 返回 HTTP " + res.status);
  const j = await res.json();
  const tag = String(j.tag_name || "");
  return {
    version: tag.replace(/^v/, ""),
    tag,
    publishedAt: j.published_at || "",
    url: j.html_url || "",
    body: (j.body || "").slice(0, 4000),
  };
}

// 校验 zip 是否完整（中央目录可读且所有条目 CRC 通过）。
// 之前只看「文件大于 1MB」就当作下载成功，网络中途断开留下的半截包会被
// 误判成功，随后解压报 BadZipFile，导致升级预览失败。
function archiveIsComplete(file) {
  if (!file || !fs.existsSync(file)) return false;
  try {
    if (fs.statSync(file).size < 1024 * 1024) return false;
    const py = findPython();
    const r = run(py, ["-c",
      "import sys, zipfile; z=zipfile.ZipFile(sys.argv[1]); print('OK' if z.testzip() is None else 'BAD')", file],
      { allowMissing: true });
    return /OK/.test(r.stdout);
  } catch (_) {
    return false;
  }
}

async function downloadArchive(version, dest, tag) {
  // 复用已完整下载的源码包：更新中心先 dry-run 再 --apply，避免重复下载。
  if (archiveIsComplete(dest)) {
    console.log("已存在完整的官方源码包，直接复用。");
    return;
  }
  const t = tag || ("v" + version);
  const url = "https://codeload.github.com/" + REPO + "/zip/refs/tags/" + encodeURIComponent(t);
  const part = dest + ".part";
  const cleanup = () => { try { fs.rmSync(part, { force: true }); } catch (_) {} };
  let lastError = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    cleanup();
    const curl = findCurl();
    if (curl) {
      run(curl, ["--ssl-no-revoke", "--fail", "--location", "--retry", "5", "--retry-all-errors",
        "--connect-timeout", "30", "--max-time", "1200", "--output", part, url],
        { timeout: 1260000, allowMissing: true });
      if (archiveIsComplete(part)) {
        fs.renameSync(part, dest);
        return;
      }
      lastError = "curl 下载不完整";
    }
    // fallback: Node fetch（同样先写 .part，校验完整后再原子改名）。
    try {
      const res = awaitFetch(url);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(part, buf);
      if (archiveIsComplete(part)) {
        fs.renameSync(part, dest);
        return;
      }
      lastError = "fetch 下载不完整";
    } catch (e) {
      lastError = (e && e.message) || String(e);
    }
  }
  cleanup();
  throw new Error("下载官方源码包失败或文件不完整（" + lastError + "），请检查网络后重试");
}

// Node 18+ 内置 fetch；用 promise 包装避免顶层 await 兼容问题
function awaitFetch(url) {
  return fetch(url, { signal: AbortSignal.timeout(600000) });
}

function buildMerge(state, upstreamDir, upstreamVersion, tag) {
  const baseDir = baselineDir(state);
  const c = classify(state);
  const dir = path.join(previewsDir, "sync-" + stamp());
  const upstreamFiles = listFiles(upstreamDir);
  const mergedDir = path.join(dir, "merged");
  const conflictDir = path.join(dir, "conflicts");
  fs.mkdirSync(conflictDir, { recursive: true });

  copyDir(upstreamDir, mergedDir);

  const localSet = c.localSet;
  const mergedRows = [];
  const conflicts = [];
  const resolved = [];
  const preserved = [];

  for (const rel of upstreamFiles) {
    const bp = path.join(baseDir, rel);
    const up = path.join(upstreamDir, rel);
    const mp = path.join(mergedDir, rel);
    if (fs.existsSync(bp) && c.modified.includes(rel)) {
      let b = fs.readFileSync(bp, "utf8");
      let l = fs.readFileSync(path.join(root, rel), "utf8");
      let u = fs.readFileSync(up, "utf8");
      const managed = VERSION_FILES.has(rel);
      if (managed) { b = normalizeVersionText(b); l = normalizeVersionText(l); u = normalizeVersionText(u); }
      const res = threeWayMerge(b, l, u, rel);
      let out = res.text;
      // 冲突解算顺序：白名单策略 → 结构化语义解算 → 官方增量移植。
      // 核心源码只在解算器明确覆盖的稳定定制点上自动解算，其余仍如实上报冲突。
      let strategy = "";
      if (res.conflicts) {
        const policy = conflictPolicy(rel);
        if (policy === "local") { out = l; strategy = "按策略保留本机"; }
        else if (policy === "upstream") { out = u; strategy = "按策略采用官方新版"; }
        else {
          const structured = resolveConflict(rel, out);
          const solved = structured || transplantUpstreamChanges(rel, { base: b, local: l, upstream: u });
          if (solved && !/^<{7}/m.test(solved.text)) {
            out = solved.text;
            strategy = solved.strategy;
          }
        }
      }
      if (managed) out = restoreVersionText(out, state.localVersion);
      fs.mkdirSync(path.dirname(mp), { recursive: true });
      fs.writeFileSync(mp, out, "utf8");
      mergedRows.push([rel, res.conflicts ? (strategy || "有冲突") : "自动合并", describe(rel)]);
      if (res.conflicts) {
        if (strategy) {
          resolved.push({ file: rel, policy: strategy, hint: res.count + " 处" });
        } else {
          conflicts.push({ file: rel, kind: "内容冲突", hint: res.count + " 处" });
          fs.writeFileSync(path.join(conflictDir, rel.replace(/[\\/]/g, "_") + ".txt"), out, "utf8");
        }
      }
    } else if (c.modified.includes(rel)) {
      mergedRows.push([rel, "采用官方新版", describe(rel)]);
    }
  }

  for (const rel of c.added) {
    const mp = path.join(mergedDir, rel);
    if (fs.existsSync(mp)) {
      conflicts.push({ file: rel, kind: "新增冲突", hint: "本机新增文件与官方新版同名" });
      fs.writeFileSync(path.join(conflictDir, rel.replace(/[\\/]/g, "_") + ".local"), fs.readFileSync(path.join(root, rel)));
    } else {
      copyFile(path.join(root, rel), mp);
      mergedRows.push([rel, "保留本机新增", describe(rel)]);
    }
  }

  // 官方删除但本机保留未修改的文件：不删本机文件，写回预览并标注
  for (const rel of c.base) {
    if (!upstreamFiles.includes(rel) && localSet.has(rel) && !c.modified.includes(rel)) {
      copyFile(path.join(root, rel), path.join(mergedDir, rel));
      preserved.push(rel);
    }
  }

  const officialRows = [["文件", "变更", "说明"]];
  const baseSet = c.baseSet;
  for (const rel of upstreamFiles) {
    if (!baseSet.has(rel)) officialRows.push([rel, "官方新增", ""]);
    else if (hashFile(path.join(baseDir, rel)) !== hashFile(path.join(upstreamDir, rel))) officialRows.push([rel, "官方修改", ""]);
  }
  for (const rel of c.base) if (!upstreamFiles.includes(rel)) officialRows.push([rel, "官方删除", "本机保留（未自动删除）"]);

  const md = [
    "# 塘里 · 官方升级对比与合并记录",
    "",
    "- 生成时间：" + new Date().toLocaleString("zh-CN"),
    "- 官方基线：**v" + state.baseline.version + "**",
    "- 官方新版：**v" + upstreamVersion + "**（" + tag + "）",
    "- 本机版本：**" + state.localVersion + "**",
    "- 合并预览：`" + path.relative(root, dir).replace(/\\/g, "/") + "/merged`",
    "- 冲突数量：**" + conflicts.length + "**" + (conflicts.length ? "（存在冲突，禁止自动应用，需人工处理）" : "（可安全应用）"),
    "- 按策略自动解算：**" + resolved.length + "** 个非功能性文件冲突（详见第五节）",
    "",
    "## 一、官方版本的变更（v" + state.baseline.version + " → v" + upstreamVersion + "）",
    "",
    table(officialRows),
    "## 二、本机定制清单（相对 v" + state.baseline.version + "）",
    "",
    table((() => { const r = [["文件", "类型", "说明"]]; for (const rel of c.modified) r.push([rel, "本机修改", describe(rel)]); for (const rel of c.added) r.push([rel, "本机新增", describe(rel)]); for (const rel of c.deleted) r.push([rel, "本机缺失", ""]); return r; })()),
    "## 三、合并结果",
    "",
    "共 " + (upstreamFiles.length + c.added.length) + " 个文件：自动合并 " +
      mergedRows.filter((r) => r[1] === "自动合并").length + " 个，冲突自动解算 " +
      resolved.length + " 个，保留本机新增 " +
      mergedRows.filter((r) => r[1] === "保留本机新增").length + " 个，官方原样 " +
      (upstreamFiles.length - mergedRows.filter((r) => r[1] === "自动合并" || r[1] === "采用官方新版" || resolved.some((x) => x.file === r[0])).length) + " 个。",
    "",
    table(mergedRows),
    "## 四、冲突详情",
    "",
    conflicts.length ? table([["文件", "类型", "详情"], ...conflicts.map((x) => [x.file, x.kind, x.hint])]) : "_无冲突_",
    "",
    "## 五、按策略自动解算的冲突",
    "",
    resolved.length ? table([["文件", "策略", "详情"], ...resolved.map((x) => [x.file,
      x.policy === "local" ? "保留本机版本" : x.policy === "upstream" ? "采用官方新版" : x.policy, x.hint])]) : "_无_",
    "",
    preserved.length ? "## 六、保留项\n\n以下文件官方已删除或本机缺失，本工具未自动删除，请人工确认：\n\n" + preserved.map((x) => "- `" + x + "`").join("\n") + "\n" : "",
    "应用方式：`node tools/local-sync.cjs sync --version " + upstreamVersion + " --apply`（仅在无冲突时允许）。",
    "",
  ].join("\n");
  fs.writeFileSync(path.join(dir, "upgrade-report.md"), md, "utf8");

  return { dir, mergedDir, upstreamDir, conflicts, resolved, md, classify: c, officialRows };
}

// 同步随包发布的权威基线常量：安装版不包含 .local-sync/state.json，
// 检查更新窗口与设置面板依赖 upstream-baseline.js 的 FALLBACK_BASELINE。
// 升级官方基线后若不更新此常量，安装版会一直显示旧基线版本。
function syncBaselineManifest(version, tag) {
  const target = path.join(root, "upstream-baseline.js");
  try {
    const text = fs.readFileSync(target, "utf8");
    const cleanVersion = String(version).replace(/^v/, "");
    const cleanTag = cleanVersion ? "v" + cleanVersion : String(tag);
    const updated = text.replace(
      /(\/\/ BEGIN BASELINE MANIFEST\s*\n)const FALLBACK_BASELINE = Object\.freeze\(\{ version: "[^"]+", tag: "[^"]+" \}\);/,
      '$1const FALLBACK_BASELINE = Object.freeze({ version: "' + cleanVersion + '", tag: "' + cleanTag + '" });'
    );
    if (updated === text) return "no-manifest-marker";
    fs.writeFileSync(target, updated, "utf8");
    return "ok";
  } catch (e) {
    return "skipped(" + (e && e.message ? e.message : String(e)) + ")";
  }
}

function applyMerge(plan, state, upstreamVersion, tag) {
  if (plan.conflicts.length) throw new Error("存在 " + plan.conflicts.length + " 处冲突，已拒绝自动应用。请先查看 " + path.join(plan.dir, "upgrade-report.md"));
  const backup = path.join(backupsDir, "pre-sync-" + stamp());
  fs.mkdirSync(backup, { recursive: true });
  const files = listFiles(root);
  for (const rel of files) copyFile(path.join(root, rel), path.join(backup, rel));

  for (const rel of listFiles(plan.mergedDir)) copyFile(path.join(plan.mergedDir, rel), path.join(root, rel));

  // 先记录旧基线，再覆盖 state.baseline（原实现顺序颠倒，导致 history.from 错误地等于新版本）。
  const previousBaseline = String((state.baseline && state.baseline.version) || "");
  const newBaseRel = ".local-sync/baseline-v" + upstreamVersion;
  const newBaseDir = path.resolve(root, newBaseRel);
  copyDir(plan.upstreamDir, newBaseDir);
  state.baseline = {
    version: upstreamVersion,
    tag,
    path: newBaseRel,
    source: "https://github.com/" + REPO,
    capturedAt: new Date().toISOString(),
  };
  state.history.push({
    from: previousBaseline,
    to: upstreamVersion,
    at: new Date().toISOString(),
    backup: path.relative(root, backup).replace(/\\/g, "/"),
    report: path.relative(root, path.join(plan.dir, "upgrade-report.md")).replace(/\\/g, "/"),
  });
  writeJson(stateFile, state);

  // 随包基线常量同步，保证安装版与源码版显示一致。
  const manifest = syncBaselineManifest(upstreamVersion, tag);

  // 源码变化后由版本脚本自动 +1
  const vres = run(process.execPath, [path.join(root, "tools", "local-version.cjs")], { cwd: root, allowMissing: true });
  const after = readJson(stateFile);
  try {
    after.localVersion = readJson(path.join(root, "package.json")).version;
    writeJson(stateFile, after);
  } catch (_) {}
  return { backup, versionScript: okExit(vres) || /bump/i.test(vres.stdout) ? "ok" : "skipped(" + vres.status + ")", baselineManifest: manifest };
}

// ---------- 命令 ----------

function cmdStatus() {
  const state = requireState();
  const c = classify(state);
  console.log("官方基线 : v" + state.baseline.version + " (" + state.baseline.tag + ")");
  console.log("本机版本 : " + state.localVersion);
  console.log("基线路径 : " + state.baseline.path);
  console.log("跟踪文件 : " + c.base.length + " 个");
  console.log("本机修改 : " + c.modified.length + " 个 -> " + (c.modified.join(", ") || "无"));
  console.log("本机新增 : " + c.added.length + " 个 -> " + (c.added.join(", ") || "无"));
  console.log("本机缺失 : " + c.deleted.length + " 个 -> " + (c.deleted.join(", ") || "无"));
  if (state.history && state.history.length) {
    console.log("同步历史 : " + state.history.length + " 次，最近 " + JSON.stringify(state.history[state.history.length - 1]));
  }
}

function cmdDiff() {
  const state = requireState();
  const r = generateDiffReport(state);
  console.log("对比记录已生成：" + path.relative(root, r.dir).replace(/\\/g, "/"));
  console.log("  报告：" + path.relative(root, path.join(r.dir, "local-vs-official.md")).replace(/\\/g, "/"));
  console.log("  修改文件：" + r.classify.modified.length + "，新增：" + r.classify.added.length + "，缺失：" + r.classify.deleted.length);
}

async function cmdCheck() {
  const state = requireState();
  const latest = await fetchLatest();
  console.log("官方基线 : v" + state.baseline.version);
  console.log("本机版本 : " + state.localVersion);
  console.log("官方最新 : v" + latest.version + " (" + latest.tag + ")");
  console.log("发布时间 : " + latest.publishedAt);
  console.log("发布页面 : " + latest.url);
  console.log("是否有新版本 : " + (latest.version !== state.baseline.version ? "是" : "否（与基线一致）"));
  if (latest.body) console.log("\n发布说明摘录：\n" + latest.body.split("\n").slice(0, 20).join("\n"));
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      if (["apply", "force", "quiet", "json"].includes(key)) out[key] = true;
      else if (i + 1 < argv.length) { out[key] = argv[++i]; }
      else out[key] = true;
    } else out._.push(a);
  }
  return out;
}

function cmdInit(args) {
  if (!args.archive || !args.version) throw new Error("init 需要 --archive <zip> 与 --version <x.y.z>");
  const version = String(args.version).replace(/^v/, "");
  const rel = ".local-sync/baseline-v" + version;
  const dest = path.resolve(root, rel);
  const info = extractArchive(path.resolve(args.archive), dest);
  let pkgVersion = version;
  try { pkgVersion = readJson(path.join(dest, "package.json")).version || version; } catch (_) {}
  const state = {
    schema: 1,
    baseline: {
      version: pkgVersion,
      tag: "v" + version,
      path: rel,
      source: "https://github.com/" + REPO,
      capturedAt: new Date().toISOString(),
    },
    localVersion: readJson(path.join(root, "package.json")).version,
    history: [],
    updatedAt: new Date().toISOString(),
  };
  writeJson(stateFile, state);
  console.log(info);
  console.log("基线已建立：v" + pkgVersion + " -> " + rel);
}

async function cmdSync(args) {
  const state = requireState();
  let version = args.version ? String(args.version).replace(/^v/, "") : null;
  let tag = version ? "v" + version : null;
  let archive = args.archive ? path.resolve(args.archive) : null;

  if (!version && !archive) {
    const latest = await fetchLatest();
    version = latest.version;
    tag = latest.tag;
    console.log("GitHub 检测到官方最新版：v" + version);
  }
  if (archive && !version) throw new Error("使用 --archive 时必须同时提供 --version");
  if (!version) throw new Error("无法确定官方版本");

  if (!archive) {
    archive = path.join(os.tmpdir(), "tangli-official-" + version + ".zip");
    console.log("正在下载官方源码包 v" + version + " ...");
    await downloadArchive(version, archive, tag);
  }
  const planDir = path.join(previewsDir, "src-" + stamp());
  const upstreamDir = path.join(planDir, "upstream");
  console.log("解压官方源码...");
  extractArchive(archive, upstreamDir);

  let upstreamVersion = version;
  try { upstreamVersion = readJson(path.join(upstreamDir, "package.json")).version || version; } catch (_) {}

  console.log("对比并合并本机定制...");
  const plan = buildMerge(state, upstreamDir, upstreamVersion, tag || ("v" + version));
  const report = path.relative(root, path.join(plan.dir, "upgrade-report.md")).replace(/\\/g, "/");
  console.log("升级报告：" + report);
  console.log("官方变更文件：" + Math.max(0, plan.officialRows.length - 1));
  console.log("合并冲突：" + plan.conflicts.length);

  const result = {
    command: "sync", version: upstreamVersion, tag: tag || ("v" + version),
    applied: false, conflicts: plan.conflicts.length,
    resolvedConflicts: Array.isArray(plan.resolved) ? plan.resolved.length : 0, report,
    officialChanges: Math.max(0, plan.officialRows.length - 1),
    preview: path.relative(root, plan.dir).replace(/\\/g, "/"),
    backup: "", baseline: "", baselineManifest: "", versionScript: "", localVersion: "",
  };
  const emitResult = () => { if (args.json) console.log(RESULT_PREFIX + JSON.stringify(result)); };

  if (args.apply) {
    if (plan.conflicts.length && !args.force) {
      console.error("存在冲突，已拒绝 --apply。请查看报告并手动处理后使用 rebase。");
      emitResult();
      process.exitCode = 1;
      return;
    }
    const applied = applyMerge(plan, state, upstreamVersion, tag || ("v" + version));
    result.applied = true;
    result.backup = path.relative(root, applied.backup).replace(/\\/g, "/");
    result.baseline = upstreamVersion;
    result.baselineManifest = applied.baselineManifest;
    result.versionScript = applied.versionScript;
    try { result.localVersion = readJson(path.join(root, "package.json")).version; } catch (_) {}
    console.log("已应用合并结果到 " + root);
    console.log("自动备份：" + result.backup);
    console.log("版本脚本：" + applied.versionScript);
    console.log("随包基线常量：" + applied.baselineManifest);
    console.log("新基线：v" + upstreamVersion);
  } else {
    console.log("这是 dry-run，未修改项目文件。确认报告后加 --apply 应用。");
  }
  emitResult();
}

// 从 applyMerge 生成的备份恢复项目文件与旧基线，供升级后校验失败时回退。
function cmdRestore(args) {
  if (!args.backup) throw new Error("restore 需要 --backup <目录>");
  const backup = path.resolve(root, args.backup);
  const rel = path.relative(backupsDir, backup);
  if (!fs.existsSync(backup) || !fs.statSync(backup).isDirectory()) throw new Error("备份目录不存在");
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("备份目录不在受信任的 backups 目录内");

  const files = listFiles(backup);
  for (const f of files) copyFile(path.join(backup, f), path.join(root, f));

  const state = requireState();
  const last = state.history && state.history[state.history.length - 1];
  const backupRel = path.relative(root, backup).replace(/\\/g, "/");
  if (last && last.backup === backupRel) {
    const previous = String(last.from || "");
    if (/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(previous)) {
      state.baseline = { ...state.baseline, version: previous, tag: "v" + previous,
        path: ".local-sync/baseline-v" + previous };
    }
    state.history = state.history.slice(0, -1);
  }
  try { state.localVersion = readJson(path.join(root, "package.json")).version; } catch (_) {}
  state.updatedAt = new Date().toISOString();
  writeJson(stateFile, state);

  const result = { command: "restore", ok: true, restored: files.length, backup: backupRel,
    baseline: state.baseline.version, localVersion: state.localVersion };
  console.log("已从备份恢复 " + files.length + " 个文件，基线回到 v" + state.baseline.version);
  if (args.json) console.log(RESULT_PREFIX + JSON.stringify(result));
  return result;
}

function cmdRebase(args) {
  if (!args.archive || !args.version) throw new Error("rebase 需要 --archive <zip> 与 --version <x.y.z>");
  const state = requireState();
  const version = String(args.version).replace(/^v/, "");
  const rel = ".local-sync/baseline-v" + version;
  const dest = path.resolve(root, rel);
  const info = extractArchive(path.resolve(args.archive), dest);
  state.baseline = {
    version,
    tag: "v" + version,
    path: rel,
    source: "https://github.com/" + REPO,
    capturedAt: new Date().toISOString(),
  };
  state.updatedAt = new Date().toISOString();
  writeJson(stateFile, state);
  const manifest = syncBaselineManifest(version, "v" + version);
  console.log(info);
  console.log("基线已更新为 v" + version + "（本机源码未改动）");
  console.log("随包基线常量：" + manifest);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0] || "status";
  switch (cmd) {
    case "status": cmdStatus(); break;
    case "diff": cmdDiff(); break;
    case "check": await cmdCheck(); break;
    case "init": cmdInit(args); break;
    case "sync": await cmdSync(args); break;
    case "rebase": cmdRebase(args); break;
    case "restore": cmdRestore(args); break;
    default:
      console.log("用法：node tools/local-sync.cjs <status|diff|check|init|sync|rebase|restore> [options]");
  }
}

main().catch((e) => {
  console.error("ERROR: " + (e && e.message ? e.message : String(e)));
  process.exitCode = 1;
});
