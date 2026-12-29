"use strict";

// 多来源未读聚合与托盘角标（纯逻辑，不读取任何消息正文）。
// 单一来源保持原有文案；多来源并发时聚合为「微信 2 · QQ 1」，
// 托盘图标右下角叠加未读总数角标，已读或忽略后自动恢复原图标。

const SOURCE_LABELS = Object.freeze({ wechat: "微信", qq: "QQ", system: "系统通知" });
const SOURCE_ORDER = Object.freeze(["wechat", "qq", "system"]);

const DIGITS = Object.freeze({
  "0": ["111", "101", "101", "101", "111"],
  "1": ["010", "110", "010", "010", "111"],
  "2": ["111", "001", "111", "100", "111"],
  "3": ["111", "001", "111", "001", "111"],
  "4": ["101", "101", "111", "001", "001"],
  "5": ["111", "100", "111", "001", "111"],
  "6": ["111", "100", "111", "101", "111"],
  "7": ["111", "001", "001", "010", "010"],
  "8": ["111", "101", "111", "101", "111"],
  "9": ["111", "101", "111", "001", "111"],
  "+": ["000", "010", "111", "010", "000"],
});

function normalizeSources(active) {
  const list = Array.isArray(active) ? active : [];
  const seen = new Set();
  const out = [];
  for (const raw of SOURCE_ORDER) if (list.includes(raw) && !seen.has(raw)) { out.push(raw); seen.add(raw); }
  for (const raw of list) {
    const key = String(raw || "").toLowerCase();
    if (key && !seen.has(key)) { out.push(key); seen.add(key); }
  }
  return out;
}

function countFor(source, counts) {
  const value = Number(counts && counts[source]);
  return Number.isFinite(value) && value > 0 ? Math.min(999, Math.floor(value)) : 0;
}

function totalUnreadCount(active, counts) {
  let total = 0;
  for (const source of normalizeSources(active)) total += countFor(source, counts);
  return total;
}

function aggregateUnread(active, counts = {}) {
  const sources = normalizeSources(active);
  if (!sources.length) return { sources: [], count: 0, text: "" };
  const parts = [];
  let known = true;
  for (const source of sources) {
    const count = countFor(source, counts);
    const label = SOURCE_LABELS[source] || source;
    if (count) parts.push(`${label} ${count}`);
    else { known = false; parts.push(label); }
  }
  if (sources.length === 1) {
    return {
      sources,
      count: countFor(sources[0], counts),
      text: known && countFor(sources[0], counts)
        ? `${parts[0]} · 点击忽略`
        : `${SOURCE_LABELS[sources[0]] || sources[0]}有未读消息 · 点击忽略`,
    };
  }
  const count = totalUnreadCount(sources, counts);
  return {
    sources,
    count,
    text: `${parts.join(" · ")}有新消息 · 点击忽略`,
  };
}

// 在 32x32 RGBA 位图上叠加 99+ 角标；返回新的 RGBA Buffer，不修改输入。
function composeBadgeBitmap(base, width, height, count) {
  const w = Number(width), h = Number(height);
  const n = Math.min(99, Math.max(0, Math.floor(Number(count) || 0)));
  if (!Buffer.isBuffer(base) || base.length !== w * h * 4 || n <= 0) return base;
  const out = Buffer.from(base);
  const cx = w - 9, cy = h - 9, radius = 9;
  const setPixel = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = a;
  };
  for (let y = cy - radius - 1; y <= cy + radius + 1; y++) {
    for (let x = cx - radius - 1; x <= cx + radius + 1; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= radius - 1.2) setPixel(x, y, 228, 67, 59);
      else if (d <= radius) setPixel(x, y, 255, 255, 255);
    }
  }
  const label = n > 99 ? "99+" : String(n);
  const scale = label.length === 1 ? 2 : 1;
  const glyphW = 3 * scale, glyphH = 5 * scale, gap = scale;
  const totalW = label.length * glyphW + (label.length - 1) * gap;
  const startX = cx - Math.floor(totalW / 2), startY = cy - Math.floor(glyphH / 2);
  Array.from(label).forEach((ch, idx) => {
    const rows = DIGITS[ch];
    if (!rows) return;
    const ox = startX + idx * (glyphW + gap);
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 3; c++) {
        if (rows[r][c] !== "1") continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) setPixel(ox + c * scale + sx, startY + r * scale + sy, 255, 255, 255);
        }
      }
    }
  });
  return out;
}

// 由 Electron nativeImage 生成带角标的图标；Electron 不可用时返回 null。
function badgeForCount(baseImage, count, electron = null) {
  const nativeImage = electron?.nativeImage || (() => { try { return require("electron").nativeImage; } catch (_) { return null; } })();
  if (!nativeImage || !baseImage || !baseImage.getSize) return null;
  const { width, height } = baseImage.getSize();
  const bitmap = baseImage.toBitmap();
  const composed = composeBadgeBitmap(bitmap, width, height, count);
  return composed === bitmap ? baseImage : nativeImage.createFromBitmap(composed, { width, height });
}

module.exports = {
  SOURCE_LABELS, SOURCE_ORDER, normalizeSources, countFor,
  totalUnreadCount, aggregateUnread, composeBadgeBitmap, badgeForCount,
};
