"use strict";

// 将 web/ 下的 PNG/JPG 构建源转换为 WebP，并生成 web/image-manifest.json。
// 原图保留为构建源；Electron 启动时通过 file 协议拦截把清单中的原图请求重定向到 WebP。
// 用法：electron tools/webp-assets.cjs [--apply|--verify]
// 默认只输出体积报告，不写文件。
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const web = path.join(root, "web");
const manifestPath = path.join(web, "image-manifest.json");
const QUALITY = 0.94;
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const verify = args.includes("--verify");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-webp-assets-"));
app.setPath("userData", path.join(temp, "profile"));

function listImages(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listImages(full, out);
    else if (/\.(png|jpe?g)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

function rel(file) {
  return path.relative(web, file).split(path.sep).join("/");
}

function webpFor(file) {
  return file.replace(/\.(png|jpe?g)$/i, ".webp");
}

async function convertOne(win, file) {
  const source = fs.readFileSync(file);
  const mime = /\.png$/i.test(file) ? "image/png" : "image/jpeg";
  const dataUrl = `data:${mime};base64,${source.toString("base64")}`;
  const result = await win.webContents.executeJavaScript(`(async () => {
    const img = new Image();
    img.src = ${JSON.stringify(dataUrl)};
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    return { width: canvas.width, height: canvas.height, data: canvas.toDataURL("image/webp", ${QUALITY}) };
  })()`);
  const bytes = Buffer.from(result.data.slice(result.data.indexOf(",") + 1), "base64");
  return { bytes, width: result.width, height: result.height, sourceSize: source.length };
}

async function verifyOne(win, file, webpFile) {
  const load = `(dataUrl) => new Promise((resolve, reject) => {
    const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = dataUrl;
  })`;
  const orig = fs.readFileSync(file);
  const converted = fs.readFileSync(webpFile);
  const mime = /\.png$/i.test(file) ? "image/png" : "image/jpeg";
  const payload = {
    a: `data:${mime};base64,${orig.toString("base64")}`,
    b: `data:image/webp;base64,${converted.toString("base64")}`,
  };
  return win.webContents.executeJavaScript(`(async () => {
    const load = ${load};
    const [a, b] = await Promise.all([load(${JSON.stringify(payload.a)}), load(${JSON.stringify(payload.b)})]);
    if (a.naturalWidth !== b.naturalWidth || a.naturalHeight !== b.naturalHeight) {
      return { ok: false, reason: "dimensions" };
    }
    const c = document.createElement("canvas");
    c.width = a.naturalWidth; c.height = a.naturalHeight;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(a, 0, 0);
    const pa = ctx.getImageData(0, 0, c.width, c.height).data;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(b, 0, 0);
    const pb = ctx.getImageData(0, 0, c.width, c.height).data;
    // 检查透明通道覆盖率与平均不透明度，防止透明部件被填成实底。
    let opaqueA = 0, opaqueB = 0, sumAlphaDiff = 0;
    for (let i = 3; i < pa.length; i += 4) {
      if (pa[i] >= 128) opaqueA++;
      if (pb[i] >= 128) opaqueB++;
      sumAlphaDiff += Math.abs(pa[i] - pb[i]);
    }
    const pixels = pa.length / 4;
    return { ok: Math.abs(opaqueA - opaqueB) / pixels < 0.02 && sumAlphaDiff / pixels < 12,
      alphaDelta: +(Math.abs(opaqueA - opaqueB) / pixels).toFixed(5),
      meanAlphaDiff: +(sumAlphaDiff / pixels).toFixed(2) };
  })()`);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 64, height: 64, show: false,
    webPreferences: { backgroundThrottling: false, contextIsolation: true } });
  try {
    await win.loadURL("about:blank");
    const files = listImages(web).sort();
    if (verify) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      let ok = 0, failed = [];
      for (const [name, entry] of Object.entries(manifest.files || {})) {
        const original = path.join(web, name);
        const converted = path.join(web, entry.webp);
        if (!fs.existsSync(original) || !fs.existsSync(converted)) { failed.push([name, "missing"]); continue; }
        const res = await verifyOne(win, original, converted);
        if (res.ok) ok++; else failed.push([name, res.reason || JSON.stringify(res)]);
      }
      console.log(JSON.stringify({ ok, failed, total: Object.keys(manifest.files || {}).length }, null, 2));
      process.exitCode = failed.length ? 1 : 0;
      return;
    }
    const filesMap = {};
    let originalBytes = 0, convertedBytes = 0, convertedCount = 0, skipped = 0;
    for (const file of files) {
      const size = fs.statSync(file).size;
      originalBytes += size;
      const result = await convertOne(win, file);
      // 仅当体积明显下降时才采用 WebP；避免小图反而变大。
      if (result.bytes.length >= size * 0.98) { skipped++; continue; }
      const webp = webpFor(file);
      filesMap[rel(file)] = { webp: rel(webp), width: result.width, height: result.height,
        originalBytes: size, webpBytes: result.bytes.length };
      convertedBytes += result.bytes.length;
      convertedCount++;
      if (apply) fs.writeFileSync(webp, result.bytes);
    }
    let remaining = 0;
    for (const file of files) {
      if (filesMap[rel(file)]) remaining += filesMap[rel(file)].webpBytes;
      else remaining += fs.statSync(file).size;
    }
    const manifest = {
      version: 1, quality: QUALITY,
      stats: { images: files.length, converted: convertedCount, skipped,
        originalBytes, totalAssetBytes: remaining, savedBytes: originalBytes - remaining },
      files: filesMap,
    };
    if (apply) fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    console.log(JSON.stringify({ ...manifest.stats, apply, manifest: rel(manifestPath) }, null, 2));
  } finally {
    win.destroy();
    try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) {}
    app.quit();
  }
});
