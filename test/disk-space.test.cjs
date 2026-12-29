"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  MODE_ESTIMATES, estimateUpdateBytes, nearestExisting, checkDiskSpace,
  formatShortSize, diskSpaceErrorMessage,
} = require("../disk-space");

test("各更新模式预留下载与解压空间", () => {
  for (const [mode, base] of Object.entries(MODE_ESTIMATES)) {
    const estimate = estimateUpdateBytes(mode);
    assert.equal(estimate.download, base.download);
    assert.equal(estimate.expand, base.expand);
    assert.equal(estimate.total, base.download + base.expand);
  }
  assert.equal(estimateUpdateBytes("portable-delta", 300 * 1024 * 1024).download, 300 * 1024 * 1024);
  assert.equal(estimateUpdateBytes("unknown-mode").total, estimateUpdateBytes("full-setup").total);
  assert.equal(estimateUpdateBytes("full-setup", -1).download, MODE_ESTIMATES["full-setup"].download);
});

test("nearestExisting 向上定位到存在的目录，文件则取父目录", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-disk-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, "app.exe");
  fs.writeFileSync(file, "MZ");
  const nested = path.join(root, "missing", "deep", "dir");
  assert.equal(nearestExisting(file), root);
  assert.equal(nearestExisting(nested), root);
  assert.equal(nearestExisting(path.join(root, "nope.exe")), root);
});

test("checkDiskSpace 任一目标卷不足即失败，并跳过不可探测路径", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-disk-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const statfs = async (dir) => ({ bavail: dir === root ? 100 : 1000, bsize: 1024 * 1024 });
  const missing = path.join(root, "not-created");
  const ok = await checkDiskSpace([missing, root, root], 50 * 1024 * 1024, statfs);
  assert.equal(ok.ok, true);
  assert.equal(ok.checks.length, 1);
  const low = await checkDiskSpace([root], 200 * 1024 * 1024, statfs);
  assert.equal(low.ok, false);
  assert.match(diskSpaceErrorMessage(low), /磁盘可用空间不足/);
  assert.match(diskSpaceErrorMessage(low), /0\.1 GB/);
  assert.equal(formatShortSize(1024 ** 3), "1.0 GB");
});

test("checkDiskSpace 在全部路径不可探测时不会误阻断", async () => {
  const result = await checkDiskSpace(["Z:/definitely-not-exists"], 1024 ** 3, async () => { throw new Error("ENOENT"); });
  assert.equal(result.ok, true);
  assert.deepEqual(result.checks, []);
});
