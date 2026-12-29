"use strict";

// 便携版「增量包」下载：本地便携 EXE 与已签名清单的分片比对，
// 只下载差异分片，其余分片从本地复用；任何环节失败都回退到完整包。

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { parseDomesticRelease, downloadUpdate, reusableLocalParts } = require("../updater");

const VERSION = "1.2.0";
const contents = Buffer.from("MZ test release executable");
const digest = (data) => crypto.createHash("sha256").update(data).digest("hex");

function fixture(data = contents) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const channel = { feedUrl: "https://mirror.example.com/latest.json",
    publicKey: publicKey.export({ type: "spki", format: "pem" }) };
  const buffers = [data.subarray(0, 8), data.subarray(8)];
  const manifest = { format: 1, version: VERSION, name: `Tangli-v${VERSION}-Windows-x64.exe`,
    size: data.length, sha256: digest(data), notes: "Portable delta",
    parts: buffers.map((part, index) => ({ url: `https://mirror.example.com/v${VERSION}/part-${index + 1}`,
      size: part.length, sha256: digest(part) })) };
  const payload = Buffer.from(JSON.stringify(manifest));
  const envelope = { format: 1, payload: payload.toString("base64"),
    signature: crypto.sign(null, payload, privateKey).toString("base64") };
  const item = parseDomesticRelease(envelope, "1.0.0", channel);
  return { channel, buffers, item };
}

async function tempRoot(t) {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), "tangli-portable-delta-"));
  t.after(async () => {
    for (const entry of await fs.promises.readdir(root, { withFileTypes: true })) {
      const item = path.join(root, entry.name);
      if (entry.isDirectory()) {
        for (const file of await fs.promises.readdir(item)) await fs.promises.unlink(path.join(item, file)).catch(() => {});
        await fs.promises.rmdir(item).catch(() => {});
      } else await fs.promises.unlink(item).catch(() => {});
    }
    await fs.promises.rmdir(root).catch(() => {});
  });
  return root;
}

function mockFetch({ data = contents, buffers, item, calls, broken = () => false }) {
  return async (url) => {
    calls.push(url);
    if (url.startsWith("https://github.com/")) return new Response(data);
    const index = item.parts.findIndex((part) => part.urls.includes(url));
    if (index === -1) throw new Error(`unexpected url: ${url}`);
    return new Response(broken(index, url) ? Buffer.alloc(buffers[index].length) : buffers[index]);
  };
}

test("只把与签名清单一致的分片标记为可复用", async (t) => {
  const root = await tempRoot(t), { buffers, item } = fixture();
  const local = path.join(root, "local.exe");
  assert.deepEqual(await reusableLocalParts("", item.parts), []);
  assert.deepEqual(await reusableLocalParts(path.join(root, "missing.exe"), item.parts), []);
  await fs.promises.writeFile(local, contents);
  assert.deepEqual(await reusableLocalParts(local, item.parts), [0, 1]);
  await fs.promises.writeFile(local, Buffer.concat([buffers[0], Buffer.from("changed")]));
  assert.deepEqual(await reusableLocalParts(local, item.parts), [0]);
  await fs.promises.writeFile(local, buffers[0]);
  assert.deepEqual(await reusableLocalParts(local, item.parts), [0], "文件过短时仅复用完整存在的分片");
});

test("便携版增量包只下载差异分片并复用本地分片", async (t) => {
  const root = await tempRoot(t), { channel, buffers, item } = fixture();
  const local = path.join(root, "local.exe");
  await fs.promises.writeFile(local, Buffer.concat([buffers[0], Buffer.from("outdated")]));
  const calls = [], deltas = [], progress = [];
  const result = await downloadUpdate(mockFetch({ buffers, item, calls }), item,
    { tempRoot: root, channel, localFile: local, onDelta: (reused, total) => deltas.push([reused, total]),
      onProgress: (value) => progress.push(value) });
  assert.deepEqual(await fs.promises.readFile(result.file), contents);
  assert.equal(result.sha256, digest(contents));
  assert.deepEqual(deltas, [[1, 2]]);
  assert.equal(calls.some((url) => item.parts[0].urls.includes(url)), false, "未下载已复用的分片");
  assert.equal(calls.some((url) => item.parts[1].urls.includes(url)), true, "差异分片应下载");
  assert.equal(progress.at(-1), 100);
  assert.equal((await fs.promises.readdir(root)).length, 2, "仅保留本地程序与下载目录");
});

test("本地程序与签名清单完全一致时不发起任何下载", async (t) => {
  const root = await tempRoot(t), { channel, buffers, item } = fixture();
  const local = path.join(root, "local.exe");
  await fs.promises.writeFile(local, contents);
  const calls = [], deltas = [];
  const result = await downloadUpdate(mockFetch({ buffers, item, calls }), item,
    { tempRoot: root, channel, localFile: local, onDelta: (reused, total) => deltas.push([reused, total]) });
  assert.deepEqual(calls, []);
  assert.deepEqual(deltas, [[2, 2]]);
  assert.deepEqual(await fs.promises.readFile(result.file), contents);
});

test("差异分片损坏时回退到全量分片与完整包", async (t) => {
  const root = await tempRoot(t), { channel, buffers, item } = fixture();
  const local = path.join(root, "local.exe");
  await fs.promises.writeFile(local, Buffer.concat([buffers[0], Buffer.from("outdated")]));
  const calls = [];
  const result = await downloadUpdate(mockFetch({ buffers, item, calls, broken: (index) => index === 1 }), item,
    { tempRoot: root, channel, localFile: local });
  assert.deepEqual(await fs.promises.readFile(result.file), contents);
  assert.ok(calls.some((url) => url.startsWith("https://github.com/")), "应回退到签名的完整包");
  assert.equal(calls.filter((url) => item.parts[1].urls.includes(url)).length >= 2, true);
});

test("本地程序缺失或全部改动时仍按完整清单下载", async (t) => {
  const root = await tempRoot(t), { channel, buffers, item } = fixture();
  for (const local of [path.join(root, "missing.exe"), path.join(root, "changed.exe")]) {
    if (local.endsWith("changed.exe")) await fs.promises.writeFile(local, Buffer.from("MZ entirely different"));
    const calls = [];
    const result = await downloadUpdate(mockFetch({ buffers, item, calls }), item,
      { tempRoot: root, channel, localFile: local });
    assert.deepEqual(await fs.promises.readFile(result.file), contents);
    assert.equal(calls.some((url) => item.parts[0].urls.includes(url)), true);
    assert.equal(calls.some((url) => item.parts[1].urls.includes(url)), true);
  }
});

test("复用本地分片的结果仍受整体哈希与 MZ 校验约束", async (t) => {
  const root = await tempRoot(t), html = Buffer.from("<html>not an executable</html>");
  const { channel, buffers, item } = fixture(html);
  const local = path.join(root, "local.exe");
  await fs.promises.writeFile(local, Buffer.concat([buffers[0], Buffer.from("outdated")]));
  await assert.rejects(downloadUpdate(mockFetch({ data: html, buffers, item, calls: [] }), item,
    { tempRoot: root, channel, localFile: local }), /Windows 程序/);
  assert.deepEqual(await fs.promises.readdir(root), ["local.exe"]);
});
