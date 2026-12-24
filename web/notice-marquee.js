"use strict";

// 通知走马灯渲染端：消费主进程广播的 { text, model }，应用布局/渐隐参数并播放 5 次滚动。
// 纯 DOM 操作，不触碰系统权限；主进程负责通知检测与限流。
(function () {
  const root = document.getElementById("notice-marquee");
  const track = document.getElementById("notice-marquee-text");
  if (!root || !track) return;

  const DEFAULTS = {
    widthRatio: 1 / 3, topRatio: 0.14, repeats: 5, durationMs: 6000,
    edgeFadeRatio: 0.24, heightPx: 44, fontSizePx: 18,
  };

  function localModel(text) {
    const w = window.innerWidth || 1920;
    const h = window.innerHeight || 1080;
    const e1 = Math.round(DEFAULTS.edgeFadeRatio * 100);
    const e2 = Math.round((1 - DEFAULTS.edgeFadeRatio) * 100);
    return {
      text: text, width: Math.round(w * DEFAULTS.widthRatio),
      left: Math.round((w - w * DEFAULTS.widthRatio) / 2),
      top: Math.round(h * DEFAULTS.topRatio), height: DEFAULTS.heightPx,
      fontSize: DEFAULTS.fontSizePx, repeats: DEFAULTS.repeats,
      durationMs: DEFAULTS.durationMs,
      maskImage: `linear-gradient(90deg, transparent 0%, #000 ${e1}%, #000 ${e2}%, transparent 100%)`,
    };
  }

  function applyModel(m) {
    root.style.setProperty("--nm-width", m.width + "px");
    root.style.setProperty("--nm-left", m.left + "px");
    root.style.setProperty("--nm-top", m.top + "px");
    root.style.setProperty("--nm-height", m.height + "px");
    root.style.setProperty("--nm-font", m.fontSize + "px");
    root.style.setProperty("--nm-duration", m.durationMs + "ms");
    root.style.setProperty("--nm-repeats", String(m.repeats));
    root.style.setProperty("--nm-mask", m.maskImage);
  }

  function setPaused(paused) {
    track.style.animationPlayState = paused ? "paused" : "running";
    root.classList.toggle("paused", !!paused);
  }

  // 桌面模式下鼠标事件由 C# 助手模拟投递，浏览器不会生成 mouseenter /
  // mouseleave，文字自己滚到光标下也不会触发新事件。这里按坐标判断悬停，
  // 并在提醒可见期间逐帧复核，两种模式行为一致。
  let hovered = false;
  let hoverPoint = null;
  let raf = 0;
  // 未读持续提醒：无限循环滚动，直到点击忽略或主进程判定已读/超时。
  let persistent = false;
  let activeSource = "";
  function insideMarquee(point) {
    if (!point) return false;
    const r = track.getBoundingClientRect();
    const c = root.getBoundingClientRect();
    return point.x >= Math.max(r.left, c.left) && point.x <= Math.min(r.right, c.right) &&
      point.y >= c.top && point.y <= c.bottom;
  }
  function syncHover() {
    const inside = insideMarquee(hoverPoint);
    if (inside === hovered) return;
    hovered = inside;
    setPaused(inside);
  }
  function tick() {
    raf = 0;
    if (root.classList.contains("hidden")) return;
    syncHover();
    raf = requestAnimationFrame(tick);
  }
  function startTick() { if (!raf) raf = requestAnimationFrame(tick); }

  function hide() {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    hovered = false;
    persistent = false;
    activeSource = "";
    track.classList.remove("run");
    root.classList.remove("persistent");
    setPaused(false);
    track.textContent = "";
    root.classList.add("hidden");
  }

  function show(text, model, meta) {
    const m = model && Number.isFinite(model.width) ? model : localModel(String(text || ""));
    applyModel(m);
    persistent = !!(meta && meta.persistent);
    activeSource = String((meta && meta.source) || "");
    root.style.setProperty("--nm-repeats", persistent ? "infinite" : String(m.repeats));
    root.classList.toggle("persistent", persistent);
    track.classList.remove("run");
    track.textContent = String(text || m.text || "").slice(0, 200);
    root.classList.remove("hidden");
    // 若鼠标仍在文字上，新提醒从暂停状态开始，移开后立即继续。
    hovered = false;
    syncHover();
    // 强制重排以重启动画，保证每次提醒都完整播放 5 次
    void track.offsetWidth;
    track.classList.add("run");
    startTick();
    return { repeats: persistent ? Infinity : m.repeats, durationMs: m.durationMs,
      totalMs: persistent ? Infinity : m.repeats * m.durationMs, persistent, source: activeSource };
  }

  // 普通提醒播完 N 次自动收起；未读提醒保持无限循环。
  track.addEventListener("animationend", () => { if (!persistent) hide(); });
  // 保留原生事件作为即时响应，坐标复核负责桌面模拟事件与滚动文字。
  track.addEventListener("mouseenter", () => { hovered = true; setPaused(true); });
  track.addEventListener("mouseleave", () => {
    if (insideMarquee(hoverPoint)) return;
    hovered = false;
    setPaused(false);
  });
  window.addEventListener("mousemove", (event) => {
    hoverPoint = { x: event.clientX, y: event.clientY };
    syncHover();
  }, true);
  window.addEventListener("pointerleave", () => { hoverPoint = null; syncHover(); });
  window.addEventListener("resize", () => {
    if (!root.classList.contains("hidden") && track.textContent) {
      applyModel(localModel(track.textContent));
    }
  });

  // 点击走马灯消息即忽略本轮未读；主进程广播隐藏给所有窗口。
  track.addEventListener("click", (event) => {
    if (!persistent) return;
    event.preventDefault();
    event.stopPropagation();
    const bridge = window.wallpaper;
    if (bridge && typeof bridge.ignoreNotice === "function") {
      Promise.resolve(bridge.ignoreNotice(activeSource)).then((ok) => {
        if (ok !== false) hide();
      }).catch(() => hide());
    } else hide();
  });

  window.noticeMarquee = { show, hide, state: () => ({
    visible: !root.classList.contains("hidden"),
    text: track.textContent,
    repeats: Number(root.style.getPropertyValue("--nm-repeats")) || DEFAULTS.repeats,
    iterationCount: root.style.getPropertyValue("--nm-repeats").trim(),
    persistent, source: activeSource,
    mask: root.style.getPropertyValue("--nm-mask"),
    width: root.style.getPropertyValue("--nm-width"),
    top: root.style.getPropertyValue("--nm-top"),
    running: track.classList.contains("run"),
    paused: track.style.animationPlayState === "paused",
    hovered: hovered,
    pointerEvents: getComputedStyle(track).pointerEvents,
  }) };

  const wallpaper = window.wallpaper;
  if (wallpaper && typeof wallpaper.onNoticeMarquee === "function") {
    wallpaper.onNoticeMarquee((payload) => {
      const p = typeof payload === "string" ? { text: payload } : (payload || {});
      show(p.text, p.model, p);
    });
    if (typeof wallpaper.onNoticeMarqueeHide === "function") {
      wallpaper.onNoticeMarqueeHide(() => hide());
    }
  }
})();
