"use strict";

// 将 web/ 内的 PNG/JPG 请求重定向到已生成的 WebP 资产。
// 原图仍保留为构建源；未转换或 WebP 缺失时自动回退原图，避免画面缺图。
const fs = require("node:fs");
const path = require("node:path");
const { fileURLToPath } = require("node:url");

function normalizeRelative(rel) {
  return String(rel || "").split(path.sep).join("/").replace(/^\/+/, "");
}

function loadManifest(webRoot, fsApi = fs) {
  const file = path.join(webRoot, "image-manifest.json");
  try {
    const data = JSON.parse(fsApi.readFileSync(file, "utf8"));
    if (!data || data.version !== 1 || !data.files || typeof data.files !== "object") return null;
    return data;
  } catch (_) {
    return null;
  }
}

// 返回应实际读取的磁盘路径；纯函数（除 fs.existsSync 存在性检查）。
function resolveImagePath(filePath, webRoot, manifest, fsApi = fs) {
  if (!manifest || !filePath) return filePath;
  const root = path.resolve(webRoot);
  const full = path.resolve(filePath);
  const rel = normalizeRelative(path.relative(root, full));
  if (!rel || rel.startsWith("../") || rel.startsWith("/")) return filePath;
  const entry = manifest.files[rel];
  if (!entry || !entry.webp) return filePath;
  const target = path.resolve(root, entry.webp);
  const targetRel = normalizeRelative(path.relative(root, target));
  if (targetRel.startsWith("../") || targetRel.startsWith("/")) return filePath;
  return fsApi.existsSync(target) ? target : filePath;
}

function installWebImageInterceptor(protocol, webRoot, manifest, fsApi = fs) {
  if (!protocol || !manifest) return false;
  const root = path.resolve(webRoot);
  protocol.interceptFileProtocol("file", (request, callback) => {
    let original;
    try { original = fileURLToPath(request.url); }
    catch (_) { return callback({ error: -6 }); }
    return callback({ path: resolveImagePath(original, root, manifest, fsApi) });
  });
  return true;
}

module.exports = { normalizeRelative, loadManifest, resolveImagePath, installWebImageInterceptor };
