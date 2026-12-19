"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { merge3, splitLines, computeChanges } = require("../tools/merge3.cjs");

const L = { local: "L", base: "B", upstream: "U" };

test("merge3：两侧修改不同位置时自动合并，无冲突", () => {
  const r = merge3("a\nb\nc\nd\n", "a\nB\nc\nd\n", "a\nb\nc\nD\n", L);
  assert.equal(r.conflicts, 0);
  assert.equal(r.text, "a\nB\nc\nD\n");
});

test("merge3：仅一侧修改时取修改方，未改行原样保留", () => {
  assert.equal(merge3("a\nb\nc\n", "a\nX\nc\n", "a\nb\nc\n", L).text, "a\nX\nc\n");
  assert.equal(merge3("a\nb\nc\n", "a\nb\nc\n", "a\nb\nY\n", L).text, "a\nb\nY\n");
  assert.equal(merge3("a\nb\nc\n", "a\nb\nc\n", "a\nb\nc\n", L).text, "a\nb\nc\n");
});

test("merge3：两侧改成相同内容时取该结果，不产生冲突", () => {
  const r = merge3("a\nb\nc\n", "a\nX\nc\n", "a\nX\nc\n", L);
  assert.equal(r.conflicts, 0);
  assert.equal(r.text, "a\nX\nc\n");
});

test("merge3：两侧改成不同内容时输出 diff3 冲突标记并计数", () => {
  const r = merge3("a\nb\nc\n", "a\nL\nc\n", "a\nU\nc\n", L);
  assert.equal(r.conflicts, 1);
  assert.equal(r.text, "a\n<<<<<<< L\nL\n||||||| B\nb\n=======\nU\n>>>>>>> U\nc\n");
});

test("merge3：同一位置的插入冲突与相同插入", () => {
  const conflict = merge3("a\nb\n", "a\nX\nb\n", "a\nY\nb\n", L);
  assert.equal(conflict.conflicts, 1);
  assert.match(conflict.text, /<<<<<<< L\nX\n\|\|\|\|\|\|\| B\n=======\nY\n>>>>>>> U/);
  const same = merge3("a\nb\n", "a\nX\nb\n", "a\nX\nb\n", L);
  assert.equal(same.conflicts, 0);
  assert.equal(same.text, "a\nX\nb\n");
});

test("merge3：删除与修改同一行视为冲突，双方都删除则一致", () => {
  const conflict = merge3("a\nb\nc\n", "a\nc\n", "a\nB\nc\n", L);
  assert.equal(conflict.conflicts, 1);
  assert.match(conflict.text, /<<<<<<< L\n\|\|\|\|\|\|\| B\nb\n=======\nB\n>>>>>>> U/);
  const both = merge3("a\nb\nc\n", "a\nc\n", "a\nc\n", L);
  assert.equal(both.conflicts, 0);
  assert.equal(both.text, "a\nc\n");
});

test("merge3：文件末尾追加不同内容视为冲突", () => {
  const r = merge3("a\n", "a\nx\n", "a\ny\n", L);
  assert.equal(r.conflicts, 1);
  assert.match(r.text, /<<<<<<< L\nx\n\|\|\|\|\|\|\| B\n=======\ny\n>>>>>>> U/);
});

test("merge3：CRLF 与 LF 行尾混用仍能对齐，不误判为整文件冲突", () => {
  const r = merge3("a\nb\nc\n", "a\r\nB\r\nc\r\n", "a\nb\nc\n", L);
  assert.equal(r.conflicts, 0);
  // 未改动行沿用基线行，改动行保留本机行尾；关键是内容正确对齐而非整文件冲突。
  assert.equal(r.text, "a\nB\r\nc\n");
});

test("merge3：空基线 / 空文件边界", () => {
  assert.equal(merge3("", "", "", L).text, "");
  assert.equal(merge3("", "x\n", "", L).text, "x\n");
  assert.equal(merge3("", "", "y\n", L).text, "y\n");
  const both = merge3("", "x\n", "y\n", L);
  assert.equal(both.conflicts, 1);
  assert.deepEqual(splitLines("a\nb"), ["a\n", "b"]);
});

test("computeChanges：纯插入、纯删除、替换的区间正确", () => {
  assert.deepEqual(computeChanges(splitLines("a\nb\n"), splitLines("a\nX\nb\n")), [{ b0: 1, b1: 1, o0: 1, o1: 2 }]);
  assert.deepEqual(computeChanges(splitLines("a\nb\nc\n"), splitLines("a\nc\n")), [{ b0: 1, b1: 2, o0: 1, o1: 1 }]);
  assert.deepEqual(computeChanges(splitLines("a\nb\n"), splitLines("a\nB\n")), [{ b0: 1, b1: 2, o0: 1, o1: 2 }]);
  assert.deepEqual(computeChanges(splitLines("a\n"), splitLines("a\n")), []);
});

test("merge3 与 git merge-file 输出一致（git 可用时对拍）", () => {
  const probe = spawnSync("git", ["--version"], { encoding: "utf8" });
  if (probe.error || probe.status !== 0) return; // 无 git 环境跳过对拍，其余用例仍覆盖合并逻辑
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "merge3-test-"));
  const cases = [
    ["a\nb\nc\nd\ne\n", "a\nB\nc\nd\ne\n", "a\nb\nc\nD\ne\n"],
    ["a\nb\nc\n", "a\nL\nc\n", "a\nU\nc\n"],
    ["a\nb\nc\n", "a\nX\nc\n", "a\nX\nc\n"],
    ["a\nb\nc\n", "a\nX\nb\nc\n", "a\nb\nY\nc\n"],
    ["a\nb\nc\nd\n", "a\nc\nd\n", "a\nb\nc\nD\n"],
    ["1\n2\n3\n4\n5\n6\n7\n8\n", "1\n2\nX\n4\n5\n6\n7\n8\n", "1\n2\n3\n4\n5\nY\n7\n8\n"],
  ];
  try {
    for (const [base, local, upstream] of cases) {
      const a = path.join(tmp, "a"), o = path.join(tmp, "o"), b = path.join(tmp, "b");
      fs.writeFileSync(a, local); fs.writeFileSync(o, base); fs.writeFileSync(b, upstream);
      const g = spawnSync("git", ["merge-file", "-p", "--diff3", "-L", "L", "-L", "B", "-L", "U", a, o, b],
        { encoding: "utf8" });
      const js = merge3(base, local, upstream, L);
      assert.equal(js.text, g.stdout, "与 git merge-file 输出不一致：" + JSON.stringify({ base, local, upstream }));
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
