"use strict";

// 只读运行诊断模型：汇总各显示器位置、缩放、桌面覆盖状态与性能档位。
// 纯函数，不访问系统 API，便于单元测试。

const PERFORMANCE_PROFILES = Object.freeze(["quality", "balanced", "smooth", "economy"]);

function rectEquals(a, b) {
  return !!a && !!b && ["x", "y", "width", "height"].every((k) => Number(a[k]) === Number(b[k]));
}

function buildDiagnosticsModel({
  displays = [], wallpaperWindows = new Map(), wallpaperOn = false,
  mode = "auto", fps = null, profiles = PERFORMANCE_PROFILES, now = Date.now(),
} = {}) {
  const list = (Array.isArray(displays) ? displays : []).map((d) => {
    const entry = wallpaperWindows instanceof Map ? wallpaperWindows.get(d.id) : null;
    const bounds = d.bounds || {};
    const workArea = d.workArea || {};
    const attached = !!entry;
    const covered = !!wallpaperOn && attached && rectEquals(entry.rect, d.rect || bounds);
    return {
      id: d.id,
      label: d.label || "",
      primary: !!d.primary,
      bounds: { x: bounds.x || 0, y: bounds.y || 0, width: bounds.width || 0, height: bounds.height || 0 },
      workArea: { x: workArea.x || 0, y: workArea.y || 0, width: workArea.width || 0, height: workArea.height || 0 },
      scaleFactor: Number(d.scaleFactor) || 1,
      attached,
      covered,
      actualRect: entry?.rect ? { ...entry.rect } : null,
    };
  });
  const coveredCount = list.filter((d) => d.covered).length;
  return {
    updatedAt: now,
    wallpaperOn: !!wallpaperOn,
    displays: list,
    summary: {
      displayCount: list.length,
      attachedCount: list.filter((d) => d.attached).length,
      coveredCount,
      allCovered: list.length > 0 && coveredCount === list.length,
    },
    performance: {
      mode: String(mode || "auto"),
      profiles: Array.from(profiles),
      fps: Number.isFinite(fps) && fps > 0 ? Math.round(fps * 10) / 10 : null,
    },
  };
}

function formatDiagnostics(model) {
  if (!model) return "暂无诊断数据";
  const lines = [
    `更新时间：${new Date(model.updatedAt || Date.now()).toLocaleTimeString()}`,
    `桌面模式：${model.wallpaperOn ? "已铺到桌面" : "普通窗口"}`,
    `显示器：${model.summary.displayCount} 台，覆盖 ${model.summary.coveredCount} 台`,
    `性能档位：${model.performance.mode}${model.performance.fps ? `（约 ${model.performance.fps} FPS）` : ""}`,
    "",
  ];
  model.displays.forEach((d, i) => {
    lines.push(`#${i + 1} ${d.label || `显示器 ${d.id}`}${d.primary ? " [主屏]" : ""}`);
    lines.push(`  位置：(${d.bounds.x}, ${d.bounds.y})  ${d.bounds.width}×${d.bounds.height}  缩放：${d.scaleFactor}`);
    lines.push(`  附加：${d.attached ? "是" : "否"}  桌面覆盖：${d.covered ? "正常" : "未覆盖"}`);
    if (d.actualRect && !rectEquals(d.actualRect, d.bounds)) {
      lines.push(`  实际矩形：(${d.actualRect.x}, ${d.actualRect.y}) ${d.actualRect.width}×${d.actualRect.height}`);
    }
  });
  return lines.join("\n");
}

module.exports = { PERFORMANCE_PROFILES, rectEquals, buildDiagnosticsModel, formatDiagnostics };
