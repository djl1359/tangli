"use strict";

// conflict-resolve.cjs — 三方合并的结构化冲突解算与官方增量移植
//
// 背景：本机在官方基线之上叠加了大量定制（池底日期/时间/农历、拖动人物、
// 鱼跃、未读提醒等）。官方发布新版后，git merge-file 对改动密集的文件
// （如 web/pond.js）会把整份文件判为冲突；对几处双方都修改过的头部声明
// 也会产生语义冲突。本模块提供两类确定性解算：
//
//   1) 结构化冲突块解算（resolveConflict）：按文件语义把 local 与 upstream
//      的冲突块合并（并集、保留本机测试脚本、合并数组、保留本机超时等）。
//   2) 官方增量移植（transplantUpstreamChanges）：当冲突覆盖整份文件时，
//      计算「官方基线 → 官方新版」的最小行差异，把这些差异逐 hunk 移植到
//      本机文件，并保留本机在差异区域内插入的额外行。
//
// 解算失败时返回 null，调用方仍按「有冲突」如实上报，不会静默丢弃定制。

function splitLines(text) {
  const s = String(text == null ? "" : text).replace(/\r\n/g, "\n");
  if (!s) return [];
  const arr = s.split("\n");
  if (arr.length && arr[arr.length - 1] === "") arr.pop();
  return arr;
}

function joinLines(lines, eol, trailingNewline) {
  const sep = eol || "\n";
  if (!lines.length) return "";
  return lines.join(sep) + (trailingNewline === false ? "" : sep);
}

function eolOf(text) {
  return String(text || "").includes("\r\n") ? "\r\n" : "\n";
}

// ---------- Myers 行级 diff ----------

function diffOps(a, b) {
  const n = a.length, m = b.length;
  const max = n + m;
  if (max === 0) return [];
  const v = new Int32Array(2 * max + 3);
  const trace = [];
  const offset = max + 1;
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) x = v[offset + k + 1];
      else x = v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[offset + k] = x;
      if (x >= n && y >= m) return backtrack(trace, a, b, d, offset);
    }
  }
  return [];
}

function backtrack(trace, a, b, d, offset) {
  const ops = [];
  let x = a.length, y = b.length;
  for (let step = d; step > 0; step--) {
    const v = trace[step];
    const k = x - y;
    let prevK;
    if (k === -step || (k !== step && v[offset + k - 1] < v[offset + k + 1])) prevK = k + 1;
    else prevK = k - 1;
    const prevX = v[offset + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) { ops.push({ type: "equal", line: a[x - 1] }); x--; y--; }
    if (step > 0) {
      if (x === prevX) { ops.push({ type: "add", line: b[y - 1] }); y--; }
      else { ops.push({ type: "del", line: a[x - 1] }); x--; }
    }
  }
  while (x > 0 && y > 0) { ops.push({ type: "equal", line: a[x - 1] }); x--; y--; }
  ops.reverse();
  return ops;
}

function opsToHunks(ops, context) {
  const ctx = context == null ? 3 : context;
  const changeIdx = [];
  ops.forEach((op, i) => { if (op.type !== "equal") changeIdx.push(i); });
  if (!changeIdx.length) return [];
  const ranges = [];
  let start = Math.max(0, changeIdx[0] - ctx);
  let end = Math.min(ops.length, changeIdx[0] + ctx + 1);
  for (let i = 1; i < changeIdx.length; i++) {
    const s = Math.max(0, changeIdx[i] - ctx);
    const e = Math.min(ops.length, changeIdx[i] + ctx + 1);
    if (s <= end) end = e;
    else { ranges.push([start, end]); start = s; end = e; }
  }
  ranges.push([start, end]);
  return ranges.map(([s, e]) => {
    const slice = ops.slice(s, e);
    let oldLine = 1, newLine = 1;
    for (let i = 0; i < s; i++) {
      if (ops[i].type !== "add") oldLine++;
      if (ops[i].type !== "del") newLine++;
    }
    const oldLines = [], newLines = [];
    let oldCount = 0, newCount = 0;
    for (const op of slice) {
      if (op.type !== "add") { oldLines.push(op.line); oldCount++; }
      if (op.type !== "del") { newLines.push(op.line); newCount++; }
    }
    return { oldStart: oldLine, oldCount, newStart: newLine, newCount, oldLines, newLines };
  });
}

function unifiedDiff(baseText, upstreamText, label) {
  const ops = diffOps(splitLines(baseText), splitLines(upstreamText));
  const hunks = opsToHunks(ops, 3);
  if (!hunks.length) return "";
  const rel = label || "web/pond.js";
  const out = ["--- a/" + rel, "+++ b/" + rel];
  for (const h of hunks) {
    out.push(`@@ -${h.oldStart},${h.oldCount} +${h.newStart},${h.newCount} @@`);
    // 直接按 oldLines/newLines 的 LCS 输出带前缀行，保证 patch 语义严格一致。
    const aOps = diffOps(h.oldLines, h.newLines);
    for (const op of aOps) {
      if (op.type === "equal") out.push(" " + op.line);
      else if (op.type === "del") out.push("-" + op.line);
      else out.push("+" + op.line);
    }
  }
  return out.join("\n") + "\n";
}

function parseUnifiedDiff(diffText) {
  const lines = splitLines(diffText);
  const hunks = [];
  let i = 0;
  while (i < lines.length) {
    const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(lines[i]);
    if (!m) { i++; continue; }
    const oldStart = Number(m[1]);
    const oldLines = [], newLines = [];
    i++;
    while (i < lines.length && !/^@@ /.test(lines[i])) {
      const line = lines[i];
      if (line.startsWith(" ") || line.startsWith("-")) oldLines.push(line.slice(1));
      if (line.startsWith(" ") || line.startsWith("+")) newLines.push(line.slice(1));
      i++;
    }
    hunks.push({ oldStart, oldLines, newLines });
  }
  return hunks;
}

// ---------- hunk 移植（保留本机在差异区间内插入的额外行） ----------

// 把 oldLines 与 windowLines 行级对齐，返回：
//   { score, consumed, extras: [{ afterOldIndex, lines }] }
// afterOldIndex 指额外行锚定在哪个「oldLines 对应行」之后；若官方新版删除了该行，
// 输出时会退回到它前一个仍存在于 newLines 的锚点（例如 drawSeasonWater → drawSeasonWater(light)）。
function alignLines(oldLines, windowLines) {
  const ops = diffOps(oldLines, windowLines);
  const anchors = [];
  let oi = -1, wi = -1;
  for (const op of ops) {
    if (op.type === "equal") { oi++; wi++; anchors.push({ oldIdx: oi, winIdx: wi }); }
    else if (op.type === "del") oi++;
    else wi++;
  }
  const consumed = windowLines.length;
  const extras = [];
  let group = null;
  for (let w = 0; w < consumed; w++) {
    if (anchors.some((a) => a.winIdx === w)) { group = null; continue; }
    let prev = null;
    for (const a of anchors) if (a.winIdx < w) prev = a;
    const afterOldIndex = prev ? prev.oldIdx : -1;
    if (!group || group.afterOldIndex !== afterOldIndex) {
      group = { afterOldIndex, lines: [] };
      extras.push(group);
    }
    group.lines.push(windowLines[w]);
  }
  return { score: anchors.length, consumed, extras };
}

function applyHunks(localLines, hunks) {
  const out = [];
  let cursor = 0, delta = 0;
  for (const h of hunks) {
    const expected = h.oldStart - 1 + delta;
    // 相邻 hunk 之间可能夹着数百行本机定制（如 drawFloorClock），
    // 因此窗口以 cursor 为下界、向 expected 之后放宽，用匹配分数定位真实锚点。
    const lo = cursor;
    const hi = Math.min(localLines.length, Math.max(expected + 250, cursor + 1200));
    let best = null;
    for (let pos = lo; pos <= hi; pos++) {
      const maxLen = Math.min(localLines.length - pos, h.oldLines.length + 40);
      if (maxLen < h.oldLines.length) continue;
      // 尝试若干窗口长度，兼容本机在 hunk 内插入额外行的情形。
      for (let extra = 0; extra <= 20; extra += 2) {
        const end = Math.min(localLines.length, pos + h.oldLines.length + extra);
        const a = alignLines(h.oldLines, localLines.slice(pos, end));
        if (!best || a.score > best.score ||
          (a.score === best.score && (a.consumed < best.consumed ||
            (a.consumed === best.consumed && Math.abs(pos - expected) < Math.abs(best.pos - expected))))) {
          best = { pos, end, ...a };
        }
      }
    }
    const minScore = Math.max(2, Math.ceil(h.oldLines.length * 0.55));
    if (!best || best.score < minScore) return null;
    for (let i = cursor; i < best.pos; i++) out.push(localLines[i]);
    // 按 oldLines 的对齐位置，把 newLines 与本机额外行合并输出。
    const aOps = diffOps(h.oldLines, h.newLines);
    const extraAt = new Map();
    for (const ex of best.extras) {
      const prev = extraAt.get(ex.afterOldIndex) || [];
      extraAt.set(ex.afterOldIndex, prev.concat(ex.lines));
    }
    // 锚定在 hunk 起点之前的本机行（例如前一函数的闭合大括号）必须保留。
    const head = extraAt.get(-1);
    if (head) {
      for (const line of head) out.push(line);
      extraAt.delete(-1);
    }
    let oldIdx = -1;
    let pendingAdds = [];
    for (const op of aOps) {
      if (op.type === "add") {
        // 新增行先于锚点输出，避免本机额外行（如 drawFloorClock）被挤到
        // ctx.clearRect 之前而失效。
        pendingAdds.push(op.line);
      } else {
        oldIdx++;
        for (const line of pendingAdds) out.push(line);
        pendingAdds = [];
        if (op.type === "equal") out.push(op.line);
        const extra = extraAt.get(oldIdx);
        if (extra) {
          for (const line of extra) out.push(line);
          extraAt.delete(oldIdx);
        }
      }
    }
    for (const line of pendingAdds) out.push(line);
    // 锚定在 hunk 最后一个 oldLine 之后的本机额外行，按锚点顺序补在末尾。
    for (const key of [...extraAt.keys()].sort((a, b) => a - b)) {
      for (const line of extraAt.get(key)) out.push(line);
    }
    // h.oldStart 是基线坐标；delta 由「已消费的 local 行数 - 已消费的基线行数」
    // 重算，自动包含相邻 hunk 之间本机新增/删除的行数。
    cursor = best.end;
    delta = cursor - (h.oldStart - 1 + h.oldLines.length);
  }
  for (let i = cursor; i < localLines.length; i++) out.push(localLines[i]);
  return out;
}

// ---------- diff3 冲突块解析 ----------

function parseConflicts(text) {
  const lines = splitLines(text);
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    if (!/^<{7}(?:\s|$)/.test(lines[i])) { i++; continue; }
    const start = i;
    const localLines = [], baseLines = [], upstreamLines = [];
    let section = "local";
    i++;
    while (i < lines.length) {
      const line = lines[i];
      if (/^>{7}(?:\s|$)/.test(line)) { i++; break; }
      if (/^\|{7}(?:\s|$)/.test(line)) { section = "base"; i++; continue; }
      if (/^={7}\s*$/.test(line)) { section = "upstream"; i++; continue; }
      if (section === "local") localLines.push(line);
      else if (section === "base") baseLines.push(line);
      else upstreamLines.push(line);
      i++;
    }
    blocks.push({ start, end: i, localLines, baseLines, upstreamLines });
  }
  return { lines, blocks };
}

function rebuild(lines, blocks, replacements) {
  const out = [];
  let cursor = 0;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    for (let j = cursor; j < b.start; j++) out.push(lines[j]);
    out.push(...(replacements[i] || []));
    cursor = b.end;
  }
  for (let j = cursor; j < lines.length; j++) out.push(lines[j]);
  return out;
}

// ---------- 具体文件的语义解算器 ----------

function resolveRequireUnion(b) {
  // 仅解算 require/声明语句块；出现其它代码时交给调用方按冲突上报。
  const isDecl = (l) => {
    const t = l.trim();
    return !t || t.startsWith("//") || /^const\s+.*=\s*require\(/.test(t);
  };
  const all = [...b.localLines, ...b.upstreamLines, ...b.baseLines];
  if (!all.some((l) => /^const\s+.*=\s*require\(/.test(l.trim())) || !all.every(isDecl)) return null;
  const seen = new Set(b.localLines.map((l) => l.trim()));
  const extra = b.upstreamLines.filter((l) => {
    const t = l.trim();
    return t && !seen.has(t) && !b.baseLines.some((x) => x.trim() === t);
  });
  return b.localLines.concat(extra);
}

function resolveLocalHunk(b) {
  return b.localLines;
}

function resolveUpstreamWithLocalTimeout(b) {
  const localTimeout = /\btimeout:\s*(\d+)/.exec(b.localLines.join("\n"));
  const out = b.upstreamLines.slice();
  if (localTimeout) {
    for (let i = 0; i < out.length; i++) {
      if (/\btimeout:\s*\d+/.test(out[i])) out[i] = out[i].replace(/\btimeout:\s*\d+/, "timeout: " + localTimeout[1]);
    }
  }
  return out;
}

function resolveScriptArrayUnion(b) {
  const re = /const scripts = \[([\s\S]*?)\];/;
  const parse = (lines) => {
    const m = re.exec(lines.join("\n"));
    if (!m) return null;
    return (m[1].match(/"[^"]+"/g) || []).map((s) => s.slice(1, -1));
  };
  const local = parse(b.localLines), upstream = parse(b.upstreamLines);
  if (!local || !upstream) return null;
  const merged = upstream.slice();
  for (const s of local) if (!merged.includes(s)) merged.push(s);
  // 沿用原文件的两行排版：第一行约 9 项，第二行缩进两空格。
  const split = Math.min(9, merged.length);
  const rebuilt = "const scripts = [" + merged.slice(0, split).map((s) => JSON.stringify(s)).join(", ") + ",\n  " +
    merged.slice(split).map((s) => JSON.stringify(s)).join(", ") + "];";
  return rebuildMultilineBlock(b.localLines, re, rebuilt);
}

function rebuildMultilineBlock(lines, re, replacement) {
  const text = lines.join("\n");
  const m = re.exec(text);
  if (!m) return lines;
  const out = text.slice(0, m.index) + replacement + text.slice(m.index + m[0].length);
  return out.split("\n");
}

const HUNK_RESOLVERS = Object.freeze({
  "main.js": resolveRequireUnion,
  "package.json": resolveLocalHunk,
  "test/season-render.test.cjs": resolveUpstreamWithLocalTimeout,
  "tools/season-leaf-render-smoke.cjs": resolveScriptArrayUnion,
});

/**
 * 解算 git merge-file --diff3 输出的冲突块。
 * 返回 { text, strategy } 或 null（无法解算）。
 */
function resolveConflict(rel, mergedText) {
  const resolver = HUNK_RESOLVERS[String(rel).replace(/\\/g, "/")];
  if (!resolver) return null;
  const eol = eolOf(mergedText);
  const trailing = String(mergedText || "").endsWith("\n");
  const { lines, blocks } = parseConflicts(mergedText);
  if (!blocks.length) return null;
  const replacements = [];
  for (const b of blocks) {
    let r;
    try { r = resolver(b); } catch (_) { return null; }
    if (!r) return null;
    replacements.push(r);
  }
  return { text: joinLines(rebuild(lines, blocks, replacements), eol, trailing), strategy: "结构化解算" };
}

// 语义级后置修正：官方 1.5.1 把 drawScene 中的 if(bg) 水体绘制块替换为
// drawLivingWater(t, light) / drawSeasonWater(light)，行对齐无法自动判断
// 本机 drawFloorClock() 应落在绘制之后（否则会被 ctx.clearRect 清掉）。
const POST_FIXUPS = Object.freeze({
  "web/pond.js": (text) => {
    const eol = eolOf(text);
    const call = "    drawFloorClock();" + eol;
    const anchor = "    drawSeasonWater(light);" + eol;
    const start = text.indexOf("  function drawScene(t, dt) {");
    if (start > -1) {
      const end = text.indexOf(eol + "  }" + eol, start);
      if (end > -1) {
        const body = text.slice(start, end);
        const ci = body.indexOf(call), ai = body.indexOf(anchor);
        if (ci > -1 && ai > -1 && ci < ai) {
          const fixed = body.replace(call, "").replace(anchor, anchor + call);
          text = text.slice(0, start) + fixed + text.slice(end);
        }
      }
    }
    // 本地修复：官方 drawMoonOnWater 用二值荷叶遮罩 destination-out 裁月，
    // 满月跨过遮罩边缘会被切成锯齿残月；月光为柔和 screen 叠光，保留完整月盘。
    const moonStart = text.indexOf("  function drawMoonOnWater(t, light) {");
    if (moonStart > -1) {
      const moonEnd = text.indexOf(eol + "  }" + eol, moonStart);
      if (moonEnd > -1) {
        const body = text.slice(moonStart, moonEnd);
        const marker = "    if (cover) {";
        const at = body.indexOf(marker);
        if (at > -1 && body.slice(at).includes("destination-out")) {
          let depth = 0, i = at;
          while (i < body.length) {
            let lineEnd = body.indexOf("\n", i);
            if (lineEnd < 0) lineEnd = body.length;
            for (const ch of body.slice(i, lineEnd)) {
              if (ch === "{") depth++;
              else if (ch === "}") depth--;
            }
            i = lineEnd < body.length ? lineEnd + 1 : lineEnd;
            if (depth === 0) break;
          }
          const block = body.slice(at, i);
          if (block.includes("destination-out")) {
            const note = [
              "    // Do not clip the moon against the coarse binary foliage mask: when the",
              "    // disc straddles a mask edge it turns a full moon into a jagged crescent.",
              "    // The moonlight is a soft screen-blended glow, so it can pass over leaves.",
              "",
            ].join(eol);
            text = text.slice(0, moonStart) + body.slice(0, at) + note + body.slice(i) + text.slice(moonEnd);
          }
        }
      }
    }
    return text;
  },
});

/**
 * 整文件冲突回退：把「官方基线 → 官方新版」的增量修改移植到本机文件。
 * 返回 { text, strategy } 或 null（移植失败）。
 */
function transplantUpstreamChanges(rel, { base, local, upstream }) {
  const normalizedRel = String(rel).replace(/\\/g, "/");
  const diff = unifiedDiff(base, upstream, normalizedRel);
  if (!diff) return { text: local, strategy: "官方无增量变更" };
  const hunks = parseUnifiedDiff(diff);
  const localLines = splitLines(local);
  const result = applyHunks(localLines, hunks);
  if (!result) return null;
  let text = joinLines(result, eolOf(local), String(local || "").endsWith("\n"));
  const fixup = POST_FIXUPS[normalizedRel];
  if (fixup) text = fixup(text);
  return { text, strategy: "官方增量移植" };
}

module.exports = {
  diffOps,
  unifiedDiff,
  parseUnifiedDiff,
  alignLines,
  applyHunks,
  parseConflicts,
  resolveConflict,
  transplantUpstreamChanges,
};
