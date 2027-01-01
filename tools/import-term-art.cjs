"use strict";

// 从本机下载目录的三张「24 节气创意艺术字」生成面板大字可选图片：
//   1.jpg / 2.jpg / 3.jpg  每张 500×666、2 列 × 5 行，每格为一个节气的两字艺术字
//   （第 3 张仅前 4 格有效）。原图各格行高、两字分界均不固定，且插画与笔画环绕字身，
//   必须按墨迹投影自动定位真实行/格/字边界，并以「连通域整块归属」代替逐像素硬切，
//   确保蜗牛、西瓜、荷叶、水滴、麦穗、笔画等元素完整不截断。
//   输出 128×256 竖排与 256×128 横排透明 PNG：
//     web/assets/term-art-<key>.png     竖排大字（两字上下）
//     web/assets/term-art-h-<key>.png   横排大字（两字左右）
// 用法：electron tools/import-term-art.cjs [--src <dir>] [--verify]
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const assets = path.join(root, "web", "assets");
const reportPath = path.join(root, "dist", "term-art.json");
const args = process.argv.slice(2);
const srcArg = args.indexOf("--src");
const srcDir = srcArg >= 0 && args[srcArg + 1] ? path.resolve(args[srcArg + 1])
  : "D:/RjDir/UserData/Downloads";
const verify = args.includes("--verify");

const Calendar = require(path.join(root, "web", "festival-calendar.js"));
const TERM_KEYS = Calendar.TERMS.map((t) => t.key.replace(/^term-/, ""));
// 三张原图并非按节气顺序排列，逐格人工核对字形与配图后的精确映射：[文件, 行, 列]
// 其中 1.jpg [1,0] 为「处暑」（荷叶莲花 + 处/暑）、[1,1] 为「立秋」（橙子枫叶 + 立/秋）、
// [2,1] 为「秋分」（玉米松鼠 + 秋/分），切勿仅凭季节插画推断，须以两字字形为准。
const ART_CELLS = {
  lichun: ["2.jpg", 0, 0], yushui: ["2.jpg", 0, 1], jingzhe: ["2.jpg", 1, 1],
  chunfen: ["2.jpg", 2, 0], qingming: ["2.jpg", 2, 1], guyu: ["2.jpg", 3, 0],
  lixia: ["2.jpg", 3, 1], xiaoman: ["2.jpg", 4, 0], mangzhong: ["2.jpg", 4, 1],
  xiazhi: ["1.jpg", 0, 0], xiaoshu: ["2.jpg", 1, 0], dashu: ["1.jpg", 2, 0],
  liqiu: ["1.jpg", 1, 1], chushu: ["1.jpg", 1, 0], bailu: ["1.jpg", 0, 1],
  qiufen: ["1.jpg", 2, 1], hanlu: ["1.jpg", 4, 1], shuangjiang: ["3.jpg", 0, 0],
  lidong: ["1.jpg", 4, 0], xiaoxue: ["1.jpg", 3, 1], daxue: ["1.jpg", 3, 0],
  dongzhi: ["3.jpg", 0, 1], xiaohan: ["3.jpg", 1, 0], dahan: ["3.jpg", 1, 1],
};
if (Object.keys(ART_CELLS).length !== 24 ||
  Object.keys(ART_CELLS).sort().join(",") !== TERM_KEYS.slice().sort().join(",")) {
  throw new Error("art cell mapping does not cover the 24 solar terms exactly once");
}

const files = ["1.jpg", "2.jpg", "3.jpg"];
const payload = {
  cells: ART_CELLS,
  sources: files.map((file) => ({
    file,
    data: `data:image/jpeg;base64,${fs.readFileSync(path.join(srcDir, file)).toString("base64")}`,
  })),
};

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "tangli-term-art-"));
app.setPath("userData", path.join(temp, "profile"));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 64, height: 64, show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true } });
  try {
    await win.loadURL("about:blank");
    const out = await win.webContents.executeJavaScript(`(async () => {
      const { cells, sources } = ${JSON.stringify(payload)};
      const load = async (url) => { const img = new Image(); img.src = url; await img.decode(); return img; };
      const imgs = {};
      for (const s of sources) imgs[s.file] = await load(s.data);
      const CHAR = 128, MARGIN = 4;

      const blankBands = (counts, minGap) => {
        const bands = [];
        let start = -1;
        for (let i = 0; i <= counts.length; i++) {
          const empty = i < counts.length && counts[i] <= 2;
          if (empty && start < 0) start = i;
          else if (!empty && start >= 0) {
            if (i - start >= minGap) bands.push([start, i - 1]);
            start = -1;
          }
        }
        return bands;
      };

      // 自动定位真实行边界：按全图水平墨迹投影找连续空白带，取空带中点为行分界。
      const layout = {};
      for (const s of sources) {
        const img = imgs[s.file], W = img.naturalWidth, H = img.naturalHeight;
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const a = ctx.getImageData(0, 0, W, H).data;
        const isBg = (p) => {
          const r = a[p], g = a[p + 1], b = a[p + 2];
          return r > 218 && g > 218 && b > 218 && Math.max(r, g, b) - Math.min(r, g, b) < 28;
        };
        const rowInk = new Array(H).fill(0), colInk = new Array(W).fill(0);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          if (!isBg((y * W + x) * 4)) { rowInk[y]++; colInk[x]++; }
        }
        // 忽略贴图像上下边缘的空白带，只保留真正分隔两行的内部空带
        const rowGaps = blankBands(rowInk, 2).filter(([g0, g1]) => g0 > 0 && g1 < H - 1);
        const rowBounds = [0];
        for (const [g0, g1] of rowGaps) rowBounds.push(Math.round((g0 + g1 + 1) / 2));
        rowBounds.push(H);
        const usedRows = Object.values(cells).filter(c => c[0] === s.file).map(c => c[1]);
        if (rowBounds.length < 3 || Math.max(...usedRows) + 1 >= rowBounds.length) {
          throw new Error(s.file + ' row layout mismatch: ' + rowBounds);
        }
        // 左右格分界 = 中部 (30%~70%) 最宽的空白列带中点
        const colGaps = blankBands(colInk, 2)
          .filter(([g0, g1]) => g0 >= W * 0.30 && g1 <= W * 0.70)
          .sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]));
        if (!colGaps.length) throw new Error(s.file + ' column gap not found');
        const [cg0, cg1] = colGaps[0];
        const colMid = Math.round((cg0 + cg1 + 1) / 2);
        layout[s.file] = { W, H, rowBounds, colMid, data: a };
      }

      // 去除纯白外背景（保留字内与插画封闭白），抗锯齿白边按墨色渐隐。
      const clearBackground = (img) => {
        const W = img.naturalWidth, H = img.naturalHeight;
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, W, H), a = d.data;
        const isBg = (p) => {
          const r = a[p], g = a[p + 1], b = a[p + 2];
          return r > 218 && g > 218 && b > 218 && Math.max(r, g, b) - Math.min(r, g, b) < 28;
        };
        const outside = new Uint8Array(W * H), queue = [];
        const push = (x, y) => {
          const i = y * W + x;
          if (!outside[i] && isBg(i * 4)) { outside[i] = 1; queue.push(i); }
        };
        for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1); }
        for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y); }
        for (let head = 0; head < queue.length; head++) {
          const i = queue[head], x = i % W, y = (i - x) / W;
          if (x > 0) push(x - 1, y);
          if (x < W - 1) push(x + 1, y);
          if (y > 0) push(x, y - 1);
          if (y < H - 1) push(x, y + 1);
        }
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const i = y * W + x, p = i * 4;
          if (outside[i]) { a[p + 3] = 0; continue; }
          let near = false;
          for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx >= 0 && nx < W && ny >= 0 && ny < H && outside[ny * W + nx]) { near = true; break; }
          }
          if (near && isBg(p)) {
            const ink = 255 - Math.min(a[p], a[p + 1], a[p + 2]);
            a[p + 3] = Math.round(255 * Math.max(0, Math.min(1, (ink - 8) / 55)));
          }
        }
        return { W, H, data: a };
      };

      const cleaned = {};
      for (const s of sources) cleaned[s.file] = clearBackground(imgs[s.file]);

      // 从一格中按连通域整块归属拆出左右两字，任何插画/笔画都不会被切开。
      const splitCell = (imgData, x0, y0, x1, y1) => {
        const W = imgData.W, a = imgData.data;
        const cw = x1 - x0, ch = y1 - y0, N = cw * ch;
        const alphaAt = (x, y) => a[((y0 + y) * W + (x0 + x)) * 4 + 3];
        // 1) 找两字之间的自适应字间分界：优先取中部最宽的连续空白列带中点，
        //    避免滑窗取到窄空隙而把「小满」的「八」等跨隙笔画劈开；无空白带时回退墨迹低谷。
        const prof = new Array(cw).fill(0);
        for (let x = 0; x < cw; x++) for (let y = 0; y < ch; y++) {
          if (alphaAt(x, y) > 20) prof[x]++;
        }
        let split = Math.round(cw / 2), widest = null;
        for (let x = Math.round(cw * 0.25), start = -1; x <= Math.round(cw * 0.75); x++) {
          const empty = x < cw && prof[x] <= 2;
          if (empty && start < 0) start = x;
          else if (!empty && start >= 0) {
            if (!widest || x - start > widest[1] - widest[0]) widest = [start, x - 1];
            start = -1;
          }
        }
        if (widest && widest[1] - widest[0] + 1 >= 5) {
          split = Math.round((widest[0] + widest[1]) / 2);
        } else {
          let best = Infinity;
          for (let x = Math.round(cw * 0.35); x <= Math.round(cw * 0.65); x++) {
            let sum = 0;
            for (let d = -3; d <= 3; d++) sum += prof[x + d] || 0;
            if (sum < best) { best = sum; split = x; }
          }
        }
        // 2) 8 连通域标记，记录质心，整块分配给左字或右字
        const owner = new Int8Array(N), seen = new Uint8Array(N);
        for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
          const start = y * cw + x;
          if (seen[start] || alphaAt(x, y) <= 20) continue;
          const stack = [start], pts = [];
          seen[start] = 1;
          while (stack.length) {
            const i = stack.pop(), px = i % cw, py = (i - px) / cw;
            pts.push(i);
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
              const nx = px + dx, ny = py + dy;
              if (nx < 0 || nx >= cw || ny < 0 || ny >= ch) continue;
              const ni = ny * cw + nx;
              if (!seen[ni] && alphaAt(nx, ny) > 20) { seen[ni] = 1; stack.push(ni); }
            }
          }
          let sx = 0;
          for (const i of pts) sx += i % cw;
          const side = (sx / pts.length) < split ? 1 : 2;
          for (const i of pts) owner[i] = side;
        }
        // 3) 按归属拷贝 RGBA，保留元素原始相对位置，再按全量包围盒居中缩放
        const build = (side) => {
          const c = document.createElement('canvas');
          c.width = cw; c.height = ch;
          const ctx = c.getContext('2d');
          const d = ctx.createImageData(cw, ch), b = d.data;
          let x0b = cw, y0b = ch, x1b = -1, y1b = -1;
          for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
            const i = y * cw + x;
            if (owner[i] !== side) continue;
            const sp = ((y0 + y) * W + (x0 + x)) * 4, dp = i * 4;
            if (a[sp + 3] <= 8) continue;
            b[dp] = a[sp]; b[dp + 1] = a[sp + 1]; b[dp + 2] = a[sp + 2]; b[dp + 3] = a[sp + 3];
            if (x < x0b) x0b = x; if (x > x1b) x1b = x;
            if (y < y0b) y0b = y; if (y > y1b) y1b = y;
          }
          if (x1b < x0b || y1b < y0b) throw new Error('empty art char');
          ctx.putImageData(d, 0, 0);
          const bw = x1b - x0b + 1, bh = y1b - y0b + 1;
          const out = document.createElement('canvas');
          out.width = CHAR; out.height = CHAR;
          const octx = out.getContext('2d');
          const scale = Math.min((CHAR - MARGIN * 2) / bw, (CHAR - MARGIN * 2) / bh);
          const w = bw * scale, h = bh * scale;
          octx.drawImage(c, x0b, y0b, bw, bh, (CHAR - w) / 2, (CHAR - h) / 2, w, h);
          return out;
        };
        return { first: build(1), second: build(2), split: x0 + split };
      };

      const combine = (first, second, vertical) => {
        const out = document.createElement('canvas');
        out.width = vertical ? CHAR : CHAR * 2;
        out.height = vertical ? CHAR * 2 : CHAR;
        const ctx = out.getContext('2d');
        ctx.drawImage(first, 0, 0);
        ctx.drawImage(second, vertical ? 0 : CHAR, vertical ? CHAR : 0);
        return out.toDataURL('image/png');
      };

      const results = [], geometry = {};
      for (const [key, [file, row, col]] of Object.entries(cells)) {
        const lay = layout[file], clean = cleaned[file];
        const y0 = lay.rowBounds[row], y1 = lay.rowBounds[row + 1];
        const x0 = col === 0 ? 0 : lay.colMid;
        const x1 = col === 0 ? lay.colMid : lay.W;
        const { first, second, split } = splitCell(clean, x0, y0, x1, y1);
        geometry[key] = { file, row, col, box: [x0, y0, x1, y1], split };
        results.push({ key, file, row, col,
          vertical: combine(first, second, true),
          horizontal: combine(first, second, false) });
      }
      return { sizes: sources.map(s => [s.file, imgs[s.file].naturalWidth, imgs[s.file].naturalHeight]),
        layout: Object.fromEntries(Object.entries(layout).map(([f, v]) => [f, { rowBounds: v.rowBounds, colMid: v.colMid }])),
        geometry, results };
    })()`);

    const filesOut = [];
    for (const item of out.results) {
      for (const [prefix, prop] of [["term-art-", "vertical"], ["term-art-h-", "horizontal"]]) {
        const file = prefix + item.key + ".png";
        const bytes = Buffer.from(item[prop].slice(item[prop].indexOf(",") + 1), "base64");
        if (!verify) fs.writeFileSync(path.join(assets, file), bytes);
        filesOut.push({ file, key: item.key, source: item.file, cell: [item.row, item.col], bytes: bytes.length });
      }
    }
    const report = { source: srcDir, sizes: out.sizes, layout: out.layout, geometry: out.geometry,
      mapping: ART_CELLS, count: filesOut.length, files: filesOut };
    if (!verify) {
      fs.mkdirSync(path.dirname(reportPath), { recursive: true });
      fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
    }
    const missing = filesOut.filter((f) => !fs.existsSync(path.join(assets, f.file)));
    console.log(JSON.stringify({ ok: missing.length === 0, verify, count: filesOut.length,
      sizes: out.sizes, layout: out.layout, missing: missing.map((m) => m.file) }, null, 2));
    if (missing.length) process.exitCode = 1;
  } catch (error) {
    console.error(String(error.stack || error));
    process.exitCode = 1;
  } finally {
    try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) { /* safe-delete guard */ }
    app.quit();
  }
});
