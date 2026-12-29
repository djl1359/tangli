"use strict";

(function () {
  function render(model) {
    const summary = document.getElementById("diag-summary");
    const tbody = document.getElementById("diag-displays");
    const detail = document.getElementById("diag-detail");
    if (!model) { detail.textContent = "暂无诊断数据"; return; }
    const chips = [
      `桌面模式：${model.wallpaperOn ? "已铺到桌面" : "普通窗口"}`,
      `显示器：${model.summary.displayCount} 台 / 覆盖 ${model.summary.coveredCount} 台`,
      `性能档位：${model.performance.mode}${model.performance.fps ? ` · ${model.performance.fps} FPS` : ""}`,
    ];
    summary.textContent = "";
    for (const text of chips) {
      const span = document.createElement("span");
      span.className = "chip";
      span.textContent = text;
      summary.appendChild(span);
    }
    tbody.textContent = "";
    model.displays.forEach((d, index) => {
      const tr = document.createElement("tr");
      const name = document.createElement("td");
      name.textContent = `${d.label || `显示器 ${d.id}`}${d.primary ? "（主屏）" : ""}`;
      const rect = document.createElement("td");
      rect.textContent = `(${d.bounds.x}, ${d.bounds.y}) ${d.bounds.width}×${d.bounds.height}`;
      const scale = document.createElement("td");
      scale.textContent = `${d.scaleFactor}×`;
      const covered = document.createElement("td");
      covered.className = d.covered ? "ok" : "warn";
      covered.textContent = d.covered ? "正常" : (model.wallpaperOn ? "未覆盖" : "未铺桌面");
      tr.append(name, rect, scale, covered);
      tbody.appendChild(tr);
    });
    detail.textContent = model.text || JSON.stringify(model, null, 2);
  }

  function refresh() {
    Promise.resolve(window.diagnostics?.get?.()).then((model) => render(model)).catch((err) => {
      document.getElementById("diag-detail").textContent = `读取失败：${err?.message || err}`;
    });
  }

  document.getElementById("diag-refresh").addEventListener("click", refresh);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") window.diagnostics?.close?.();
  });
  refresh();
})();
