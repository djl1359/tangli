const { contextBridge, ipcRenderer } = require("electron");

// Only the visible pond controls need exclusive desktop mouse input.
// Report normalized rectangles so the main process can map each monitor's DPI.
let stopDeskRegions;
let dragRegions = [];
let reportControls = null;
const extraControls = new Set();
// The page reports where the people are so desktop mode routes them as
// draggable (down/move/up) regions even while system icons are visible.
// Transient popups (desktop-mode select/color pickers) register here too so
// their clicks are never mistaken for desktop-icon gestures.
contextBridge.exposeInMainWorld("pondDeskBridge", {
  setDragRegions: (json) => {
    try { dragRegions = JSON.parse(json); } catch (_) { dragRegions = []; }
    reportControls?.();
  },
  addControl: (el) => {
    if (!el || typeof el.getBoundingClientRect !== "function") return;
    extraControls.add(el);
    reportControls?.();
  },
  removeControl: (el) => {
    if (!extraControls.delete(el)) return;
    reportControls?.();
  },
});

ipcRenderer.on("wallpaper:track-controls", (_event, enabled) => {
  stopDeskRegions?.();
  stopDeskRegions = null;
  reportControls = null;
  extraControls.clear();
  if (!enabled) return;
  const controls = document.querySelectorAll("#journal, #demo-menu, #menu, .overlay, #notice-marquee");
  let last = "";
  function report() {
    if (!innerWidth || !innerHeight) return;
    const regions = [];
    const visible = [...controls, ...extraControls];
    for (const el of visible) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height) regions.push([r.left / innerWidth, r.top / innerHeight, r.right / innerWidth, r.bottom / innerHeight]);
      // Popups can grow after opening; keep their region in sync.
      if (extraControls.has(el)) {
        resize.observe(el);
        mutations.observe(el, { attributes: true });
      }
    }
    // People must route as full down/move/up so they can be dragged to a leaf.
    for (const r of dragRegions) regions.push(r);
    const key = JSON.stringify(regions);
    if (key === last) return;
    last = key;
    ipcRenderer.send("wallpaper:control-regions", regions);
  }
  reportControls = report;
  const resize = new ResizeObserver(report), mutations = new MutationObserver(report);
  for (const el of controls) {
    resize.observe(el);
    mutations.observe(el, { attributes: true });
  }
  window.addEventListener("resize", report);
  stopDeskRegions = () => {
    resize.disconnect(); mutations.disconnect();
    window.removeEventListener("resize", report);
    reportControls = null;
  };
  report();
});

contextBridge.exposeInMainWorld("wallpaper", {
  toggle: () => ipcRenderer.invoke("wallpaper:toggle"),
  state: () => ipcRenderer.invoke("wallpaper:state"),
  dockGlass: () => ipcRenderer.invoke("wallpaper:dock-glass"),
  onDockGlass: (cb) => ipcRenderer.on("wallpaper:dock-glass", (_event, value) => cb(value)),
  onNotice: (cb) => ipcRenderer.on("wallpaper:notice", (_event, message) => cb(message)),
  onNoticeMarquee: (cb) => ipcRenderer.on("wallpaper:notice-marquee", (_event, payload) => cb(payload)),
  onNoticeMarqueeHide: (cb) => ipcRenderer.on("wallpaper:notice-marquee-hide", (_event, payload) => cb(payload)),
  ignoreNotice: (source) => ipcRenderer.invoke("notice:unread:ignore", source),
  onNoticeSettings: (cb) => ipcRenderer.on("wallpaper:notice-settings", (_event, value) => cb(value)),
  onOpenNoticeSettings: (cb) => ipcRenderer.on("wallpaper:open-notice-settings", () => cb()),
  onChange: (cb) => {
    ipcRenderer.on("wallpaper-state", (_event, on) => cb(!!on));
  },
});

contextBridge.exposeInMainWorld("fishGifts", {
  pick: () => ipcRenderer.invoke("fish-gift:pick"),
  paste: () => ipcRenderer.invoke("fish-gift:paste"),
  preview: (data) => ipcRenderer.invoke("fish-gift:preview", data),
});

contextBridge.exposeInMainWorld("systemMusic", {
  state: () => ipcRenderer.invoke("music:state"),
  onChange: (cb) => ipcRenderer.on("system-music-state", (_event, value) => cb(value)),
  setRhythmEnabled: (enabled) => ipcRenderer.invoke("music:rhythm-enabled", !!enabled),
  onBeat: (cb) => ipcRenderer.on("system-music-beat", (_event, value) => cb(value)),
});

contextBridge.exposeInMainWorld("noticeSettings", {
  get: () => ipcRenderer.invoke("notice:settings:get"),
  set: (value) => ipcRenderer.invoke("notice:settings:set", value),
  preview: () => ipcRenderer.invoke("notice:settings:preview"),
});

contextBridge.exposeInMainWorld("wechatSettings", {
  get: () => ipcRenderer.invoke("wechat:settings:get"),
  set: (value) => ipcRenderer.invoke("wechat:settings:set", value),
  preview: () => ipcRenderer.invoke("wechat:settings:preview"),
  onChange: (cb) => ipcRenderer.on("wallpaper:wechat-settings", (_event, value) => cb(value)),
});

contextBridge.exposeInMainWorld("appUpdates", {
  check: () => ipcRenderer.invoke("update:check"),
  openCenter: () => ipcRenderer.invoke("update-center:open"),
});

contextBridge.exposeInMainWorld("appVersions", {
  get: () => ipcRenderer.invoke("app:versions"),
});

contextBridge.exposeInMainWorld("diagnostics", {
  open: () => ipcRenderer.invoke("diagnostics:open"),
});

contextBridge.exposeInMainWorld("appSettings", {
  export: () => ipcRenderer.invoke("settings:export"),
  import: () => ipcRenderer.invoke("settings:import"),
});

contextBridge.exposeInMainWorld("scenePreview", {
  state: () => ipcRenderer.invoke("scene:preview-state"),
  set: (key, value) => ipcRenderer.send("scene:preview", key, value),
  onChange: (cb) => ipcRenderer.on("scene:preview", (_event, value) => cb(value)),
  hour: (value) => ipcRenderer.send("scene:hour", value),
});

contextBridge.exposeInMainWorld("desktopTools", {
  open: (action) => ipcRenderer.send("desktop-tools:open", action),
  arrangeIcons: () => ipcRenderer.invoke("desktop:arrange-icons"),
  restoreIconPositions: () => ipcRenderer.invoke("desktop:restore-icons"),
  editTask: () => ipcRenderer.invoke("journal:edit"),
  // Desktop mode cannot deliver real keystrokes to the wallpaper window, so
  // text fields are edited in a small focused window instead.
  prompt: (options) => ipcRenderer.invoke("desktop-tools:prompt", options),
});
