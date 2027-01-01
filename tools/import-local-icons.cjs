"use strict";

// 从本机下载目录挑选的国风素材生成 24 节气专属图标（只读源目录，只写项目资产）。
//   5.webp  24 枚红色椭圆篆刻节气印章，4 行 × 6 列，行优先 = 节气顺序，
//           自带浅灰/白棋盘底，需去底；印章外圈为独立的断续飞白弧，须完整保留。
//           原图行列间距并不均匀，必须按红墨投影定位每枚印章真实包围盒，
//           不能按 800/6 × 800/4 均分格裁切（会切掉印章上/侧边缘与笔画）。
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
      const loadCanvas = (img) => {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0);
        return c;
      };
      // 源图 24 枚椭圆形印章的间距并不均匀，按朱红像素投影提取 6 列 × 4 行的真实外沿。
      const inkRuns = (arr, min) => {
        const runs = []; let start = -1;
        for (let i = 0; i <= arr.length; i++) {
          const hit = i < arr.length && arr[i] > min;
          if (hit && start < 0) start = i;
          if (!hit && start >= 0) { runs.push([start, i - 1]); start = -1; }
        }
        return runs;
      };
      const sealCanvas = loadCanvas(await load(seal));
      const sd = sealCanvas.getContext('2d', { willReadFrequently: true })
        .getImageData(0, 0, sealCanvas.width, sealCanvas.height).data;
      const colSum = new Array(sealCanvas.width).fill(0);
      const rowSum = new Array(sealCanvas.height).fill(0);
      for (let y = 0; y < sealCanvas.height; y++) for (let x = 0; x < sealCanvas.width; x++) {
        const p = (y * sealCanvas.width + x) * 4;
        const redness = sd[p] - Math.max(sd[p + 1], sd[p + 2]);
        if (redness > 40 && sd[p] > 120) { colSum[x]++; rowSum[y]++; }
      }
      const cols = inkRuns(colSum, 3), rows = inkRuns(rowSum, 3);
      if (cols.length !== 6 || rows.length !== 4) {
        throw new Error('unexpected seal grid: ' + cols.length + 'x' + rows.length);
      }
      const pad = 4;
      const cutSeal = (i) => {
        const r = Math.floor(i / 6), c = i % 6;
        const x0 = Math.max(0, cols[c][0] - pad), y0 = Math.max(0, rows[r][0] - pad);
        const x1 = Math.min(sealCanvas.width, cols[c][1] + pad + 1);
        const y1 = Math.min(sealCanvas.height, rows[r][1] + pad + 1);
        const W = x1 - x0, H = y1 - y0;
        const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H;
        const tctx = tmp.getContext('2d', { willReadFrequently: true });
        tctx.drawImage(sealCanvas, x0, y0, W, H, 0, 0, W, H);
        const d = tctx.getImageData(0, 0, W, H), a = d.data;
        // 「朱红椭圆印面 + 白文留白 + 外圈断续飞白弧」：按红色饱和度 r - max(g,b)
        // 提取完整椭圆印章，浅灰白棋盘底（redness < 20）与白文一并透明化；
        // 椭圆边界只按真实红墨包围盒外扩 3.5px，确保外弧上下左右完整不被裁切。
        const cx = (cols[c][0] + cols[c][1]) / 2 - x0;
        const cy = (rows[r][0] + rows[r][1]) / 2 - y0;
        const rx = (cols[c][1] - cols[c][0]) / 2 + 3.5;
        const ry = (rows[r][1] - rows[r][0]) / 2 + 3.5;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const p = (y * W + x) * 4, rr = a[p], g = a[p + 1], b = a[p + 2];
          const redness = rr - Math.max(g, b);
          const dx = (x - cx) / rx, dy = (y - cy) / ry;
          const strength = Math.max(0, Math.min(1, (redness - 20) / 40));
          if (dx * dx + dy * dy > 1 || rr < 90 || strength <= 0) {
            a[p + 3] = 0;
          } else {
            a[p + 3] = Math.round(a[p + 3] * strength);
          }
        }
        tctx.putImageData(d, 0, 0);
        return { tmp, a, W, H };
      };
      const cut = async (img, order, mode) => {
        const result = [];
        for (let i = 0; i < 24; i++) {
          let tmp, a, W, H;
          if (mode === 'seal') {
            ({ tmp, a, W, H } = cutSeal(i));
          } else {
            const cols0 = 6, rows0 = 4;
            const cw = img.naturalWidth / cols0, ch = img.naturalHeight / rows0;
            const pos = order === 'row' ? { r: Math.floor(i / cols0), c: i % cols0 }
              : { r: i % rows0, c: Math.floor(i / rows0) };
            // 相邻格子的飞白/笔画会溢出到本格边缘，先对称内缩再处理。
            const ix = Math.round(cw * 0.05), iy = Math.round(ch * 0.02);
            tmp = document.createElement('canvas');
            tmp.width = Math.round(cw) - ix * 2; tmp.height = Math.round(ch) - iy * 2;
            W = tmp.width; H = tmp.height;
            const tctx = tmp.getContext('2d', { willReadFrequently: true });
            tctx.drawImage(img, pos.c * cw + ix, pos.r * ch + iy,
              cw - ix * 2, ch - iy * 2, 0, 0, W, H);
            const d = tctx.getImageData(0, 0, W, H); a = d.data;
            for (let p = 0; p < a.length; p += 4) {
              const r = a[p], g = a[p + 1], b = a[p + 2];
              if (Math.max(r, g, b) - Math.min(r, g, b) < 14 && r > 214 && r < 252) a[p + 3] = 0;
            }
            tctx.putImageData(d, 0, 0);
          }
          // 按实际主体包围盒居中缩放，四周留 4px 透明余量，保留椭圆纵横比。
          let x0 = W, y0 = H, x1 = 0, y1 = 0;
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            if (a[(y * W + x) * 4 + 3] > 20) {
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
        sealBoxes: { cols, rows },
        seals: await cut(sealImg, 'row', 'seal'),
        lanterns: await cut(lanternImg, 'col', 'lantern') };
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
      sealBoxes: out.sealBoxes, count: files.length, files };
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
