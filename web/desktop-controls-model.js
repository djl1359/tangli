(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.DesktopControlsModel = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  // 桌面模式控件工厂的共享声明与纯逻辑。
  // 平铺态下原生 select/range/color/text 不响应模拟输入，必须由 DOM 控件工厂接管；
  // 新增设置项时运行 audit() 即可确认是否被覆盖。
  const CONTROL_TYPES = Object.freeze([
    Object.freeze({ kind: "select", selector: "select", click: true, drag: false }),
    Object.freeze({ kind: "range", selector: 'input[type="range"]', click: false, drag: true }),
    Object.freeze({ kind: "color", selector: 'input[type="color"]', click: true, drag: false }),
    Object.freeze({ kind: "text", selector: 'input[type="text"], input[type="search"], input:not([type])', click: true, drag: false }),
  ]);

  function controlKind(el) {
    if (!el) return "";
    const tag = String(el.tagName || "").toUpperCase();
    if (tag === "SELECT") return "select";
    if (tag !== "INPUT") return "";
    const type = String(el.type || "text").toLowerCase();
    if (type === "range") return "range";
    if (type === "color") return "color";
    if (type === "text" || type === "search" || type === "") return "text";
    return "";
  }

  function rangeValueFromClientX({ min = 0, max = 100, step = 1, rectLeft = 0, rectWidth = 1, clientX = 0 }) {
    const lo = Number(min) || 0, hi = Number(max) || 100;
    const st = Number(step) || 1;
    const width = Number(rectWidth);
    if (!Number.isFinite(width) || width <= 0) return lo;
    const ratio = Math.max(0, Math.min(1, (Number(clientX) - rectLeft) / width));
    let value = lo + ratio * (hi - lo);
    if (st > 0) value = lo + Math.round((value - lo) / st) * st;
    return Math.max(Math.min(lo, hi), Math.min(Math.max(lo, hi), value));
  }

  // 由真实 DOM 元素数组生成回归清单：覆盖状态、禁用状态与建议选择器。
  function buildRegressionChecklist(elements) {
    const out = [];
    for (const el of Array.from(elements || [])) {
      const kind = controlKind(el);
      if (!kind) continue;
      out.push({
        id: el.id || "",
        kind,
        selector: CONTROL_TYPES.find((t) => t.kind === kind)?.selector || "",
        supported: true,
        disabled: !!el.disabled,
        readOnly: !!el.readOnly,
        label: el.getAttribute?.("aria-label") || el.title || "",
      });
    }
    return out;
  }

  return { CONTROL_TYPES, controlKind, rangeValueFromClientX, buildRegressionChecklist };
});
