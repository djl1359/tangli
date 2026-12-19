"use strict";

// 纯 JavaScript 的行级三方合并（diff3），作为 git merge-file 的零依赖回退。
//
// 背景：更新中心的「升级原版基础」在 Electron 主进程里调用 tools/local-sync.cjs，
// 子进程 PATH 不一定包含 git（源码版从桌面/IDE 启动时常见），此前直接报
// 「git merge-file 不可用」导致升级中断。本模块不依赖任何外部命令：
//   1. 以「去掉行尾的内容」做行级 LCS 差异，CRLF/LF 混用也能对齐；
//   2. 把 base→local 与 base→upstream 的变更块按 base 坐标合并；
//   3. 仅一侧修改取修改方；两侧改动相同取该结果；两侧改动不同输出 diff3 冲突标记。
// 输出格式与 `git merge-file -p --diff3` 保持一致，便于直接替换。

function splitLines(text) {
  const s = String(text == null ? "" : text);
  const out = [];
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\n") {
      out.push(s.slice(start, i + 1));
      start = i + 1;
    }
  }
  if (start < s.length) out.push(s.slice(start));
  return out;
}

function lineKey(line) {
  return line.replace(/\r?\n$/, "");
}

// 计算 base→other 的行级差异，返回按 base 坐标升序排列的变更块：
//   { b0, b1, o0, o1 } —— base 的 [b0, b1) 被 other 的 [o0, o1) 替换。
// 纯插入时 b0 === b1；纯删除时 o0 === o1。
function computeChanges(base, other) {
  const n = base.length, m = other.length;
  const bk = base.map(lineKey), ok = other.map(lineKey);

  let pre = 0;
  while (pre < n && pre < m && bk[pre] === ok[pre]) pre++;
  let suf = 0;
  while (suf < n - pre && suf < m - pre && bk[n - 1 - suf] === ok[m - 1 - suf]) suf++;

  const na = n - pre - suf, nb = m - pre - suf;
  const changes = [];
  if (na === 0 && nb === 0) return changes;
  if (na === 0 || nb === 0 || na * nb > 16000000) {
    // 中间段一侧为空，或规模过大不做 LCS（整段替换，宁可交给冲突判定也不误合并）。
    changes.push({ b0: pre, b1: pre + na, o0: pre, o1: pre + nb });
    return changes;
  }

  const rows = new Array(na + 1);
  for (let i = 0; i <= na; i++) rows[i] = new Int32Array(nb + 1);
  for (let i = na - 1; i >= 0; i--) {
    const row = rows[i], next = rows[i + 1], ai = bk[pre + i];
    for (let j = nb - 1; j >= 0; j--) {
      row[j] = ai === ok[pre + j] ? next[j + 1] + 1 : (next[j] >= row[j + 1] ? next[j] : row[j + 1]);
    }
  }

  let i = 0, j = 0, lastB = 0, lastO = 0;
  const push = (b, o) => {
    if (b > lastB || o > lastO) changes.push({ b0: pre + lastB, b1: pre + b, o0: pre + lastO, o1: pre + o });
    lastB = b;
    lastO = o;
  };
  while (i < na && j < nb) {
    if (bk[pre + i] === ok[pre + j] && rows[i][j] === rows[i + 1][j + 1] + 1) {
      push(i, j);
      i++;
      j++;
      // 匹配行本身不属于变更块，下一次变更从匹配行的下一行开始。
      lastB = i;
      lastO = j;
    } else if (rows[i + 1][j] >= rows[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  push(na, nb);
  return changes;
}

// 把某一侧的变更块应用在 base[s, e) 上，得到该侧在合并块内的文本行。
function composeSide(changes, otherLines, baseLines, s, e) {
  const out = [];
  let pos = s;
  for (const c of changes) {
    if (c.b0 < s || c.b1 > e) continue;
    for (let k = pos; k < c.b0; k++) out.push(baseLines[k]);
    for (let k = c.o0; k < c.o1; k++) out.push(otherLines[k]);
    pos = c.b1;
  }
  for (let k = pos; k < e; k++) out.push(baseLines[k]);
  return out;
}

function sameLines(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (lineKey(a[i]) !== lineKey(b[i])) return false;
  return true;
}

function withNewline(text) {
  return text === "" || text.endsWith("\n") ? text : text + "\n";
}

// 三方合并主函数。labels: { local, base, upstream }。
// 返回 { text, conflicts }。
function merge3(baseText, localText, upstreamText, labels = {}) {
  const base = splitLines(baseText);
  const local = splitLines(localText);
  const upstream = splitLines(upstreamText);
  const localLabel = labels.local || "local";
  const baseLabel = labels.base || "base";
  const upstreamLabel = labels.upstream || "upstream";

  const aChanges = computeChanges(base, local);
  const uChanges = computeChanges(base, upstream);

  // 两侧变更块按 base 闭区间合并为互不重叠的组。
  const all = [];
  for (const c of aChanges) all.push({ ...c, side: "a" });
  for (const c of uChanges) all.push({ ...c, side: "u" });
  all.sort((x, y) => x.b0 - y.b0 || x.b1 - y.b1);
  const groups = [];
  for (const c of all) {
    const last = groups[groups.length - 1];
    if (last && c.b0 <= last.b1) {
      if (c.b1 > last.b1) last.b1 = c.b1;
    } else {
      groups.push({ b0: c.b0, b1: c.b1 });
    }
  }

  const out = [];
  let pos = 0;
  let conflicts = 0;
  for (const g of groups) {
    const s = g.b0, e = g.b1;
    for (let k = pos; k < s; k++) out.push(base[k]);
    const baseSeg = base.slice(s, e);
    const localSeg = composeSide(aChanges, local, base, s, e);
    const upSeg = composeSide(uChanges, upstream, base, s, e);
    const localChanged = !sameLines(localSeg, baseSeg);
    const upChanged = !sameLines(upSeg, baseSeg);

    if (localChanged && upChanged && !sameLines(localSeg, upSeg)) {
      conflicts++;
      const localTextSeg = localSeg.join("");
      const upTextSeg = upSeg.join("");
      out.push("<<<<<<< " + localLabel + "\n");
      out.push(withNewline(localTextSeg));
      out.push("||||||| " + baseLabel + "\n");
      out.push(withNewline(baseSeg.join("")));
      out.push("=======\n");
      out.push(withNewline(upTextSeg));
      out.push(">>>>>>> " + upstreamLabel + "\n");
    } else if (localChanged) {
      for (const line of localSeg) out.push(line);
    } else if (upChanged) {
      for (const line of upSeg) out.push(line);
    } else {
      for (const line of localSeg) out.push(line);
    }
    pos = e;
  }
  for (let k = pos; k < base.length; k++) out.push(base[k]);

  return { text: out.join(""), conflicts };
}

module.exports = { splitLines, computeChanges, merge3 };
