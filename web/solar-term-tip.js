(() => {
  "use strict";

  // 农历悬停节气提示：鼠标停留在池底农历行上超过 5 秒，浮出当前节气、
  // 下一节气时间与到下一节气的倒计时。移开即隐藏。
  // 兼容桌面平铺模式：鼠标事件由 C# 助手模拟投递，pointermove 仍会被派发，
  // 因此这里复用与走马灯一致的「坐标 + 计时」判定，不依赖 hover 伪类。
  // 计时用 setTimeout/setInterval 而非 rAF：后台/隐藏窗口里 rAF 会被节流。

  const HOVER_MS = 5000;
  const REFRESH_MS = 1000;
  const TIP_ID = "solar-term-tip";

  let tipEl = null;
  let hoverSince = 0;
  let hovering = false;
  let visible = false;
  let lastInfo = null;
  let showTimer = null;
  let hitProxy = null;

  function ensureTip() {
    if (tipEl) return tipEl;
    tipEl = document.getElementById(TIP_ID);
    if (!tipEl) {
      tipEl = document.createElement("div");
      tipEl.id = TIP_ID;
      tipEl.className = "solar-term-tip hidden";
      document.body.appendChild(tipEl);
    }
    return tipEl;
  }

  function lunarRect() {
    const pond = window.Pond;
    if (!pond || typeof pond.getLunarRect !== "function") return null;
    const r = pond.getLunarRect();
    if (!r) return null;
    const canvas = document.getElementById("pond");
    let ox = 0, oy = 0;
    if (canvas && typeof canvas.getBoundingClientRect === "function") {
      const cr = canvas.getBoundingClientRect();
      ox = cr.left || 0; oy = cr.top || 0;
    }
    return { left: r.left + ox, right: r.right + ox, top: r.top + oy, bottom: r.bottom + oy, cx: r.cx + ox, cy: r.cy + oy };
  }

  // In F11 desktop mode mouse events are injected by the C# helper only inside
  // registered control regions. The lunar row is canvas-drawn, so keep a tiny
  // invisible proxy element over it and register it as a control.
  function syncHitProxy() {
    const r = lunarRect();
    const bridge = window.pondDeskBridge;
    if (!r || !bridge || typeof bridge.addControl !== "function") {
      if (hitProxy) {
        if (bridge && typeof bridge.removeControl === "function") bridge.removeControl(hitProxy);
        hitProxy.remove(); hitProxy = null;
      }
      return;
    }
    if (!hitProxy) {
      hitProxy = document.createElement("div");
      hitProxy.className = "solar-term-hit";
      document.body.appendChild(hitProxy);
    }
    hitProxy.style.left = r.left + "px";
    hitProxy.style.top = r.top + "px";
    hitProxy.style.width = Math.max(1, r.right - r.left) + "px";
    hitProxy.style.height = Math.max(1, r.bottom - r.top) + "px";
    // Re-register every tick: the preload clears extraControls when desktop
    // mode is toggled, and addControl is idempotent (Set + deduped report).
    bridge.addControl(hitProxy);
  }

  function buildInfo() {
    const SolarTerm = window.SolarTerm;
    if (!SolarTerm || typeof SolarTerm.solarTermInfo !== "function") return null;
    return SolarTerm.solarTermInfo(new Date());
  }

  function render(info) {
    const el = ensureTip();
    if (!info || !info.next) return;
    const lines = [
      "当前节气 · " + info.current.name,
      "下一节气 · " + info.next.name + "（" + info.next.local + "）",
      "距 " + info.next.name + " · " + info.countdown,
    ];
    el.textContent = "";
    lines.forEach((text, i) => {
      const row = document.createElement("div");
      row.className = "st-row" + (i === 0 ? " st-current" : "");
      row.textContent = text;
      el.appendChild(row);
    });
    const rect = lunarRect();
    if (rect) {
      const x = Math.max(90, Math.min((window.innerWidth || 1920) - 90, rect.cx));
      el.style.left = x + "px";
      el.style.top = (rect.bottom + 10) + "px";
    }
  }

  // Keeps the desktop hit-proxy aligned with the lunar row and refreshes the
  // countdown while the tooltip is open. Runs at 1 Hz regardless of visibility.
  function refresh() {
    syncHitProxy();
    if (!visible) return;
    const info = buildInfo();
    if (info) { lastInfo = info; render(info); }
  }

  function show() {
    if (visible) return;
    const info = buildInfo();
    if (!info) return;
    lastInfo = info;
    render(info);
    ensureTip().classList.remove("hidden");
    visible = true;
  }

  function hide() {
    if (!visible) return;
    ensureTip().classList.add("hidden");
    visible = false;
  }

  function within(point) {
    if (!point) return false;
    const r = lunarRect();
    if (!r) return false;
    return point.x >= r.left && point.x <= r.right && point.y >= r.top && point.y <= r.bottom;
  }

  function clearShowTimer() {
    if (showTimer) { clearTimeout(showTimer); showTimer = null; }
  }

  function onMove(x, y) {
    const inside = within({ x, y });
    if (inside && !hovering) {
      hovering = true;
      hoverSince = Date.now();
      clearShowTimer();
      showTimer = setTimeout(() => {
        showTimer = null;
        if (hovering) show();
      }, HOVER_MS);
    } else if (!inside && hovering) {
      hovering = false;
      hoverSince = 0;
      clearShowTimer();
      hide();
    } else if (!inside && visible) {
      hide();
    }
  }

  function leave() {
    hovering = false;
    hoverSince = 0;
    clearShowTimer();
    hide();
  }

  window.addEventListener("pointermove", (e) => onMove(e.clientX, e.clientY), true);
  window.addEventListener("mousemove", (e) => onMove(e.clientX, e.clientY), true);
  window.addEventListener("pointerleave", leave);
  window.addEventListener("blur", leave);
  // 池底显示设置变化后命中区会移动/消失，离开窗口或切页时收起提示。
  window.addEventListener("storage", leave);

  setInterval(refresh, REFRESH_MS);
  syncHitProxy();

  window.SolarTermTip = {
    hoverMs: HOVER_MS,
    onMove,
    show,
    hide,
    state: () => ({
      hovering, visible,
      heldMs: hovering ? Date.now() - hoverSince : 0,
      info: lastInfo,
    }),
  };
})();
