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
  const FESTIVAL_KEY = "bitan.festival.enabled";
  const OPTIONAL_KEY = "bitan.festival.optional";
  const TERMS_KEY = "bitan.festival.terms";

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

  // 节日主题只做视觉叠加：三行节气信息保持原样，窗口外或关闭设置时完全回退。
  function festivalState() {
    try { if (localStorage.getItem(FESTIVAL_KEY) === "0") return null; }
    catch (_) { /* localStorage 不可用时按默认开启处理 */ }
    const Calendar = window.FestivalCalendar;
    if (!Calendar || typeof Calendar.resolve !== "function") return null;
    let includeOptional = false;
    try { includeOptional = localStorage.getItem(OPTIONAL_KEY) === "1"; }
    catch (_) { /* localStorage 不可用时按默认关闭处理 */ }
    let includeTerms = true;
    try { includeTerms = localStorage.getItem(TERMS_KEY) !== "0"; }
    catch (_) { /* localStorage 不可用时按默认开启处理 */ }
    return Calendar.resolve(new Date(), { includeOptional, includeTerms });
  }

  // 主题色 hex -> "r,g,b"，供 CSS 用 rgba(var(--festival-rgb), a) 做渐变与光晕。
  function rgbOf(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255);
  }

  function appendFestival(el, f) {
    const isTerm = f.category === "term";
    const head = document.createElement("div");
    head.className = "st-festival-head" + (f.phase === "eve" ? " st-festival-eve" : "") +
      (isTerm ? " st-term-head" : "");
    if (f.phase !== "eve") {
      // 同图放大的淡水印作为节日底纹，与圆徽章共用一份素材。
      const mark = document.createElement("img");
      mark.className = "st-festival-watermark";
      mark.alt = "";
      mark.src = f.sprite;
      mark.onerror = () => mark.remove();
      head.appendChild(mark);
      const art = document.createElement("img");
      art.className = "st-festival-art";
      art.alt = "";
      art.src = f.sprite;
      art.onerror = () => art.remove();
      head.appendChild(art);
    }
    const copy = document.createElement("div");
    copy.className = "st-festival-copy";
    // 节气主题给一行季节眉标，与节日徽章区分但不改变卡片整体结构。
    if (isTerm) {
      const kicker = document.createElement("span");
      kicker.className = "st-festival-kicker";
      kicker.textContent = "二十四节气 · " + (f.season || "");
      copy.appendChild(kicker);
    }
    const name = document.createElement("span");
    name.className = "st-festival-name";
    name.textContent = f.phase === "eve" ? "明日 · " + f.name : f.name;
    copy.appendChild(name);
    const greeting = document.createElement("span");
    greeting.className = "st-festival-greeting";
    greeting.textContent = f.greeting;
    copy.appendChild(greeting);
    head.appendChild(copy);
    // 节庆进度徽标：仅在具备完整窗口信息时显示，测试桩不会误出现。
    let badgeText = "";
    if (isTerm) badgeText = f.phase === "eve" ? "明日交节" : "交节日";
    else if (f.phase === "eve") badgeText = "预热";
    else if (Number.isFinite(f.dayIndex) && Number.isFinite(f.totalDays) && f.totalDays > 0) {
      badgeText = "第 " + Math.max(1, f.dayIndex + 1) + " / " + f.totalDays + " 日";
    }
    if (badgeText) {
      const badge = document.createElement("span");
      badge.className = "st-festival-badge";
      badge.textContent = badgeText;
      head.appendChild(badge);
    }
    el.appendChild(head);
    const label = document.createElement("div");
    label.className = "st-section-label";
    label.textContent = "二十四节气";
    el.appendChild(label);
  }

  function render(info) {
    const el = ensureTip();
    if (!info || !info.next) return;
    // 底色与「水底时钟」的数字颜色/亮度联动；设置改动后最迟 1 秒（刷新周期）生效。
    // 模块缺失时 CSS 里的 --tip-* 缺省值仍能正常显示。
    try { window.TipPalette?.apply(el); }
    catch (_) { /* 存储或样式不可用时保留缺省皮肤 */ }
    const lines = [
      "当前节气 · " + info.current.name,
      "下一节气 · " + info.next.name + "（" + info.next.local + "）",
      "距 " + info.next.name + " · " + info.countdown,
    ];
    const f = festivalState();
    el.classList.toggle("festival-tip", !!f);
    el.classList.toggle("st-festival-solemn", !!(f && f.solemn));
    el.classList.toggle("st-eve-tip", !!(f && f.phase === "eve"));
    el.classList.toggle("st-term-tip", !!(f && f.category === "term"));
    if (f) {
      el.style.setProperty("--festival-accent", f.color);
      const rgb = rgbOf(f.color);
      if (rgb) el.style.setProperty("--festival-rgb", rgb);
      else el.style.removeProperty("--festival-rgb");
    } else {
      el.style.removeProperty("--festival-accent");
      el.style.removeProperty("--festival-rgb");
    }
    el.textContent = "";
    if (f) appendFestival(el, f);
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
    const el = ensureTip();
    el.classList.remove("hidden");
    // 每次浮出重新触发入场动画（render 只重建子节点，元素本身不重建）。
    el.style.animation = "none";
    void el.offsetWidth;
    el.style.animation = "";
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
