(() => {
  "use strict";

  // 节日 / 节气左侧信息面板：仅在主题窗口生效时，占据屏幕左侧 1/3 范围。
  // 竖排（默认）为传统中式国风版式：超大毛笔书法主标题、左侧竖排小字、
  // 右下方篆刻印章、印章下方两列行楷祝福；横排为可切换的简洁对照版。
  // 与节气提示浮层共用同一套判定与开关；不触碰池塘 Canvas 绘制。

  const PANEL_ID = "festival-panel";
  const PANEL_KEY = "bitan.festival.panel";
  const OPACITY_KEY = "bitan.festival.panel.opacity";
  const EDGE_KEY = "bitan.festival.panel.edge";
  const VERTICAL_KEY = "bitan.festival.panel.vertical";
  const FESTIVAL_KEY = "bitan.festival.enabled";
  const OPTIONAL_KEY = "bitan.festival.optional";
  const TERMS_KEY = "bitan.festival.terms";
  const DEFAULT_OPACITY = 88;
  const MIN_OPACITY = 20;
  const DEFAULT_EDGE = 0;
  const REFRESH_MS = 1000;

  let panelEl = null;
  let signature = "";

  function ensurePanel() {
    if (panelEl) return panelEl;
    panelEl = document.getElementById(PANEL_ID);
    if (!panelEl) {
      panelEl = document.createElement("div");
      panelEl.id = PANEL_ID;
      panelEl.className = "festival-panel hidden";
      document.body.appendChild(panelEl);
    }
    return panelEl;
  }

  function stored(key, fallback) {
    try {
      const value = localStorage.getItem(key);
      return value === null || value === undefined || value === "" ? fallback : value;
    } catch (_) { return fallback; }
  }

  function clampPercent(raw, fallback, min) {
    const n = Number(raw);
    return Number.isFinite(n) ? Math.min(100, Math.max(min, Math.round(n))) : fallback;
  }

  function settings() {
    const opacity = clampPercent(stored(OPACITY_KEY, DEFAULT_OPACITY), DEFAULT_OPACITY, MIN_OPACITY);
    const edge = clampPercent(stored(EDGE_KEY, DEFAULT_EDGE), DEFAULT_EDGE, 0);
    return {
      enabled: stored(PANEL_KEY, "1") !== "0",
      opacity, edge,
      vertical: stored(VERTICAL_KEY, "1") !== "0",
      festivalEnabled: stored(FESTIVAL_KEY, "1") !== "0",
      includeOptional: stored(OPTIONAL_KEY, "0") === "1",
      includeTerms: stored(TERMS_KEY, "1") !== "0",
    };
  }

  function resolveTheme(cfg) {
    if (!cfg.enabled || !cfg.festivalEnabled) return null;
    const Calendar = window.FestivalCalendar;
    if (!Calendar || typeof Calendar.resolve !== "function") return null;
    try {
      return Calendar.resolve(new Date(), { includeOptional: cfg.includeOptional, includeTerms: cfg.includeTerms });
    } catch (_) { return null; }
  }

  function rgbOf(hex) {
    const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(hex || "").trim());
    if (!m) return null;
    let h = m[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const n = parseInt(h, 16);
    return ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255);
  }

  function node(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = text;
    return el;
  }

  function addIcon(cls, src) {
    const img = node("img", cls);
    img.alt = "";
    img.src = src;
    img.onerror = () => img.remove();
    return img;
  }

  function kickerOf(theme) {
    return theme.category === "term" ? "二十四节气 · " + (theme.season || "") : "中国传统节日";
  }

  function metaOf(theme) {
    return theme.phase === "eve"
      ? "明日预告 · 提前一天"
      : "第 " + Math.max(1, (theme.dayIndex || 0) + 1) + " / " + theme.totalDays + " 日";
  }

  // 印章取主题名前两字（去掉「节」后缀），保证文字清晰准确、无造字。
  function sealText(theme) {
    return String(theme.name || "").replace(/节$/, "").slice(0, 2);
  }

  // 祝福按逗号均分成两列，保留原文片段，不拆断词语、不产生错字。
  function blessingColumns(text) {
    const clean = String(text || "").replace(/[。！？；]+$/, "");
    const parts = clean.split(/[，、]/).map((s) => s.trim()).filter(Boolean);
    if (parts.length < 2) return [clean, ""];
    const mid = Math.ceil(parts.length / 2);
    return [parts.slice(0, mid).join("，"), parts.slice(mid).join("，")];
  }

  // 竖排国风：三列错落网格，左对齐，右侧留白。
  function renderVertical(el, theme, content, mainIcon) {
    const box = node("div", "fp-box fp-art");

    const side = node("div", "fp-side");
    side.appendChild(node("div", "fp-kicker", kickerOf(theme)));
    if (content.dayLabel) side.appendChild(node("div", "fp-day-label", content.dayLabel));
    side.appendChild(node("div", "fp-proverb", "「" + content.proverb + "」"));
    side.appendChild(addIcon("fp-icon", mainIcon));
    box.appendChild(side);

    // 超大毛笔书法主标题：红橙渐变、飞白笔触、金色光晕（见 style.css）。
    box.appendChild(node("h2", "fp-name", theme.name));

    const seal = node("div", "fp-seal");
    for (const ch of sealText(theme)) seal.appendChild(node("span", "fp-seal-char", ch));
    seal.setAttribute("aria-label", "篆刻印章：" + sealText(theme));
    box.appendChild(seal);

    const [first, second] = blessingColumns(content.blessing);
    const blessing = node("div", "fp-blessing");
    blessing.dataset.blessing = content.blessing;
    blessing.appendChild(node("span", "fp-blessing-col", first));
    if (second) blessing.appendChild(node("span", "fp-blessing-col", second));
    box.appendChild(blessing);

    const details = node("div", "fp-details");
    details.appendChild(node("p", "fp-summary", content.summary));
    details.appendChild(node("div", "fp-meta", metaOf(theme)));
    if (theme.phase === "eve") details.appendChild(node("div", "fp-eve-note", "明日 · 交节在即"));
    box.appendChild(details);

    el.appendChild(box);
  }

  // 横排：保留原有简洁版式，作为「竖排文字」关闭后的对照。
  function renderHorizontal(el, theme, content, mainIcon) {
    const box = node("div", "fp-box");
    const head = node("div", "fp-head");
    head.appendChild(node("div", "fp-kicker", kickerOf(theme)));
    if (content.dayLabel) head.appendChild(node("div", "fp-day-label", content.dayLabel));
    const iconRow = node("div", "fp-icon-row");
    iconRow.appendChild(addIcon("fp-icon", mainIcon));
    head.appendChild(iconRow);
    box.appendChild(head);
    box.appendChild(node("h2", "fp-name", theme.phase === "eve" ? "明日 · " + theme.name : theme.name));
    box.appendChild(node("div", "fp-rule"));
    box.appendChild(node("p", "fp-summary", content.summary));
    box.appendChild(node("p", "fp-blessing", content.blessing));
    box.appendChild(node("p", "fp-proverb", "「" + content.proverb + "」"));
    box.appendChild(node("div", "fp-meta", metaOf(theme)));
    el.appendChild(box);
  }

  function render(el, theme, content, cfg) {
    el.classList.toggle("fp-term", theme.category === "term");
    el.classList.toggle("fp-eve", theme.phase === "eve");
    el.classList.toggle("fp-solemn", !!theme.solemn);
    el.classList.toggle("fp-vertical", cfg.vertical);
    el.style.setProperty("--fp-accent", theme.color);
    const rgb = rgbOf(theme.color);
    if (rgb) el.style.setProperty("--fp-rgb", rgb);
    else el.style.removeProperty("--fp-rgb");
    el.style.setProperty("--fp-opacity", (cfg.opacity / 100).toFixed(2));
    el.style.setProperty("--fp-edge", (cfg.edge / 100).toFixed(2));
    // 宣纸底色沿用「水底时钟」颜色/亮度联动的 --tip-* 变量。
    try { window.TipPalette?.apply(el); } catch (_) { /* CSS 缺省值兜底 */ }

    el.textContent = "";
    el.appendChild(node("div", "fp-wash"));
    // 节气主题使用本地国风素材：红篆刻印章作主图标，书法灯笼作淡水印；
    // 节日主题继续使用已本地化的网络表情图标。
    const isTerm = theme.category === "term";
    const Content = window.FestivalPanelContent;
    const mainIcon = (isTerm && Content.localIconFor?.(theme.key)) || content.icon;
    const watermark = (isTerm && Content.lanternFor?.(theme.key)) || content.icon;
    el.appendChild(addIcon("fp-watermark", watermark));
    if (cfg.vertical) renderVertical(el, theme, content, mainIcon);
    else renderHorizontal(el, theme, content, mainIcon);
  }

  function skinKey() {
    try {
      const skin = window.PondClock?.readSkin?.();
      if (skin) return skin.color + "|" + skin.opacity;
    } catch (_) { /* ignore */ }
    return "";
  }

  function refresh() {
    const cfg = settings();
    const el = ensurePanel();
    const Content = window.FestivalPanelContent;
    const theme = resolveTheme(cfg);
    if (!theme || !Content || typeof Content.contentFor !== "function") {
      el.classList.add("hidden");
      signature = "";
      return;
    }
    const content = Content.contentFor(theme.key, theme.dayIndex);
    if (!content) {
      el.classList.add("hidden");
      signature = "";
      return;
    }
    const sig = [theme.key, theme.phase, theme.category, theme.dayIndex,
      cfg.opacity, cfg.edge, cfg.vertical, skinKey()].join("|");
    const wasHidden = el.classList.contains("hidden");
    if (sig === signature && !wasHidden) return;
    render(el, theme, content, cfg);
    if (wasHidden) {
      el.classList.remove("hidden");
      el.style.animation = "none";
      void el.offsetWidth;
      el.style.animation = "";
    }
    signature = sig;
  }

  window.addEventListener("storage", refresh);
  setInterval(refresh, REFRESH_MS);
  refresh();

  window.FestivalPanel = {
    refresh,
    settings,
    state: () => {
      const el = ensurePanel();
      const blessing = el.querySelector(".fp-blessing");
      return {
        visible: !el.classList.contains("hidden"),
        name: (el.querySelector(".fp-name") || {}).textContent || "",
        kicker: (el.querySelector(".fp-kicker") || {}).textContent || "",
        dayLabel: (el.querySelector(".fp-day-label") || {}).textContent || "",
        summary: (el.querySelector(".fp-summary") || {}).textContent || "",
        blessing: blessing ? (blessing.dataset.blessing || blessing.textContent) : "",
        proverb: (el.querySelector(".fp-proverb") || {}).textContent || "",
        icon: (el.querySelector(".fp-icon") || {}).getAttribute?.("src") || "",
        seal: (el.querySelector(".fp-seal") || {}).textContent || "",
        blessingCols: el.querySelectorAll(".fp-blessing-col").length,
        art: el.classList.contains("fp-vertical") && !!el.querySelector(".fp-art"),
        opacity: el.style.getPropertyValue("--fp-opacity"),
        edge: el.style.getPropertyValue("--fp-edge"),
        vertical: el.classList.contains("fp-vertical"),
        accent: el.style.getPropertyValue("--fp-accent"),
        theme: resolveTheme(settings()),
      };
    },
  };
})();
