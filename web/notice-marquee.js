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

  function hide() {
    track.classList.remove("run");
    setPaused(false);
    track.textContent = "";
    root.classList.add("hidden");
  }

  function show(text, model) {
    const m = model && Number.isFinite(model.width) ? model : localModel(String(text || ""));
    applyModel(m);
    track.classList.remove("run");
    track.textContent = String(text || m.text || "").slice(0, 200);
    root.classList.remove("hidden");
    // 若鼠标仍在文字上，新提醒从暂停状态开始，移开后立即继续。
    setPaused(track.matches(":hover"));
    // 强制重排以重启动画，保证每次提醒都完整播放 5 次
    void track.offsetWidth;
    track.classList.add("run");
    return { repeats: m.repeats, durationMs: m.durationMs, totalMs: m.repeats * m.durationMs };
  }

  track.addEventListener("animationend", hide);
  // 悬停暂停滚动，移开继续；不改动动画本身的重复次数与时长。
  track.addEventListener("mouseenter", () => setPaused(true));
  track.addEventListener("mouseleave", () => setPaused(false));
  window.addEventListener("resize", () => {
    if (!root.classList.contains("hidden") && track.textContent) {
      applyModel(localModel(track.textContent));
    }
  });

  window.noticeMarquee = { show, hide, state: () => ({
    visible: !root.classList.contains("hidden"),
    text: track.textContent,
    repeats: Number(root.style.getPropertyValue("--nm-repeats")) || DEFAULTS.repeats,
    mask: root.style.getPropertyValue("--nm-mask"),
    width: root.style.getPropertyValue("--nm-width"),
    top: root.style.getPropertyValue("--nm-top"),
    running: track.classList.contains("run"),
    paused: track.style.animationPlayState === "paused",
    pointerEvents: getComputedStyle(track).pointerEvents,
  }) };

  const wallpaper = window.wallpaper;
  if (wallpaper && typeof wallpaper.onNoticeMarquee === "function") {
    wallpaper.onNoticeMarquee((payload) => {
      const p = typeof payload === "string" ? { text: payload } : (payload || {});
      show(p.text, p.model);
    });
  }
})();
