"use strict";

// 从本机下载目录挑选的国风素材生成 24 节气专属图标（只读源目录，只写项目资产）。
//   5.webp  24 枚红色椭圆篆刻节气印章，4 行 × 6 列，行优先 = 节气顺序，透明底。
//   6.png   24 盏毛笔书法节气灯笼，4 行 × 6 列，列优先 = 节气顺序，浅灰底需去背。
// 输出统一 128×128 透明 PNG：assets/term-seal-<key>.png 与 assets/term-lantern-<key>.png。
// 用法：electron tools/import-local-icons.cjs [--src <dir>] [--verify]
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const assets = path.join(root, "web", "assets");
const reportPath = path.join(root, "dist", "local-icons.json");
const args = process.argv.slice(2);
const srcArg = args.indexOf("--src");
const srcDir = srcArg >= 0 && args[srcArg + 1] ? path.resolve(args[srcArg + 1])
  : "D:/RjDir/UserData/Downloads";
const verify = args.includes("--verify");
// 两张素材的格子顺序都是「立春起」的标准 24 节气顺序（印章按行、灯笼按列），
// 与判定表 TERMS 的黄经顺序（春分起）不同，故单独定义网格顺序并校验 key 集合一致。
const Calendar = require(path.join(root, "web", "festival-calendar.js"));
const GRID_ORDER = ["lichun", "yushui", "jingzhe", "chunfen", "qingming", "guyu",
  "lixia", "xiaoman", "mangzhong", "xiazhi", "xiaoshu", "dashu",
  "liqiu", "chushu", "bailu", "qiufen", "hanlu", "shuangjiang",
  "lidong", "xiaoxue", "daxue", "dongzhi", "xiaohan", "dahan"];
const TERM_KEYS = Calendar.TERMS.map((t) => t.key.replace(/^term-/, ""));
if (GRID_ORDER.length !== 24 || GRID_ORDER.some((k) => !TERM_KEYS.includes(k)) ||
  new Set(GRID_ORDER).size !== 24) throw new Error("grid order does not match the 24 term keys");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-local-icons-"));
app.setPath("userData", path.join(temp, "profile"));

function dataUrl(file) {
  const mime = /\.webp$/i.test(file) ? "image/webp" : "image/png";
  return `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 64, height: 64, show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true } });
  try {
    await win.loadURL("about:blank");
    const payload = {
      seal: dataUrl(path.join(srcDir, "5.webp")),
      lantern: dataUrl(path.join(srcDir, "6.png")),
      keys: GRID_ORDER,
    };
    const out = await win.webContents.executeJavaScript(`(async () => {
      const { seal, lantern, keys } = ${JSON.stringify(payload)};
      const load = async (url) => { const img = new Image(); img.src = url; await img.decode(); return img; };
      const OUT = 128;
      const cut = async (img, order, removeBg) => {
        const cols = 6, rows = 4;
        const cw = img.naturalWidth / cols, ch = img.naturalHeight / rows;
        const result = [];
        for (let i = 0; i < 24; i++) {
          const pos = order === 'row' ? { r: Math.floor(i / cols), c: i % cols }
            : { r: i % rows, c: Math.floor(i / rows) };
          const tmp = document.createElement('canvas');
          tmp.width = Math.round(cw); tmp.height = Math.round(ch);
          const tctx = tmp.getContext('2d', { willReadFrequently: true });
          tctx.drawImage(img, pos.c * cw, pos.r * ch, cw, ch, 0, 0, tmp.width, tmp.height);
          if (removeBg) {
            const d = tctx.getImageData(0, 0, tmp.width, tmp.height), a = d.data;
            for (let p = 0; p < a.length; p += 4) {
              const r = a[p], g = a[p + 1], b = a[p + 2];
              const gray = Math.max(r, g, b) - Math.min(r, g, b) < 14;
              if (gray && r > 214 && r < 252) a[p + 3] = 0;
            }
            tctx.putImageData(d, 0, 0);
          }
          const px = tctx.getImageData(0, 0, tmp.width, tmp.height).data;
          let x0 = tmp.width, y0 = tmp.height, x1 = 0, y1 = 0;
          for (let y = 0; y < tmp.height; y++) for (let x = 0; x < tmp.width; x++) {
            if (px[(y * tmp.width + x) * 4 + 3] > 20) {
              if (x < x0) x0 = x; if (x > x1) x1 = x;
              if (y < y0) y0 = y; if (y > y1) y1 = y;
            }
          }
          if (x1 <= x0 || y1 <= y0) throw new Error('empty cell ' + i);
          const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
          const canvas = document.createElement('canvas');
          canvas.width = OUT; canvas.height = OUT;
          const ctx = canvas.getContext('2d');
          const scale = Math.min((OUT - 4) / bw, (OUT - 4) / bh);
          const w = bw * scale, h = bh * scale;
          ctx.drawImage(tmp, x0, y0, bw, bh, (OUT - w) / 2, (OUT - h) / 2, w, h);
          result.push({ key: keys[i], data: canvas.toDataURL('image/png') });
        }
        return result;
      };
      const sealImg = await load(seal), lanternImg = await load(lantern);
      return { sealSize: [sealImg.naturalWidth, sealImg.naturalHeight],
        lanternSize: [lanternImg.naturalWidth, lanternImg.naturalHeight],
        seals: await cut(sealImg, 'row', false),
        lanterns: await cut(lanternImg, 'col', true) };
    })()`);

    const files = [];
    for (const [prefix, list] of [["term-seal", out.seals], ["term-lantern", out.lanterns]]) {
      for (const item of list) {
        const file = prefix + "-" + item.key + ".png";
        const bytes = Buffer.from(item.data.slice(item.data.indexOf(",") + 1), "base64");
        if (!verify) fs.writeFileSync(path.join(assets, file), bytes);
        files.push({ file, key: item.key, bytes: bytes.length });
      }
    }
    const report = { source: srcDir, sealSize: out.sealSize, lanternSize: out.lanternSize,
      count: files.length, files };
    const missing = files.filter((f) => !fs.existsSync(path.join(assets, f.file)));
    if (!verify) fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    if (!verify) fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ ok: missing.length === 0, verify, count: files.length,
      sealSize: out.sealSize, lanternSize: out.lanternSize, missing: missing.map((m) => m.file) }, null, 2));
    if (missing.length) process.exitCode = 1;
  } catch (error) {
    console.error(String(error.stack || error));
    process.exitCode = 1;
  } finally {
    try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) { /* safe-delete guard */ }
    app.quit();
  }
});
