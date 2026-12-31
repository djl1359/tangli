"use strict";

// 生成节气提示浮层的圆徽章素材，两族互不复用：
//   web/assets/festival-tip-<key>.png   17 个节日主题
//   web/assets/term-tip-<拼音>.png      24 个节气主题
// 均为 256×256 透明，仅供浮层的徽章与淡水印使用；池塘不做节日装饰。
// 主色与主题表一一对应（web/festival-calendar.js）。
// 生成后运行 `electron tools/webp-assets.cjs --apply` 统一转换为 WebP
// 并更新 web/image-manifest.json。
// 用法：electron tools/festival-assets.cjs

const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { FESTIVALS, TERMS } = require("../web/festival-calendar.js");

const root = path.resolve(__dirname, "..");
const assets = path.join(root, "web", "assets");

// 局部坐标 0..52（中心 26,26），渲染时统一放大到 256 画布。
const FESTIVAL_SYMBOLS = {
  spring: '<rect x="17" y="12" width="18" height="26" rx="9"/><path d="M21 12 H31 M21 38 H31 M26 8 V12 M26 38 V44"/>',
  chuxi: '<circle cx="26" cy="26" r="3"/><path d="M26 8 V16 M26 36 V44 M8 26 H16 M36 26 H44 M13 13 L19 19 M39 39 L33 33 M39 13 L33 19 M13 39 L19 33"/>',
  lantern: '<circle cx="18" cy="27" r="7"/><circle cx="33" cy="24" r="6"/><circle cx="27" cy="36" r="5"/><path d="M9 42 Q26 50 43 42"/>',
  longtaitou: '<path d="M10 34 Q18 16 30 20 Q40 24 42 12"/><path d="M24 20 L20 13 M33 20 L35 12"/><circle cx="16" cy="32" r="2"/>',
  shangsi: '<path d="M8 36 Q18 30 26 36 Q34 42 44 34"/><path d="M18 26 Q26 16 34 26 Q26 32 18 26 Z"/><path d="M26 26 V36"/>',
  qingming: '<path d="M14 8 Q24 26 18 46"/><path d="M19 20 Q28 14 32 10 M20 30 Q30 28 36 22 M18 39 Q26 39 31 35"/>',
  duanwu: '<path d="M26 9 L41 35 L11 35 Z"/><path d="M16 26 H36 M26 9 V35"/>',
  qixi: '<path d="M8 40 Q26 8 44 40"/><circle cx="18" cy="21" r="2.5"/><circle cx="34" cy="21" r="2.5"/><path d="M12 44 H42"/>',
  zhongyuan: '<path d="M12 30 Q26 12 40 30 Z"/><path d="M9 30 H43 M18 37 H34 M26 30 V40"/>',
  midautumn: '<circle cx="26" cy="24" r="12"/><circle cx="22" cy="21" r="1.5" fill="white" stroke="none"/><circle cx="31" cy="27" r="1.5" fill="white" stroke="none"/><path d="M8 42 Q15 38 21 42 M31 42 Q38 38 45 42"/>',
  chongyang: '<circle cx="26" cy="26" r="4"/><path d="M26 8 V17 M26 35 V44 M8 26 H17 M35 26 H44 M13 13 L20 20 M39 39 L32 32 M39 13 L32 20 M13 39 L20 32"/>',
  laba: '<path d="M10 27 H42 Q40 41 26 41 Q12 41 10 27 Z"/><path d="M20 20 Q24 16 20 11 M31 20 Q35 16 31 11"/>',
  xiaonian: '<rect x="14" y="14" width="24" height="24" rx="2" transform="rotate(45 26 26)"/><path d="M26 16 V36 M16 26 H36"/>',
  dongzhi: '<path d="M26 9 V43 M11 18 L41 34 M11 34 L41 18"/><circle cx="26" cy="26" r="3"/>',
  newyear: '<rect x="11" y="14" width="30" height="28" rx="3"/><path d="M11 22 H41 M20 10 V18 M32 10 V18"/><circle cx="26" cy="32" r="3"/>',
  labour: '<path d="M14 40 V18 M14 18 Q26 8 38 18 V40"/><path d="M10 40 H42 M20 30 H32"/>',
  nationalday: '<path d="M12 12 H40 L36 26 L40 42 H12 Z"/><path d="M12 12 V46"/><circle cx="24" cy="22" r="2"/>',
};

// 24 节气专用线稿：与节日徽章构图语言一致，但符号取自然物候与季节特征。
const TERM_SYMBOLS = {
  chunfen: '<circle cx="26" cy="26" r="15"/><path d="M26 11 V41 M11 26 H41"/><circle cx="19" cy="26" r="2.5" fill="#fff" stroke="none"/>',
  qingming: '<path d="M14 8 Q24 26 18 46"/><path d="M19 20 Q28 14 32 10 M20 30 Q30 28 36 22 M18 39 Q26 39 31 35"/>',
  guyu: '<path d="M12 20 Q16 12 24 16 Q30 9 38 17 Q44 17 42 23 H13 Q9 23 12 20 Z"/><path d="M18 28 L16 34 M26 28 L24 36 M34 28 L32 34"/><path d="M26 38 Q22 43 26 46 Q30 43 26 38 Z"/>',
  lixia: '<circle cx="26" cy="22" r="9"/><path d="M26 6 V11 M26 33 V38 M10 22 H15 M37 22 H42"/><path d="M14 42 Q26 30 38 42 Q26 46 14 42 Z"/>',
  xiaoman: '<path d="M26 44 V14"/><path d="M26 18 Q20 16 20 22 Q26 24 26 18 M26 18 Q32 16 32 22 Q26 24 26 18 M26 26 Q20 24 20 30 Q26 32 26 26 M26 26 Q32 24 32 30 Q26 32 26 26 M26 34 Q20 32 20 38 Q26 40 26 34 M26 34 Q32 32 32 38 Q26 40 26 34"/>',
  mangzhong: '<path d="M26 44 V12 M26 12 L20 18 M26 12 L32 18"/><path d="M18 40 Q26 32 34 40 Q26 46 18 40 Z"/>',
  xiazhi: '<circle cx="26" cy="20" r="10"/><path d="M26 4 V10 M10 20 H16 M36 20 H42 M14 12 L18 16 M38 12 L34 16"/><path d="M8 40 H44 M26 34 V40"/>',
  xiaoshu: '<circle cx="26" cy="18" r="7"/><path d="M14 32 Q20 26 26 32 Q32 38 38 32 M14 40 Q20 34 26 40 Q32 46 38 40"/>',
  dashu: '<circle cx="26" cy="26" r="9"/><path d="M26 6 V14 M26 38 V46 M6 26 H14 M38 26 H46 M12 12 L17 17 M40 40 L35 35 M40 12 L35 17 M12 40 L17 35"/>',
  liqiu: '<path d="M14 38 Q12 18 38 14 Q38 38 20 40 Q16 40 14 38 Z"/><path d="M14 38 Q26 28 38 14 M22 34 V26 M30 26 V18"/>',
  chushu: '<path d="M10 20 Q14 12 22 16 Q28 10 36 16 Q42 16 40 22"/><path d="M8 30 H30 Q34 30 34 34 M8 38 H24 Q28 38 28 42"/>',
  bailu: '<path d="M26 12 Q34 24 34 30 A8 8 0 0 1 18 30 Q18 24 26 12 Z"/><path d="M8 44 Q14 36 18 44 M34 44 Q40 36 46 44"/>',
  qiufen: '<circle cx="26" cy="26" r="15"/><path d="M26 11 V41 M11 26 H41"/><path d="M34 18 Q40 26 34 34 Q30 26 34 18 Z"/>',
  hanlu: '<circle cx="26" cy="24" r="4"/><path d="M26 8 V17 M26 31 V40 M10 24 H19 M33 24 H42 M15 13 L21 19 M37 35 L31 29 M37 13 L31 19 M15 35 L21 29"/><path d="M40 40 L44 44"/>',
  shuangjiang: '<path d="M26 8 V44 M11 17 L41 35 M11 35 L41 17"/><path d="M26 8 L22 13 M26 8 L30 13 M26 44 L22 39 M26 44 L30 39"/>',
  lidong: '<rect x="14" y="10" width="24" height="32" rx="2"/><path d="M26 10 V42 M14 26 H38"/>',
  xiaoxue: '<path d="M26 8 V44 M11 17 L41 35 M11 35 L41 17"/><circle cx="26" cy="26" r="3"/>',
  daxue: '<path d="M8 40 L22 18 L30 30 L36 22 L46 40 Z"/><path d="M18 10 V16 M15 12 H21 M32 8 V14 M29 10 H35"/>',
  dongzhi: '<path d="M26 9 V43 M11 18 L41 34 M11 34 L41 18"/><circle cx="26" cy="26" r="3"/>',
  xiaohan: '<path d="M10 42 Q22 34 26 20 Q30 14 40 10"/><circle cx="20" cy="32" r="3"/><circle cx="30" cy="20" r="3"/><circle cx="38" cy="14" r="2.5"/>',
  dahan: '<path d="M26 6 V46 M6 26 H46 M12 12 L40 40 M40 12 L12 40"/><rect x="20" y="20" width="12" height="12" rx="2" transform="rotate(45 26 26)"/>',
  lichun: '<path d="M26 44 V22"/><path d="M26 26 Q14 24 14 14 Q26 14 26 26 Z"/><path d="M26 32 Q38 30 38 20 Q26 20 26 32 Z"/>',
  yushui: '<path d="M12 22 Q16 12 24 16 Q30 10 38 18 Q44 18 42 24 H13 Q9 24 12 22 Z"/><path d="M18 30 L16 38 M26 30 L24 40 M34 30 L32 38"/>',
  jingzhe: '<path d="M28 8 L16 28 H26 L22 44 L38 22 H28 Z"/><path d="M8 44 H44"/>',
};

const ENTRIES = FESTIVALS.map((f) => ({ entry: f, prefix: "festival-tip", symbol: f.key, file: f.key }))
  .concat(TERMS.map((t) => {
    const short = t.key.replace(/^term-/, "");
    return { entry: t, prefix: "term-tip", symbol: short, file: short };
  }));

function drawScript(item) {
  const svg = (item.prefix === "term-tip" ? TERM_SYMBOLS : FESTIVAL_SYMBOLS)[item.symbol];
  if (!svg) throw new Error("missing symbol for " + item.symbol);
  return `(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 256; canvas.height = 256;
    const g = canvas.getContext("2d");
    const color = ${JSON.stringify(item.entry.color)};
    const svg = ${JSON.stringify(svg)};
    g.globalAlpha = 0.9;
    g.fillStyle = color;
    g.beginPath(); g.arc(128, 128, 104, 0, Math.PI * 2); g.fill();
    // 徽章缩到 48px 显示，线稿必须足够粗才不会退化成纯色圆片。
    g.globalAlpha = 0.6;
    g.strokeStyle = "#ffffff"; g.lineWidth = 2.4;
    g.beginPath(); g.arc(128, 128, 92, 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.globalAlpha = 0.65;
      g.beginPath(); g.arc(128 + Math.cos(a) * 118, 128 + Math.sin(a) * 118, 3.4, 0, Math.PI * 2); g.fill();
    }
    const scale = 1.85;
    g.save();
    g.translate(128 - 26 * scale, 128 - 26 * scale);
    g.scale(scale, scale);
    g.globalAlpha = 0.95;
    g.strokeStyle = "#ffffff"; g.fillStyle = "#ffffff";
    const holder = document.createElement("div");
    holder.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 52 52" width="52" height="52" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round">' + svg + '</svg>';
    const node = holder.firstChild;
    const xml = new XMLSerializer().serializeToString(node);
    const img = new Image();
    img.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(xml)));
    await img.decode();
    g.drawImage(img, 0, 0, 52, 52);
    g.restore();
    return canvas.toDataURL("image/png");
  })()`;
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL("about:blank");
  fs.mkdirSync(assets, { recursive: true });
  for (const item of ENTRIES) {
    const dataUrl = await win.webContents.executeJavaScript(drawScript(item));
    const bytes = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
    const file = path.join(assets, item.prefix + "-" + item.file + ".png");
    fs.writeFileSync(file, bytes);
    console.log(item.prefix + "-" + item.file, bytes.length, "bytes");
  }
  win.destroy();
  app.quit();
}).catch((err) => { console.error(err); app.exit(1); });
