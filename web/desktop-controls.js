"use strict";

// 桌面模式适配层：铺到桌面后 Windows 鼠标被底层助手接管，渲染层收到的
// 是模拟事件。原生 select / range / color / text 不会响应模拟点击，这里
// 用可交互的 DOM 控件代替，保证池塘设置在平铺状态下也能逐项操作。
(function () {
  const bridge = window.pondDeskBridge;
  let popup = null;
  let popupAnchor = null;
  let popupCleanup = null;
  let activeRange = null;

  function desktop() {
    return document.body.classList.contains("wallpaper-mode");
  }

  function closePopup(restoreFocus = false) {
    if (!popup) return;
    const anchor = popupAnchor;
    popup.remove();
    if (popupCleanup) popupCleanup();
    popup = null;
    popupAnchor = null;
    popupCleanup = null;
    if (restoreFocus && anchor && anchor.isConnected && typeof anchor.focus === "function") anchor.focus();
  }

  function mountPopup(node, anchor) {
    closePopup();
    document.body.appendChild(node);
    popup = node;
    popupAnchor = anchor;
    if (bridge && typeof bridge.addControl === "function") {
      bridge.addControl(node);
      popupCleanup = () => bridge.removeControl(node);
    }
  }

  function placePopup(node, anchor) {
    const r = anchor.getBoundingClientRect();
    const width = Math.max(140, Math.min(280, r.width || 180));
    node.style.minWidth = width + "px";
    node.style.left = Math.max(4, Math.min(r.left, window.innerWidth - width - 4)) + "px";
    const height = Math.min(node.scrollHeight || 48, 280);
    node.style.top = Math.max(4, Math.min(r.bottom + 4, window.innerHeight - height - 4)) + "px";
  }

  function openSelect(select) {
    if (popupAnchor === select) { closePopup(); return; }
    const box = document.createElement("div");
    box.className = "desktop-option-popup";
    box.setAttribute("role", "listbox");
    for (const option of select.options) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "desktop-option" + (option.selected ? " selected" : "");
      item.textContent = option.textContent;
      item.disabled = !!option.disabled;
      item.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (option.disabled) return;
        select.value = option.value;
        select.dispatchEvent(new Event("input", { bubbles: true }));
        select.dispatchEvent(new Event("change", { bubbles: true }));
        closePopup();
      });
      box.appendChild(item);
    }
    mountPopup(box, select);
    placePopup(box, select);
    box.querySelector("button:not([disabled])")?.focus();
  }

  function openColor(input) {
    if (popupAnchor === input) { closePopup(); return; }
    const presets = ["#1e4e46", "#3c4741", "#f6f1e4", "#d97b5b", "#e7b95f", "#73a98a",
      "#4c83a8", "#8467a8", "#cf6b8b", "#2f3c46", "#ffffff", "#000000"];
    if (input.value && !presets.includes(input.value)) presets.unshift(input.value);
    const box = document.createElement("div");
    box.className = "desktop-option-popup desktop-color-popup";
    for (const color of presets) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "desktop-color-option" + (color === input.value ? " selected" : "");
      item.style.background = color;
      item.title = color;
      item.setAttribute("aria-label", color);
      item.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        input.value = color;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
        closePopup();
      });
      box.appendChild(item);
    }
    const custom = document.createElement("button");
    custom.type = "button";
    custom.className = "desktop-option desktop-color-custom";
    custom.textContent = "自定义颜色…";
    custom.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      closePopup();
      if (!window.desktopTools || typeof window.desktopTools.prompt !== "function") return;
      window.desktopTools.prompt({ title: "颜色值（#RRGGBB）", value: input.value, maxLength: 7 })
        .then((value) => {
          if (!/^#[0-9a-fA-F]{6}$/.test(String(value || ""))) return;
          input.value = String(value);
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        })
        .catch(() => {});
    });
    box.appendChild(custom);
    mountPopup(box, input);
    placePopup(box, input);
    box.querySelector("button:not([disabled])")?.focus();
  }

  function openText(input) {
    if (!window.desktopTools || typeof window.desktopTools.prompt !== "function") return;
    const label = input.getAttribute("aria-label") || input.placeholder || "输入内容";
    window.desktopTools.prompt({ title: label, value: input.value, maxLength: input.maxLength || 120 })
      .then((value) => {
        if (value == null) return;
        input.value = String(value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      })
      .catch(() => {});
  }

  const model = window.DesktopControlsModel || (typeof require === "function" ? require("./desktop-controls-model") : null);
  const CLICK_HANDLERS = { select: openSelect, color: openColor, text: openText };

  // 控件工厂：每条声明对应一类原生控件在桌面模拟输入下的替代交互。
  const factory = Object.freeze({
    types: model ? model.CONTROL_TYPES : [],
    find(target) {
      if (!model || !target) return null;
      for (const type of model.CONTROL_TYPES) {
        const el = target.closest?.(type.selector);
        if (!el) continue;
        if (type.kind === "text" && (el.disabled || el.readOnly)) return null;
        return { type, element: el };
      }
      return null;
    },
    audit(root = document) {
      if (!model || !root) return [];
      const selector = model.CONTROL_TYPES.map((t) => t.selector).join(",");
      return model.buildRegressionChecklist(root.querySelectorAll(selector));
    },
  });

  function applyRange(input, clientX) {
    const rect = input.getBoundingClientRect();
    if (!rect.width) return;
    const next = String(model.rangeValueFromClientX({
      min: input.min, max: input.max, step: input.step,
      rectLeft: rect.left, rectWidth: rect.width, clientX,
    }));
    if (input.value === next) return;
    input.value = next;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  document.addEventListener("click", (event) => {
    if (!desktop() || !(event.target instanceof Element)) return;
    const hit = factory.find(event.target);
    if (hit && hit.type.click && !hit.element.disabled) {
      event.preventDefault();
      event.stopPropagation();
      CLICK_HANDLERS[hit.type.kind]?.(hit.element);
      return;
    }
    if (popup && !popup.contains(event.target)) closePopup();
  });

  document.addEventListener("mousedown", (event) => {
    if (!desktop() || !(event.target instanceof Element)) return;
    const hit = factory.find(event.target);
    if (!hit || !hit.type.drag || hit.element.disabled) return;
    event.preventDefault();
    activeRange = hit.element;
    applyRange(activeRange, event.clientX);
  }, true);

  document.addEventListener("mousemove", (event) => {
    if (!desktop() || !activeRange) return;
    applyRange(activeRange, event.clientX);
  }, true);

  document.addEventListener("mouseup", () => {
    if (!activeRange) return;
    const range = activeRange;
    activeRange = null;
    range.dispatchEvent(new Event("change", { bubbles: true }));
  }, true);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && popup) {
      event.preventDefault();
      closePopup(true);
    }
  }, true);

  if (window.wallpaper && typeof window.wallpaper.onChange === "function") {
    window.wallpaper.onChange(() => { closePopup(); activeRange = null; });
  }

  window.desktopControls = {
    state: () => ({
      popup: !!popup,
      popupAnchor: popupAnchor && popupAnchor.id,
      activeRange: !!activeRange,
    }),
    types: () => factory.types.map((t) => ({ kind: t.kind, selector: t.selector, click: t.click, drag: t.drag })),
    audit: () => factory.audit(),
    closePopup,
  };
})();
