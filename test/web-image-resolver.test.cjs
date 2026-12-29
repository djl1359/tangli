"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { loadManifest, resolveImagePath, installWebImageInterceptor } = require("../web-image-resolver");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-imgres-"));
  t.after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch (_) {} });
  fs.mkdirSync(path.join(root, "web", "dock"), { recursive: true });
  fs.writeFileSync(path.join(root, "web", "boss-sitting.png"), "png");
  fs.writeFileSync(path.join(root, "web", "boss-sitting.webp"), "webp");
  fs.writeFileSync(path.join(root, "web", "dock", "grain.png"), "png");
  fs.writeFileSync(path.join(root, "web", "image-manifest.json"), JSON.stringify({
    version: 1, quality: 0.94,
    files: {
      "boss-sitting.png": { webp: "boss-sitting.webp", width: 100, height: 100 },
      "dock/grain.png": { webp: "dock/grain.webp", width: 4, height: 4 },
      "../outside.png": { webp: "../outside.webp" },
      "boss-sitting.webp": { webp: "../evil.webp" },
    },
  }));
  return path.join(root, "web");
}

test("清单读取：缺失或版本不符时返回 null", (t) => {
  const root = fixture(t);
  assert.equal(loadManifest(root).version, 1);
  fs.rmSync(path.join(root, "image-manifest.json"));
  assert.equal(loadManifest(root), null);
  fs.writeFileSync(path.join(root, "image-manifest.json"), JSON.stringify({ version: 2, files: {} }));
  assert.equal(loadManifest(root), null);
});

test("优先返回 WebP，目标缺失或越界时回退原图", (t) => {
  const root = fixture(t);
  const manifest = loadManifest(root);
  assert.equal(resolveImagePath(path.join(root, "boss-sitting.png"), root, manifest), path.join(root, "boss-sitting.webp"));
  // WebP 尚未生成时回退原图
  assert.equal(resolveImagePath(path.join(root, "dock", "grain.png"), root, manifest), path.join(root, "dock", "grain.png"));
  // 不在清单内的文件保持原路径
  assert.equal(resolveImagePath(path.join(root, "unknown.png"), root, manifest), path.join(root, "unknown.png"));
  // 目录外路径不重定向
  assert.equal(resolveImagePath(path.join(root, "..", "outside.png"), root, manifest), path.join(root, "..", "outside.png"));
  assert.equal(resolveImagePath(path.join(root, "boss-sitting.webp"), root, manifest), path.join(root, "boss-sitting.webp"));
});

test("file 协议拦截器对所有本地请求回调有效路径", (t) => {
  const root = fixture(t);
  const manifest = loadManifest(root);
  const calls = [];
  const protocol = {
    interceptFileProtocol(scheme, handler) {
      assert.equal(scheme, "file");
      handler({ url: "file:///" + path.join(root, "boss-sitting.png").replace(/\\/g, "/") }, (res) => calls.push(res));
    },
  };
  assert.equal(installWebImageInterceptor(protocol, root, manifest), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, path.join(root, "boss-sitting.webp"));
  assert.equal(installWebImageInterceptor(null, root, manifest), false);
  assert.equal(installWebImageInterceptor(protocol, root, null), false);
});
