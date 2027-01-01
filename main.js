const { app, BrowserWindow, Menu, session, protocol, ipcMain, Tray, globalShortcut, nativeImage, screen, dialog, net, shell } = require("electron");
const { execFile, spawn, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { promisify } = require("node:util");
const { createMusicMonitor } = require("./media-monitor");
const { createBeatTracker } = require("./music-beat");
const { checkForUpdate, downloadUpdate, compareVersions } = require("./updater");
const { waitForUpdaterHandoff } = require("./update-handoff");
const { createUpdaterLaunch } = require("./update-launch");
const { matchDisplays, targetAt, normalizedPoint } = require("./desktop-layout");
const { createDock } = require("./dock/controller");
const { duetMoves } = require("./web/boss-dance.js");
const { buildReleaseNotesDialog, urlForResponse } = require("./release-notes");
const RELEASE_NOTES_CONFIG = require("./release-notes.json");
const { buildUpdateCenterModel, parseTag, normalizeVersion, releaseTagURL } = require("./update-center");
const { readBaseline: readUpstreamBaseline, resolveBaseline: resolveUpstreamBaseline, parseBaseline } = require("./upstream-baseline");
const { syncArgs, parseSyncResult, verifyCustomFeatures, buildUpgradeResult } = require("./baseline-upgrade");
const { latestReleaseApiURL } = require("./silent-installer");
const { fetchVerifiedInstaller } = require("./incremental-download");
const { checkDiskSpace, estimateUpdateBytes, diskSpaceErrorMessage } = require("./disk-space");
const { loadManifest: loadImageManifest, installWebImageInterceptor } = require("./web-image-resolver");
const { exportSettings, importSettings } = require("./settings-portability");
const { parseNoticeLine, noticeMessage, createNoticeGovernor } = require("./notice-monitor");
const { buildMarqueeModel } = require("./notice-marquee");
const { normalizeSettings: normalizeNoticeSettings, isSourceEnabled, marqueeConfig, publicSettings: publicNoticeSettings,
  calibrationKey, layoutFor } = require("./notice-settings");
const { parseWatchLine, diffSummaries, wechatMessage, createFlashGovernor } = require("./wechat-notify");
const { resolveNotificationSource, createWechatDegradeGovernor } = require("./wechat-degrade");
const { parseTrayLine, createTrayDetector } = require("./wechat-tray");
const { createUnreadReminder, unreadText } = require("./unread-reminder");
const { aggregateUnread, totalUnreadCount, badgeForCount } = require("./unread-aggregation");
const { buildDiagnosticsModel, formatDiagnostics } = require("./diagnostics");
const { createShortcutRegistrar } = require("./shortcuts");
const { normalizeSettings: normalizeWechatSettings, publicSettings: publicWechatSettings } = require("./wechat-settings");
const { previews: timePreviews } = require("./web/pond-light");

app.setName("塘里");
const testUserData = process.env.TANGLI_TEST_MODE === "1" && process.env.TANGLI_TEST_USER_DATA;
const localPreview = require("./package.json").localGiftPreview === true;
app.setPath("userData", testUserData && path.isAbsolute(testUserData) ? path.resolve(testUserData) :
  path.join(app.getPath("appData"), localPreview ? "tangli-gift-preview" : "bitan-pond"));
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");

let win = null;
let tray = null;
let wallpaperOn = false;
let savedBounds = null;
let savedMaximized = false;
let savedMinimumSize = null;
let toggleBusy = false;
let detachDone = false;
let musicWatcher = null;
let musicRetry = null;
let noticeWatcher = null;
let noticeRetry = null;
let noticeEnabled = true;
let wechatWatcher = null;
let wechatRetry = null;
let wechatTrayWatcher = null;
let wechatTrayRetry = null;
let wechatSummarySnapshot = [];
let wechatUiaBusy = false;
const wechatFlashGovernor = createFlashGovernor();
const wechatTrayDetector = createTrayDetector();
const wechatDegrade = createWechatDegradeGovernor({
  onNotice: (text) => {
    try { if (tray) balloon(text); } catch (_) { /* 托盘尚未就绪时仅广播状态 */ }
    broadcast("wallpaper:wechat-layer", wechatDegrade.state());
  },
});
const wechatSettingsPath = path.join(app.getPath("userData"), "wechat-settings.json");
let wechatSettings = loadWechatSettings();
const noticeSettingsPath = path.join(app.getPath("userData"), "notice-settings.json");
let noticeSettings = loadNoticeSettings();
const noticeGovernor = createNoticeGovernor();
// 已读去抖：托盘图标闪动时不误判为「已读」；可用环境变量缩短以便烟测。
const unreadClearDelay = Number(process.env.TANGLI_UNREAD_CLEAR_DELAY_MS);
const unreadReminder = createUnreadReminder({
  clearDelayMs: Number.isFinite(unreadClearDelay) && unreadClearDelay >= 0 ? unreadClearDelay : 2500,
});
let unreadExpireTimer = null;
let unreadRestoreTimer = null;
// 通知中心未读计数快照：只有 count 增加才算「新消息」，减少/归零是已读。
const noticeUnreadCounts = new Map();
// 按来源聚合的未读数量，用于走马灯聚合文案与托盘角标。
const sourceUnreadCounts = new Map();
let wechatTrayBaseline = null;   // 静默态图标哈希
let wechatTrayBaselineName = "";
let wechatTrayLastHash = null;   // 上一次图标态：变化且非静默即有新消息
let wechatTrayLastName = "";
let musicState = { available: false, playing: false };
const musicMonitor = createMusicMonitor();
let rhythmEnabled = false;
let rhythmProc = null;
let rhythmRetry = null;
let rhythmBuild = null;
let updatePhase = "idle";
let updatePercent = 0;
let updateRelease = null;
let updateDownload = null;
let updateInstaller = null;
let lastNotifiedUpdate = null;
let installedUpdateNotes;
let updateCenterWindow = null;
let diagnosticsWindow = null;
let appShortcuts = null;
let updateCenterBusy = false;
let updateCenterModel = null;
let updateStartupTimer = null;
let updateInterval = null;
let trayMonitor = null;
let applicationQuitting = false;
let dockTools = null;
let pondHour = null;
const wallpaperWindows = new Map();
let dockGlassLayout = null;
let dockGlassRecipient = null;
let wallpaperStarting = false;
let dockDesktopShown = false;
let displayRefreshTimer = null;
let displayRefreshBusy = false;
let deskHover = null;
const loginArgument = "--tangli-login";
const previewChoices = {
  weather: ["auto", "clear", "wind", "rain", "snow", "drizzle"],
  season: ["auto", "spring", "summer", "autumn", "winter"],
  time: timePreviews.map(([id]) => id),
  moon: ["auto", "crescent", "first", "full", "last", "waning"],
  music: ["auto", "show", "ring", "lotus", "heart", "double", "spiral"],
  interaction: ["auto", "show", ...duetMoves],
};
const previewPath = path.join(app.getPath("userData"), "scene-preview.json");
const previewState = readPreviewState();

function broadcast(channel, value) {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send(channel, value);
  }
}

async function rhythmExe() {
  const dir = app.getPath("userData");
  const files = fs.promises;
  const source = await files.readFile(path.join(__dirname, "music-beat.cs"));
  const stamp = crypto.createHash("sha256").update(source).digest("hex").slice(0, 12);
  const exe = path.join(dir, "music-beat-" + stamp + ".exe");
  if (await files.access(exe).then(() => true, () => false)) return exe;
  await files.mkdir(dir, { recursive: true });
  const scratch = await files.mkdtemp(path.join(dir, "music-beat-build-"));
  const sourceCopy = path.join(scratch, "music-beat.cs");
  const compiled = path.join(scratch, "music-beat.exe");
  const csc = path.join(process.env.SystemRoot || "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  try {
    await files.writeFile(sourceCopy, source);
    await promisify(execFile)(csc, ["/nologo", "/optimize+", "/target:exe", "/out:" + compiled, sourceCopy],
      { windowsHide: true, timeout: 30000 });
    try { await files.rename(compiled, exe); }
    catch (error) { await files.access(exe).catch(() => { throw error; }); }
  } finally {
    await Promise.all([sourceCopy, compiled].map((file) => files.rm(file, { force: true }).catch(() => {})));
    await files.rmdir(scratch).catch(() => {});
  }
  return exe;
}

function stopRhythmCapture() {
  if (rhythmRetry) { clearTimeout(rhythmRetry); rhythmRetry = null; }
  const proc = rhythmProc; rhythmProc = null;
  if (proc) { try { proc.kill(); } catch (_) { /* Already stopped. */ } }
  musicMonitor.resetAudio();
}

function retryRhythmCapture(delay) {
  if (!applicationQuitting && rhythmEnabled) {
    rhythmRetry = setTimeout(() => { rhythmRetry = null; startRhythmCapture(); }, delay);
  }
}

async function startRhythmCapture() {
  if (applicationQuitting || rhythmProc || rhythmRetry || rhythmBuild || !rhythmEnabled || process.platform !== "win32") return;
  const build = rhythmBuild = rhythmExe();
  try {
    const exe = await build;
    if (!applicationQuitting && rhythmEnabled) captureRhythm(exe);
  } catch (_) { retryRhythmCapture(15000); }
  finally { rhythmBuild = null; }
}

function captureRhythm(exe) {
  const tracker = createBeatTracker();
  const proc = spawn(exe, [String(process.pid)], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  rhythmProc = proc;
  let buffer = "";
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    if (rhythmProc !== proc) return;
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim(); buffer = buffer.slice(newline + 1);
      const parts = line.split(/\s+/);
      if (parts.length !== 3) continue;
      const [time, full, low] = parts.map(Number);
      if (![time, full, low].every(Number.isFinite)) continue;
      const event = tracker.update(full, low, time);
      musicMonitor.updateAudio(event, time);
      publishMusicState();
      if (event && musicState.playing) broadcast("system-music-beat", event);
    }
  });
  proc.on("error", () => {});
  proc.on("close", (code) => {
    if (rhythmProc !== proc) return;
    rhythmProc = null;
    musicMonitor.resetAudio();
    publishMusicState();
    retryRhythmCapture(code === 2 ? 250 : 5000);
  });
}

function publishMusicState() {
  const next = musicMonitor.state();
  if (musicState.available === next.available && musicState.playing === next.playing) return;
  musicState = next;
  broadcast("system-music-state", musicState);
}

function updateMusicMedia(raw) {
  musicMonitor.updateMedia(raw, Date.now());
  publishMusicState();
}

function startMusicWatcher() {
  if (applicationQuitting || !rhythmEnabled || musicWatcher || musicRetry || process.platform !== "win32") return;
  let script;
  try { script = fs.readFileSync(path.join(__dirname, "media-watch.ps1"), "utf8"); }
  catch (_) { updateMusicMedia(null); return; }
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const proc = spawn(psExe(), ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
    { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  musicWatcher = proc;
  let buffer = "";
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    if (musicWatcher !== proc) return;
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim(); buffer = buffer.slice(index + 1);
      if (line === "0" || line === "1") updateMusicMedia(line === "1");
      else if (line === "unavailable") updateMusicMedia(null);
    }
  });
  proc.on("error", () => {});
  proc.on("close", () => {
    if (musicWatcher !== proc) return;
    musicWatcher = null;
    updateMusicMedia(null);
    if (!applicationQuitting && rhythmEnabled) {
      musicRetry = setTimeout(() => { musicRetry = null; startMusicWatcher(); }, 15000);
    }
  });
}

function stopMusicWatcher() {
  stopRhythmCapture();
  if (musicRetry) { clearTimeout(musicRetry); musicRetry = null; }
  const proc = musicWatcher;
  musicWatcher = null;
  if (proc) { try { proc.kill(); } catch (_) { /* Already stopped. */ } }
  updateMusicMedia(null);
}

// ---------- 通知走马灯提醒 ----------
// 双击隐藏桌面图标后的操作反馈，复用与消息提醒完全相同的走马灯规则。
const DESKTOP_ICONS_HIDDEN_NOTICE = "双击鼠标隐藏了桌面图标，双击鼠标可以恢复！";
let lastIconsHiddenNotice = 0;

function onDesktopIconsToggled(state) {
  if (state !== "hidden") return;
  const now = Date.now();
  if (now - lastIconsHiddenNotice < 4000) return; // 与消息提醒的普通限流一致，防连击重播
  lastIconsHiddenNotice = now;
  publishNoticeMarquee(DESKTOP_ICONS_HIDDEN_NOTICE, "desktop");
}

function publishNoticeMarquee(text, source = "desktop", force = false, options) {
  const label = String(text || "").trim().slice(0, 200);
  if (!label) return null;
  if (!force && !isSourceEnabled(noticeSettings, source)) return null;
  let size = { width: 1920, height: 1080 };
  try { size = screen.getPrimaryDisplay().size || size; } catch (_) { /* Headless */ }
  const model = buildMarqueeModel({ text: label, screenWidth: size.width, screenHeight: size.height,
    config: marqueeConfig(noticeSettings, size.width, size.height) });
  const payload = { text: label, model };
  // 未读持续提醒：渲染端无限循环，直到忽略 / 已读 / 超时。
  if (options && options.persistent) {
    payload.persistent = true;
    payload.source = options.source || source;
    payload.key = options.key;
  }
  broadcast("wallpaper:notice-marquee", payload);
  // 一次性提醒（预览、桌面反馈）会覆盖未读持续提醒，播完后自动恢复。
  if (!(options && options.persistent) && unreadReminder.active().length) {
    scheduleUnreadRestore(model.totalMs + 150);
  }
  return model;
}

function scheduleUnreadRestore(delay) {
  if (unreadRestoreTimer) clearTimeout(unreadRestoreTimer);
  unreadRestoreTimer = setTimeout(() => {
    unreadRestoreTimer = null;
    const active = unreadReminder.active().filter((s) => isSourceEnabled(noticeSettings, s));
    if (active.length) publishUnreadReminder(active[0]);
  }, delay);
}

// 有未读就一直提醒；忽略、已读信号或超时才结束。多来源同时未读时聚合成
// 「微信 2 · QQ 1」并在托盘图标叠加总数角标；结束一条后自动切到下一条。
function refreshTrayBadge() {
  if (!tray || tray.isDestroyed()) return;
  const active = unreadReminder.active().filter((s) => isSourceEnabled(noticeSettings, s));
  const count = totalUnreadCount(active, sourceUnreadCounts);
  try {
    const base = makeIcon();
    tray.setImage(badgeForCount(base, count) || base);
  } catch (_) { /* 图标不可用时保持现状 */ }
}

function publishUnreadReminder(source, text) {
  const src = String(source || "system");
  const active = unreadReminder.active().filter((s) => isSourceEnabled(noticeSettings, s));
  const label = text || (active.length > 1 ? aggregateUnread(active, sourceUnreadCounts).text : unreadText(src));
  if (!isSourceEnabled(noticeSettings, src)) return false;
  if (unreadRestoreTimer) { clearTimeout(unreadRestoreTimer); unreadRestoreTimer = null; }
  const generation = unreadReminder.state()[src]?.generation ?? 0;
  refreshTrayBadge();
  return !!publishNoticeMarquee(label, src, false, { persistent: true, source: src, key: generation });
}

function onUnreadSignal(source, unread, fresh) {
  const key = String(source || "system").toLowerCase();
  if (!unread) sourceUnreadCounts.delete(key);
  else if (fresh || !sourceUnreadCounts.has(key)) {
    sourceUnreadCounts.set(key, (sourceUnreadCounts.get(key) || 0) + 1);
  }
  const result = unreadReminder.observe(source, !!unread, Date.now(), { fresh: !!fresh });
  if (result.started) { publishUnreadReminder(result.source); return; }
  refreshTrayBadge();
  if (result.stopped) endUnreadReminder(result.source);
}

function endUnreadReminder(source, text) {
  const rest = unreadReminder.active();
  refreshTrayBadge();
  if (rest.length) { publishUnreadReminder(rest[0], text); return; }
  broadcast("wallpaper:notice-marquee-hide", { source: String(source || ""), reason: text || "read" });
}

function ignoreUnreadReminder(source) {
  const result = unreadReminder.ignore(source, Date.now());
  if (result.stopped) endUnreadReminder(result.source);
  return result.stopped;
}

// 设置变更后重算：被关闭的来源立即停止，其余继续提醒。
function reconcileUnreadReminders() {
  const allowed = unreadReminder.active().filter((s) => noticeEnabled && isSourceEnabled(noticeSettings, s));
  for (const s of unreadReminder.active()) {
    if (!allowed.includes(s)) unreadReminder.ignore(s, Date.now());
  }
  if (allowed.length) publishUnreadReminder(allowed[0]);
  else { refreshTrayBadge(); broadcast("wallpaper:notice-marquee-hide", { source: "", reason: "settings" }); }
}

function startUnreadExpiry() {
  if (unreadExpireTimer) return;
  unreadExpireTimer = setInterval(() => {
    for (const source of unreadReminder.expire(Date.now(), { timeoutMs: noticeSettings.countdownMs })) {
      endUnreadReminder(source, "timeout");
    }
  }, 1000);
}

function startNoticeWatcher() {
  if (applicationQuitting || !noticeEnabled || noticeWatcher || noticeRetry || process.platform !== "win32") return;
  let script;
  try { script = fs.readFileSync(path.join(__dirname, "notice-watch.ps1"), "utf8"); }
  catch (_) { return; }
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  const proc = spawn(psExe(), ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
    { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  noticeWatcher = proc;
  let buffer = "";
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    if (noticeWatcher !== proc) return;
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim(); buffer = buffer.slice(index + 1);
      // 降级通道无法直接读取应用 ID，结合微信托盘状态识别来源；仍不读取消息正文。
      const wechatTrayActive = wechatTrayBaseline !== null &&
        (wechatTrayLastHash !== wechatTrayBaseline || wechatTrayLastName !== wechatTrayBaselineName);
      const notice = parseNoticeLine(line, { wechatTrayActive });
      if (!notice) continue;
      // 未读快照是状态而非事件，不经限流，直接驱动持续提醒。
      if (notice.channel === "unread") {
        // 未读快照只在数量变化时上报：增加=新消息（忽略后也要重新提醒），
        // 减少/归零=已读，不重启提醒。
        const key = notice.app || notice.source;
        const prev = noticeUnreadCounts.get(key) || 0;
        noticeUnreadCounts.set(key, notice.count);
        onUnreadSignal(notice.source, notice.count > 0, notice.count > prev);
        continue;
      }
      if (!noticeGovernor.accept(notice, Date.now())) continue;
      // 具体通知 / 降级变更 → 标记该来源有未读，由状态机统一播报，
      // 避免一次性走马灯与持续提醒互相打断。
      if (notice.channel === "winrt" || notice.channel === "db") {
        // 具体新通知 / 数据库变更都是「有新消息」，即使本轮已忽略也重新提醒。
        onUnreadSignal(notice.source, true, true);
        continue;
      }
      publishNoticeMarquee(noticeMessage(notice), notice.source);
    }
  });
  proc.on("error", () => {});
  proc.on("close", () => {
    if (noticeWatcher !== proc) return;
    noticeWatcher = null;
    if (!applicationQuitting && noticeEnabled) {
      noticeRetry = setTimeout(() => { noticeRetry = null; startNoticeWatcher(); }, 20000);
    }
  });
}

function stopNoticeWatcher() {
  if (noticeRetry) { clearTimeout(noticeRetry); noticeRetry = null; }
  noticeUnreadCounts.clear();
  sourceUnreadCounts.clear();
  const proc = noticeWatcher;
  noticeWatcher = null;
  if (proc) { try { proc.kill(); } catch (_) { /* Already stopped. */ } }
}

function psExe() {
  return path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

// ---- WeChat reminders: layer A (taskbar flash) + layer B (UIA summary, optional) ----
function wechatEnabled() {
  // 通知走马灯总开关关闭时，微信各层监听器也不应启动。
  return !!noticeEnabled && !!wechatSettings.enabled && isSourceEnabled(noticeSettings, "wechat");
}

function syncWechatWatcher() {
  if (applicationQuitting || !wechatEnabled() || process.platform !== "win32") {
    stopWechatWatcher();
    stopWechatTrayWatcher();
    return;
  }
  broadcast("wallpaper:wechat-layer", wechatDegrade.state());
  startWechatWatcher();
  startWechatTrayWatcher();
}

function startWechatWatcher() {
  if (applicationQuitting || !wechatEnabled() || wechatWatcher || wechatRetry || process.platform !== "win32") return;
  const script = path.join(__dirname, "wechat-watch.ps1");
  if (!fs.existsSync(script)) return;
  const proc = spawn(psExe(), ["-NoProfile", "-NonInteractive", "-File", script],
    { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  wechatWatcher = proc;
  let buffer = "";
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    if (wechatWatcher !== proc) return;
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim(); buffer = buffer.slice(index + 1);
      if (line.startsWith("gate|")) {
        const parts = line.split("|");
        wechatDegrade.gate(parts[1] || "", parts[2] || "");
        continue;
      }
      const event = parseWatchLine(line);
      if (!event || event.channel !== "flash") continue;
      if (!wechatFlashGovernor.accept(event, Date.now())) continue;
      onWechatFlash(event);
    }
  });
  proc.on("error", () => {});
  proc.on("close", () => {
    if (wechatWatcher !== proc) return;
    wechatWatcher = null;
    if (!applicationQuitting && wechatEnabled()) {
      wechatRetry = setTimeout(() => { wechatRetry = null; startWechatWatcher(); }, 20000);
    }
  });
}

function stopWechatWatcher() {
  if (wechatRetry) { clearTimeout(wechatRetry); wechatRetry = null; }
  const proc = wechatWatcher;
  wechatWatcher = null;
  if (proc) { try { proc.kill(); } catch (_) { /* Already stopped. */ } }
}

// Layer A2: system tray icon state (unread badge / "has message" glyph).
// Runs alongside the taskbar-flash watcher; either channel can fire the marquee.
function startWechatTrayWatcher() {
  if (applicationQuitting || !wechatEnabled() || wechatTrayWatcher || wechatTrayRetry || process.platform !== "win32") return;
  const script = path.join(__dirname, "wechat-tray-watch.ps1");
  if (!fs.existsSync(script)) return;
  const proc = spawn(psExe(), ["-NoProfile", "-NonInteractive", "-File", script],
    { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  wechatTrayWatcher = proc;
  let buffer = "";
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    if (wechatTrayWatcher !== proc) return;
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim(); buffer = buffer.slice(index + 1);
      const event = parseTrayLine(line);
      if (!event || event.channel !== "tray") continue;
      // 首个稳定态为静默基线；之后图标偏离基线即微信有未读，恢复即已读。
      if (wechatTrayBaseline === null) {
        wechatTrayBaseline = event.hash;
        wechatTrayBaselineName = event.name;
      }
      const unread = event.hash !== wechatTrayBaseline || event.name !== wechatTrayBaselineName;
      const changed = event.hash !== wechatTrayLastHash || event.name !== wechatTrayLastName;
      wechatTrayLastHash = event.hash;
      wechatTrayLastName = event.name;
      // 图标态变化且非静默 = 有新消息；相同状态重复上报不重启提醒。
      onUnreadSignal("wechat", unread, unread && changed);
      if (!wechatTrayDetector.sample(event, Date.now())) continue;
      onWechatFlash(event);
    }
  });
  proc.on("error", () => {});
  proc.on("close", () => {
    if (wechatTrayWatcher !== proc) return;
    wechatTrayWatcher = null;
    wechatTrayDetector.reset();
    wechatTrayBaseline = null;
    wechatTrayBaselineName = "";
    wechatTrayLastHash = null;
    wechatTrayLastName = "";
    if (!applicationQuitting && wechatEnabled()) {
      wechatTrayRetry = setTimeout(() => { wechatTrayRetry = null; startWechatTrayWatcher(); }, 20000);
    }
  });
}

function stopWechatTrayWatcher() {
  if (wechatTrayRetry) { clearTimeout(wechatTrayRetry); wechatTrayRetry = null; }
  const proc = wechatTrayWatcher;
  wechatTrayWatcher = null;
  wechatTrayDetector.reset();
  wechatTrayBaseline = null;
  wechatTrayBaselineName = "";
  wechatTrayLastHash = null;
  wechatTrayLastName = "";
  if (proc) { try { proc.kill(); } catch (_) { /* Already stopped. */ } }
}

// Layer B: on each confirmed flash, run the one-shot UIA reader and diff the snapshot.
function onWechatFlash(event) {
  if (!wechatEnabled()) return;
  // 任务栏闪烁同样代表「微信有新未读」，按新消息登记（忽略后也会重新提醒）；
  // 再由状态机统一驱动持续提醒，这里只用 UIA 摘要补充文案。
  onUnreadSignal("wechat", true, true);
  if (!unreadReminder.isActive("wechat")) return;
  if (!wechatSettings.detail || wechatUiaBusy) {
    publishUnreadReminder("wechat");
    return;
  }
  readWechatSummary();
}

function readWechatSummary() {
  if (wechatUiaBusy) return;
  const script = path.join(__dirname, "wechat-uia.ps1");
  if (!fs.existsSync(script)) { if (unreadReminder.isActive("wechat")) publishUnreadReminder("wechat"); return; }
  wechatUiaBusy = true;
  const proc = spawn(psExe(), ["-NoProfile", "-NonInteractive", "-File", script, "-MaxRows", "20"],
    { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  let buffer = "";
  const rows = [];
  let settled = false;
  const finish = (fallback) => {
    if (settled) return;
    settled = true;
    wechatUiaBusy = false;
    const ok = !fallback && rows.length > 0;
    wechatDegrade.uiaResult(ok, "详细摘要读取失败");
    const changed = diffSummaries(wechatSummarySnapshot, rows);
    if (changed.length) {
      wechatSummarySnapshot = rows;
      if (unreadReminder.isActive("wechat")) publishUnreadReminder("wechat", wechatMessage(changed, { detail: true }));
    } else if (fallback && unreadReminder.isActive("wechat")) {
      publishUnreadReminder("wechat");
    }
  };
  proc.stdout.setEncoding("utf8");
  proc.stdout.on("data", (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim(); buffer = buffer.slice(index + 1);
      const row = parseWatchLine(line);
      if (row && row.channel === "summary") rows.push(row);
    }
  });
  proc.on("error", () => finish(true));
  proc.on("close", () => finish(rows.length === 0));
  setTimeout(() => { if (!settled) { try { proc.kill(); } catch (_) {} finish(rows.length > 0); } }, 8000);
}

function scriptFile() {
  const source = fs.readFileSync(path.join(__dirname, "wallpaper.ps1"));
  const stamp = crypto.createHash("sha256").update(source).digest("hex").slice(0, 16);
  const dest = path.join(os.tmpdir(), "bitan-wallpaper-" + stamp + ".ps1");
  if (!fs.existsSync(dest)) {
    try { fs.writeFileSync(dest, source, { flag: "wx" }); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
  }
  return dest;
}

function hwndOf(target) {
  const buf = target.getNativeWindowHandle();
  if (buf.length >= 8) return buf.readBigInt64LE(0).toString();
  return String(buf.readInt32LE(0));
}

function runPs(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(psExe(), [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy", "Bypass",
      "-File", scriptFile(),
      ...args,
    ], { windowsHide: true });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => { out += d.toString("utf8"); });
    child.stderr.on("data", (d) => { err += d.toString("utf8"); });
    child.on("error", reject);
    child.on("close", (code) => {
      const line = out.trim().split(/\r?\n/).filter(Boolean).pop() || "";
      if (code !== 0 || line.startsWith("ERR")) reject(new Error((line || err || ("exit " + code)).trim()));
      else resolve(line);
    });
  });
}

function prefPath() {
  return path.join(app.getPath("userData"), "wallpaper.json");
}

function readPref() {
  try {
    return JSON.parse(fs.readFileSync(prefPath(), "utf8")).on === true;
  } catch (err) {
    return false;
  }
}

function writePref(on) {
  try {
    fs.mkdirSync(path.dirname(prefPath()), { recursive: true });
    fs.writeFileSync(prefPath(), JSON.stringify({ on: !!on }));
  } catch (err) { /* ignore */ }
}

function readPreviewState() {
  let saved;
  try { saved = JSON.parse(fs.readFileSync(previewPath, "utf8")); }
  catch { /* Existing profiles may have no saved overrides. */ }
  return Object.fromEntries(Object.entries(previewChoices).map(([key, values]) =>
    [key, values.includes(saved?.[key]) ? saved[key] : "auto"]));
}

function loadNoticeSettings() {
  let saved;
  try { saved = JSON.parse(fs.readFileSync(noticeSettingsPath, "utf8")); }
  catch { /* Existing profiles may have no saved notice settings. */ }
  return normalizeNoticeSettings(saved);
}

function loadWechatSettings() {
  let saved;
  try { saved = JSON.parse(fs.readFileSync(wechatSettingsPath, "utf8")); }
  catch { /* Existing profiles may have no saved WeChat settings. */ }
  return normalizeWechatSettings(saved);
}

function saveWechatSettings(value) {
  wechatSettings = normalizeWechatSettings(value);
  try {
    fs.mkdirSync(path.dirname(wechatSettingsPath), { recursive: true });
    fs.writeFileSync(wechatSettingsPath, JSON.stringify(publicWechatSettings(wechatSettings)));
  } catch (err) { /* Settings still apply for this session. */ }
  syncWechatWatcher();
  broadcast("wallpaper:wechat-settings", publicWechatSettings(wechatSettings));
  return publicWechatSettings(wechatSettings);
}

function noticeSettingsView() {
  let size = { width: 1920, height: 1080 };
  try { size = screen.getPrimaryDisplay().size || size; } catch (_) { /* Headless */ }
  const resolution = calibrationKey(size.width, size.height);
  return {
    ...publicNoticeSettings(noticeSettings),
    resolution,
    effectiveLayout: layoutFor(noticeSettings, size.width, size.height),
  };
}

function saveNoticeSettings(value) {
  const raw = value && typeof value === "object" ? value : {};
  let size = { width: 1920, height: 1080 };
  try { size = screen.getPrimaryDisplay().size || size; } catch (_) { /* Headless */ }
  const key = calibrationKey(size.width, size.height);
  const normalized = normalizeNoticeSettings({ ...raw,
    layout: raw.layout || layoutFor(noticeSettings, size.width, size.height) });
  const calibrations = key ? { ...normalized.calibrations, [key]: normalized.layout } : normalized.calibrations;
  noticeSettings = normalizeNoticeSettings({ ...normalized, calibrations });
  noticeEnabled = noticeSettings.enabled;
  try {
    fs.mkdirSync(path.dirname(noticeSettingsPath), { recursive: true });
    fs.writeFileSync(noticeSettingsPath, JSON.stringify(publicNoticeSettings(noticeSettings)));
  } catch (err) { /* Settings still apply for this session. */ }
  if (noticeEnabled) startNoticeWatcher(); else stopNoticeWatcher();
  syncWechatWatcher();
  reconcileUnreadReminders();
  refreshTrayMenu();
  const view = noticeSettingsView();
  broadcast("wallpaper:notice-settings", view);
  return view;
}

function openNoticeSettings() {
  if (!win || win.isDestroyed()) return;
  if (wallpaperOn) toggleWallpaper();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.webContents.send("wallpaper:open-notice-settings");
}

let cachedAppIcon = null;
function appIcon() {
  if (!cachedAppIcon) {
    // Read through Electron's asar-aware filesystem, including in portable builds.
    cachedAppIcon = nativeImage.createFromBuffer(fs.readFileSync(path.join(__dirname, "assets", "tangli-icon.png")));
    if (cachedAppIcon.isEmpty()) throw new Error("塘里应用图标加载失败");
  }
  return cachedAppIcon;
}

function makeIcon() {
  return appIcon().resize({ width: 32, height: 32, quality: "best" });
}

function refreshTrayMenu() {
  if (!tray) return;
  const on = wallpaperOn;
  const dockState = dockTools?.state();
  const login = loginMenuItem();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: on ? "恢复窗口" : "铺到桌面", accelerator: "Ctrl+Alt+P", click: () => toggleWallpaper() },
    ...(on ? [
      { label: "排列桌面图标", click: () => { if (!arrangeDesktopIcons()) balloon("桌面图标排列暂不可用"); } },
      { label: "恢复桌面图标位置", click: () => { if (!restoreDesktopIconPositions()) balloon("桌面图标排列暂不可用"); } },
    ] : []),
    ...(login ? [login] : []),
    ...(dockState ? [
      { type: "checkbox", label: "启用塘里 Dock", checked: dockState.settings.enabled, click: (item) => {
        try { dockTools.setEnabled(item.checked); }
        catch (error) { dockTools.report(error); balloon(error.message); refreshTrayMenu(); }
      } },
      { label: "Dock 设置", click: () => dockTools.showSettings() },
      { label: "全盘搜索", click: () => dockTools.showSearch() },
      ...(dockState.takeover ? [{ label: "恢复 Windows 任务栏", click: () => {
        try { dockTools.restoreTaskbar(); }
        catch (error) { dockTools.report(error); balloon(error.message); }
      } }] : []),
      { type: "separator" },
    ] : []),
    { type: "checkbox", label: "通知走马灯提醒", checked: noticeSettings.enabled, click: (item) => {
      saveNoticeSettings({ ...publicNoticeSettings(noticeSettings), enabled: item.checked });
    } },
    { label: "走马灯消息设置", click: () => openNoticeSettings() },
    { label: "检查更新（原版 / 定制版）", accelerator: "Ctrl+Alt+U", click: () => openUpdateCenter() },
    { label: "关于", click: () => showInstalledUpdateNotes().catch(logWallpaperError) },
    { type: "separator" },
    { label: "退出", click: () => app.quit() },
  ]));
}

function ensureTray() {
  if (tray && !tray.isDestroyed()) return;
  try {
    tray = new Tray(makeIcon());
    tray.setToolTip("塘里 · 单击打开窗口，右键查看菜单");
    const back = () => {
      if (wallpaperOn) toggleWallpaper();
      else if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
    };
    tray.on("click", back);
    refreshTrayMenu();
    refreshTrayBadge();
  } catch (error) { tray = null; logWallpaperError(error); }
}

function destroyTray() {
  if (!tray) return;
  tray.destroy();
  tray = null;
}

function setUpdatePhase(phase, percent = 0) {
  updatePhase = phase;
  updatePercent = percent;
  refreshTrayMenu();
}

function portableExecutable() {
  const file = process.env.PORTABLE_EXECUTABLE_FILE;
  if (!app.isPackaged || process.platform !== "win32" || !file || !path.isAbsolute(file) || path.extname(file).toLowerCase() !== ".exe") return null;
  try { return fs.statSync(file).isFile() ? path.resolve(file) : null; } catch (_) { return null; }
}

function loginMenuItem() {
  if (localPreview || !app.isPackaged || process.platform !== "win32") return null;
  const executable = process.env.PORTABLE_EXECUTABLE_FILE ? portableExecutable() : process.execPath;
  if (!executable) return null;
  // Electron 33 uses this path verbatim when building the Windows Run command.
  const options = { path: `"${executable}"`, args: [loginArgument] };
  const name = "TangliDesktopPond";
  const isEnabled = () => app.getLoginItemSettings(options).launchItems.some((item) =>
    item.name === name && item.scope === "user" && item.enabled);
  return {
    type: "checkbox", label: "开机自启并铺到桌面", checked: isEnabled(), click: (item) => {
      try {
        app.setLoginItemSettings({ ...options, name, openAtLogin: item.checked, enabled: item.checked });
        if (isEnabled() !== item.checked) throw new Error("Windows 未应用开机自启设置");
      } catch (error) {
        logWallpaperError(error);
        balloon("开机自启设置失败，请重试。");
      }
      refreshTrayMenu();
    },
  };
}

async function message(options) {
  return dialog.showMessageBox({ title: "塘里", ...options });
}

function markUpdateReady() {
  const argument = process.argv.find((value) => /^--tangli-update-ready=[a-f0-9]{32}$/.test(value));
  if (!argument) return;
  const token = argument.slice(argument.indexOf("=") + 1);
  try { fs.writeFileSync(path.join(os.tmpdir(), `tangli-update-ready-${token}.ok`), "ready", { flag: "wx" }); } catch (_) { /* The updater retains the backup if confirmation fails. */ }
}

function updateReadyToken() {
  const argument = process.argv.find((value) => /^--tangli-update-ready=[a-f0-9]{32}$/.test(value));
  return argument ? argument.slice(argument.indexOf("=") + 1) : null;
}

function programsDirectory() {
  if (process.env.TANGLI_TEST_MODE === "1" && process.env.TANGLI_TEST_PROGRAMS && path.isAbsolute(process.env.TANGLI_TEST_PROGRAMS)) {
    return path.resolve(process.env.TANGLI_TEST_PROGRAMS);
  }
  const result = spawnSync(psExe(), ["-NoProfile", "-NonInteractive", "-Command",
    '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; [Environment]::GetFolderPath("Programs")'],
  { windowsHide: true, encoding: "utf8", timeout: 8000 });
  const directory = String(result.stdout || "").trim();
  if (result.status !== 0 || !path.isAbsolute(directory)) throw new Error("无法定位开始菜单目录");
  return directory;
}

function ensureUpdatedPortableShortcut() {
  const executable = portableExecutable();
  if (!executable || !updateReadyToken()) return;
  if (fs.existsSync(path.join(path.dirname(executable), "tangli-install.marker"))) return;
  try {
    const directory = programsDirectory();
    const shortcut = path.join(directory, "塘里 - 便携版.lnk");
    // Never replace an existing shortcut. The previous portable filename is
    // updated in place, so a shortcut already pointing to it remains valid.
    if (fs.existsSync(shortcut)) return;
    fs.mkdirSync(directory, { recursive: true });
    if (!shell.writeShortcutLink(shortcut, "create", { target: executable, cwd: path.dirname(executable),
      description: "塘里桌面池塘（便携版）", icon: executable, iconIndex: 0 })) throw new Error("无法创建开始菜单快捷方式");
  } catch (error) { logWallpaperError(error); }
}

async function installDownloadedUpdate() {
  if (!updateDownload || updatePhase !== "ready") return;
  return installPortableDownload(updateDownload);
}

// 便携版已下载并校验完签名更新包：与托盘自动更新、更新中心点击入口共用同一替换流程。
async function installPortableDownload(downloaded) {
  if (!downloaded) return;
  setUpdatePhase("installing");
  const target = portableExecutable();
  if (!target) {
    setUpdatePhase("ready");
    await message({ type: "info", message: "当前运行方式不支持替换程序", detail: "请打开发行页面下载 Windows 便携版。", buttons: ["打开下载页面", "取消"], cancelId: 1 }).then((answer) => {
      if (answer.response === 0 && updateRelease) return shell.openExternal(updateRelease.releaseURL);
    });
    return;
  }
  try {
    // Test the actual destination directory before closing the application.
    const probe = path.join(path.dirname(target), `.tangli-write-${crypto.randomBytes(12).toString("hex")}`);
    const handle = await fs.promises.open(probe, "wx");
    await handle.close();
    await fs.promises.unlink(probe);
    const helper = path.join(downloaded.dir, "portable-update.ps1");
    await fs.promises.copyFile(path.join(__dirname, "portable-update.ps1"), helper);
    const token = crypto.randomBytes(16).toString("hex");
    const handoff = path.join(downloaded.dir, `handoff-${token}.txt`);
    const cancel = path.join(downloaded.dir, `cancel-${token}.txt`);
    const commit = path.join(downloaded.dir, `commit-${token}.txt`);
    const launch = createUpdaterLaunch(psExe(), helper, {
      ParentId: process.pid, Source: downloaded.file, Target: target,
      Sha256: downloaded.sha256, ReadyToken: token, HandoffFile: handoff, CancelFile: cancel, CommitFile: commit,
      StatusFile: path.join(app.getPath("userData"), "update-status.json"),
    });
    // Retain the helper's diagnostics if Windows rejects its startup.
    const log = fs.openSync(path.join(app.getPath("userData"), "update-helper.log"), "w");
    let child;
    try {
      child = spawn(launch.executable, launch.args, { detached: true, windowsHide: true,
        windowsVerbatimArguments: true, cwd: app.getPath("userData"), env: launch.env, stdio: ["ignore", log, log] });
    } finally { fs.closeSync(log); }
    await new Promise((resolve, reject) => { child.once("spawn", resolve); child.once("error", reject); });
    try {
      await waitForUpdaterHandoff(child, handoff, token);
      await fs.promises.writeFile(commit, token, { encoding: "ascii", flag: "wx" });
    }
    catch (error) {
      await fs.promises.writeFile(cancel, token, "ascii").catch(() => {});
      try { child.kill(); } catch (_) {}
      throw error;
    }
    child.unref();
    app.quit();
  } catch (error) {
    setUpdatePhase("ready");
    const answer = await message({ type: "error", message: "更新助手未能启动",
      detail: `当前版本仍在运行。可以稍后重试，或手动下载安装包。\n${error.message}\n日志：${path.join(app.getPath("userData"), "update-helper.log")}`,
      buttons: updateRelease ? ["打开下载页面", "稍后"] : ["知道了"], cancelId: updateRelease ? 1 : 0 });
    if (answer.response === 0 && updateRelease) await shell.openExternal(updateRelease.releaseURL);
  }
}

async function offerInstall() {
  if (!updateDownload) return;
  const release = updateRelease?.version === updateDownload.version ? updateRelease : null;
  setUpdatePhase("confirming");
  const answer = await message({ type: "info", message: `塘里 v${updateDownload.version} 已下载`,
    detail: updatePromptDetail(release?.notes, "更新包已完成校验。重启后会更新当前程序，并保留池塘设置。"),
    buttons: ["立即重启并更新", "稍后", ...(release ? ["查看完整说明"] : [])], defaultId: 0, cancelId: 1 });
  setUpdatePhase("ready");
  if (answer.response === 0) await installDownloadedUpdate();
  else if (answer.response === 2 && release) await shell.openExternal(release.releaseURL);
}

// 安装版已自动下载并校验完增量/完整安装包：只确认是否立即重启安装，不再要求用户手点下载。
async function offerInstaller(downloaded) {
  if (!downloaded) return;
  const release = updateRelease?.version === downloaded.plan.version ? updateRelease : null;
  const kind = downloaded.plan.kind === "custom-upgrade" ? "增量更新包" : "完整安装包";
  setUpdatePhase("confirming");
  const answer = await message({ type: "info", message: `塘里 v${downloaded.plan.version} 已下载`,
    detail: updatePromptDetail(release?.notes, `${kind}已完成校验。重启后会更新当前程序，并保留池塘设置。`),
    buttons: ["立即重启并更新", "稍后", ...(release ? ["查看完整说明"] : [])], defaultId: 0, cancelId: 1 });
  setUpdatePhase("ready");
  if (answer.response === 0) {
    try { await runSilentInstall(downloaded); }
    catch (error) {
      setUpdatePhase("ready");
      await message({ type: "error", message: "更新助手未能启动",
        detail: `当前版本仍在运行。可以稍后重试，或手动下载安装包。\n${error.message}`, buttons: ["知道了"] });
    }
  } else if (answer.response === 2 && release) await shell.openExternal(release.releaseURL);
}

function updatePromptDetail(notes, instructions) {
  const lines = (notes || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (/^#\s+塘里\s+v\d+\.\d+\.\d+$/i.test(lines[0] || "")) lines.shift();
  const bullets = lines.filter((line) => /^[-*+]\s+/.test(line));
  const changes = (bullets.length ? bullets : lines).map((line) => line
    .replace(/^#{1,6}\s+/, "")
    .replace(/^[-*+]\s+/, "• ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*|`/g, "")
    .trim()).filter(Boolean);
  const excerpt = [...changes.slice(0, 5).join("\n")];
  const text = excerpt.length > 420 || changes.length > 5
    ? excerpt.slice(0, 420).join("").trimEnd() + "…" : excerpt.join("");
  return [text ? `本次更新\n${text}` : "", instructions].filter(Boolean).join("\n\n");
}

async function showInstalledUpdateNotes(upToDate = false) {
  const version = require("./package.json").version;
  if (installedUpdateNotes === undefined) {
    try { installedUpdateNotes = fs.readFileSync(path.join(__dirname, "docs", "releases", `v${version}.md`), "utf8"); }
    catch { installedUpdateNotes = ""; }
  }
  // 除本机版本外，弹窗里的「原版最新版本」同样取自网络；查询失败显示「—」，不用写死常量冒充。
  let originalVersion = "";
  try {
    const info = await fetchReleaseInfo(RELEASE_NOTES_CONFIG.original.repository);
    originalVersion = (info && info.version) || "";
  } catch (_) { /* 网络不可用时保持「—」 */ }
  const notesDialog = buildReleaseNotesDialog({
    customVersion: version,
    originalVersion,
    upToDate,
    notes: installedUpdateNotes,
    config: RELEASE_NOTES_CONFIG,
  });
  const answer = await message({ type: "info", ...notesDialog });
  const target = urlForResponse(notesDialog, answer.response);
  if (target) await shell.openExternal(target);
}

// ---------- 更新中心窗口（原版 / 定制版双通道版本 + 静默安装） ----------

// GitHub Releases API 返回体限流与超时，避免异常响应阻塞窗口。
async function fetchReleaseInfo(repository) {
  // 与下载链路共用同一份仓库白名单（silent-installer.js），并补上 /repos 前缀。
  const apiURL = latestReleaseApiURL(repository);
  if (!apiURL) throw new Error("不受信任的更新仓库");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  if (timer.unref) timer.unref();
  try {
    const response = await net.fetch(apiURL, { headers: { "User-Agent": "Tangli-UpdateCenter", Accept: "application/vnd.github+json" },
      cache: "no-store", signal: controller.signal });
    if (!response.ok) throw new Error(`版本查询失败（HTTP ${response.status}）`);
    const text = await response.text();
    if (text.length > 2 * 1024 * 1024) throw new Error("版本信息过大");
    const json = JSON.parse(text);
    return {
      version: parseTag(json),
      assets: Array.isArray(json.assets) ? json.assets.map((a) => ({ name: a.name, size: a.size })) : [],
      baseline: parseReleaseBaseline(json.body),
    };
  } finally { clearTimeout(timer); }
}

// 从 Release 说明里解析发布者声明的「原版基础版本」：
//   <!-- tangli-baseline: 1.4.1 -->
// 安装版据此判断最新定制版是否已合并官方最新原版，避免下载了尚未包含新原版的旧包。
function parseReleaseBaseline(body) {
  const m = /<!--\s*tangli-baseline:\s*v?([0-9]+\.[0-9]+\.[0-9]+)\s*-->/.exec(String(body || ""));
  return m ? m[1] : "";
}

// ---------- 原版基础升级（官方基线三方合并） ----------

// 探测是否具备源码工作区：只有同时存在合并工具与基线状态文件才能升级原版基础。
// 安装版不含 tools/local-sync.cjs 与 .local-sync/state.json，会明确拒绝并提示。
function detectBaselineEnvironment() {
  const tool = path.join(__dirname, "tools", "local-sync.cjs");
  const state = path.join(__dirname, ".local-sync", "state.json");
  const hasLocalSync = fs.existsSync(tool);
  const hasState = fs.existsSync(state);
  let baselineSource = "manifest";
  if (hasState) {
    try { if (parseBaseline(fs.readFileSync(state, "utf8"))) baselineSource = "state"; } catch (_) {}
  }
  return { hasLocalSync, hasState, baselineSource };
}

// 用 Electron 内置 Node 运行时执行 tools/local-sync.cjs，stdout 末尾的结构化结果由调用方解析。
function runLocalSync(args, emit) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, "tools", "local-sync.cjs"), ...args], {
      cwd: __dirname, windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "", err = "";
    child.stdout.on("data", (chunk) => {
      out += chunk;
      const text = String(chunk);
      if (text.includes("正在下载官方源码包")) emit(12, "正在下载官方新版源码…");
      else if (text.includes("解压官方源码")) emit(28, "正在解压官方源码…");
      else if (text.includes("对比并合并本机定制")) emit(38, "正在三方合并本机定制…");
      else if (text.includes("已应用合并结果")) emit(72, "正在写入合并结果…");
    });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.once("error", reject);
    child.once("close", (code) => resolve({ code, stdout: out, stderr: err }));
  });
}

// 合并后校验定制功能指纹的文件清单（刻意不含 upgrade-verify.js 本身，它含全部指纹常量）。
const FEATURE_SOURCE_FILES = Object.freeze([
  "main.js", "update-center.js", "web/index.html", "web/ui.js", "notice-settings.js", "wechat-notify.js",
]);
function readFeatureContents() {
  return FEATURE_SOURCE_FILES.map((rel) => {
    try { return fs.readFileSync(path.join(__dirname, rel), "utf8"); } catch (_) { return ""; }
  });
}

async function upgradeBaselineFromUpdateCenter() {
  if (updateCenterBusy) return { error: "正在更新中" };
  if (!updateCenterModel) return { error: "请先检查更新" };
  const upgrade = updateCenterModel.baselineUpgrade;
  if (!updateCenterModel.baselineUpgradable || !upgrade || !upgrade.eligible) {
    return { error: (upgrade && upgrade.reason) || "当前不能升级原版基础" };
  }
  // 目标版本只取自模型（网络查询 + 严格版本校验），不接受渲染层传入任意值。
  const version = upgrade.version;
  const env = detectBaselineEnvironment();
  const workspace = env.hasLocalSync && env.hasState;

  // 安装版路径：没有源码工作区与基线快照，改为下载并静默安装「已合并新原版基础
  // 的定制版升级包」（仅替换程序文件、升级前自动备份、保留全部定制功能与数据）。
  // 是否已合并由最新定制版 Release 说明里的 <!-- tangli-baseline: x.y.z --> 判定。
  if (upgrade.mode === "package" && upgrade.packageVersion) {
    updateCenterBusy = true;
    const emit = (percent, text) => {
      if (!updateCenterWindow || updateCenterWindow.isDestroyed()) return;
      updateCenterWindow.webContents.send("update-center:progress", { percent, text });
    };
    try {
      emit(3, "正在下载已合并原版的定制版升级包…");
      const downloaded = await downloadInstaller("custom", emit);
      emit(100, "正在安装升级包，塘里即将退出…");
      const installed = await runSilentInstall(downloaded);
      if (!installed || !installed.ok) throw new Error("升级包安装未能启动");
      return buildUpgradeResult({ version, baseline: upgrade.baseline, mode: "package",
        packageVersion: upgrade.packageVersion });
    } catch (error) {
      logWallpaperError(error);
      return { error: error.message || "原版基础升级包下载或安装失败" };
    } finally { updateCenterBusy = false; }
  }

  if (!workspace) return { error: upgrade.reason || "缺少本地源码工作区与基线快照" };
  updateCenterBusy = true;
  const emit = (percent, text) => {
    if (!updateCenterWindow || updateCenterWindow.isDestroyed()) return;
    updateCenterWindow.webContents.send("update-center:progress", { percent, text });
  };
  try {
    emit(5, "正在准备升级原版基础…");
    const dry = await runLocalSync(syncArgs(version, false), emit);
    const preview = parseSyncResult(dry.stdout);
    if (!preview) throw new Error("合并预览失败：" + (dry.stderr || dry.stdout).trim().slice(-300));
    emit(50, "正在检查合并冲突…");
    if (preview.conflicts > 0) {
      return { ok: false, message: `检测到 ${preview.conflicts} 处核心代码冲突，已停止升级；本地文件未改动。报告：${preview.report}` };
    }
    emit(58, "正在应用三方合并并自动备份…");
    const applied = await runLocalSync(syncArgs(version, true), emit);
    const result = parseSyncResult(applied.stdout);
    if (!result || !result.applied) throw new Error("合并应用失败：" + (applied.stderr || applied.stdout).trim().slice(-300));
    emit(88, "正在校验定制功能完整性…");
    const verified = verifyCustomFeatures(readFeatureContents());
    if (!verified.ok) {
      emit(93, "校验未通过，正在从备份回退…");
      await runLocalSync(["restore", "--backup", result.backup, "--json"], emit);
      return buildUpgradeResult({ version, baseline: upgrade.baseline, backup: result.backup,
        report: result.report, verified, conflicts: preview.conflicts });
    }
    emit(100, "原版基础升级完成");
    // 重新构造模型：当前原版版本行显示新的本地基线，升级按钮随条件消失。
    updateCenterModel = await buildUpdateCenterVersions();
    return buildUpgradeResult({ version, baseline: upgrade.baseline, backup: result.backup,
      report: result.report, verified, conflicts: preview.conflicts });
  } catch (error) {
    logWallpaperError(error);
    return { error: error.message || "原版基础升级失败" };
  } finally { updateCenterBusy = false; }
}

async function buildUpdateCenterVersions() {
  const customVersion = normalizeVersion(require("./package.json").version);
  // 官方基线与定制版号是两条独立版本线：读不到 state.json 时必须回退到随包
  // 权威基线，绝不能回退到 customVersion（否则安装版会把原版显示为 1.4.16）。
  const originalBaseline = resolveUpstreamBaseline(readUpstreamBaseline(), customVersion);

  const [customResult, originalResult] = await Promise.allSettled([
    fetchReleaseInfo(RELEASE_NOTES_CONFIG.custom.repository),
    fetchReleaseInfo(RELEASE_NOTES_CONFIG.original.repository),
  ]);
  const custom = customResult.status === "fulfilled" ? customResult.value : { version: "", assets: [], baseline: "" };
  const original = originalResult.status === "fulfilled" ? originalResult.value : { version: "", assets: [], baseline: "" };

  const model = buildUpdateCenterModel({
    customVersion,
    customLatest: custom.version,
    originalBaseline,
    originalLatest: original.version,
    config: RELEASE_NOTES_CONFIG,
    customRelease: custom,
    originalRelease: original,
    baselineEnvironment: detectBaselineEnvironment(),
  });
  // 网络查询失败已在 fetchReleaseInfo 的 Promise.allSettled 中降级为空版本，
  // 模型据此标记「—/不可用」并生成 warnings；此处不再重复构造，避免两处口径不一致。
  return model;
}

function installedTangliDirectory() {
  try {
    const reg = spawnSync(psExe(), ["-NoProfile", "-NonInteractive", "-Command",
      "(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\TangliDesktopPond' -ErrorAction SilentlyContinue).InstallLocation"],
    { windowsHide: true, encoding: "utf8", timeout: 8000 });
    return String(reg.stdout || "").trim();
  } catch (_) { return ""; }
}

// 下载/解压前预检目标卷可用空间；不足时立即中止，避免下到一半失败或破坏回退。
async function assertUpdateDiskSpace(mode, extraPaths = [], downloadBytes = 0) {
  const requirement = estimateUpdateBytes(mode, downloadBytes);
  const result = await checkDiskSpace([os.tmpdir(), ...extraPaths.filter(Boolean)], requirement.total);
  if (!result.ok) throw new Error(diskSpaceErrorMessage(result));
  return requirement;
}

// 下载受信任仓库的更新包：定制版优先增量包，缺失或校验失败时自动回退完整安装包。
async function downloadInstaller(target, emit, { version = "", preferIncremental = true } = {}) {
  const repository = RELEASE_NOTES_CONFIG[target === "original" ? "original" : "custom"].repository;
  const releaseVersion = version || (target === "original"
    ? updateCenterModel?.versions.originalLatest : updateCenterModel?.versions.customLatest);
  await assertUpdateDiskSpace("full-setup", [installedTangliDirectory()]);
  return fetchVerifiedInstaller({
    fetch: (url, options) => net.fetch(url, options),
    repository, version: releaseVersion, target, preferIncremental,
    tempRoot: os.tmpdir(), emit, onError: logWallpaperError,
  });
}

async function runSilentInstall(downloaded) {
  const emit = (percent, text) => {
    if (!updateCenterWindow || updateCenterWindow.isDestroyed()) return;
    updateCenterWindow.webContents.send("update-center:progress", { percent, text });
  };
  const token = crypto.randomBytes(16).toString("hex");
  const { paths, plan, sha256 } = downloaded;
  const helper = paths.helper;
  await fs.promises.copyFile(path.join(__dirname, "silent-install.ps1"), helper);
  const installDir = installedTangliDirectory();

  const incremental = plan.kind === "custom-upgrade";
  const launch = createUpdaterLaunch(psExe(), helper, {
    ParentId: process.pid, Source: paths.installer, Sha256: sha256, ReadyToken: token,
    InstallDir: installDir, IncrementalUpgrade: incremental,
    HandoffFile: paths.handoff, CancelFile: paths.cancel,
    CommitFile: paths.commit, StatusFile: paths.status,
  });
  const log = fs.openSync(path.join(paths.dir, "silent-install.log"), "w");
  let child;
  try {
    child = spawn(launch.executable, launch.args, { detached: true, windowsHide: true,
      windowsVerbatimArguments: true, cwd: paths.dir, env: launch.env, stdio: ["ignore", log, log] });
  } finally { fs.closeSync(log); }
  await new Promise((resolve, reject) => { child.once("spawn", resolve); child.once("error", reject); });
  try {
    await waitForUpdaterHandoff(child, paths.handoff, token);
    await fs.promises.writeFile(paths.commit, token, { encoding: "ascii", flag: "wx" });
  } catch (error) {
    await fs.promises.writeFile(paths.cancel, token, "ascii").catch(() => {});
    try { child.kill(); } catch (_) {}
    throw error;
  }
  emit(100, incremental ? "正在安装增量更新包，塘里即将退出…" : "正在安装，塘里即将退出…");
  child.unref();
  setTimeout(() => app.quit(), 400);
  return { ok: true, version: plan.version, mode: plan.kind };
}

async function installFromUpdateCenter(target) {
  if (updateCenterBusy) return { error: "正在更新中" };
  // 原版安装会用原版 app.asar 覆盖定制版，造成本地定制功能全部丢失，永不提供该入口。
  if (target === "original") return { error: "原版仅供查看说明，不能覆盖安装；否则本地定制功能将全部丢失。" };
  if (target !== "custom") return { error: "无效的更新目标" };
  if (!updateCenterModel) return { error: "请先检查更新" };
  updateCenterBusy = true;
  const emit = (percent, text) => {
    if (!updateCenterWindow || updateCenterWindow.isDestroyed()) return;
    updateCenterWindow.webContents.send("update-center:progress", { percent, text });
  };
  try {
    // 便携版是单文件自解压程序，不能由 NSIS 升级包替换；按签名清单分片增量下载后
    // 走 portable-update.ps1 原地替换，与托盘自动更新共用同一条链路。
    const portable = portableExecutable();
    if (portable) {
      await assertUpdateDiskSpace("portable-delta", [path.dirname(portable)]);
      const release = await checkForUpdate((url, options) => net.fetch(url, options), app.getVersion());
      if (!release) return { ok: true, upToDate: true, version: app.getVersion(), mode: "portable" };
      updateRelease = release;
      const downloaded = await downloadUpdate((url, options) => net.fetch(url, options), release, {
        onProgress: (percent) => emit(percent, percent >= 100 ? "正在校验增量更新包…" : "正在下载增量更新包…"),
        localFile: portable,
      });
      updateDownload = downloaded;
      await installPortableDownload(downloaded);
      return { ok: true, version: downloaded.version, mode: "portable-delta" };
    }
    const downloaded = await downloadInstaller(target, emit);
    return await runSilentInstall(downloaded);
  } catch (error) {
    logWallpaperError(error);
    return { error: error.message || "更新失败" };
  } finally { updateCenterBusy = false; }
}

function openUpdateCenter() {
  if (updateCenterWindow && !updateCenterWindow.isDestroyed()) {
    updateCenterWindow.show();
    updateCenterWindow.focus();
    return;
  }
  updateCenterWindow = new BrowserWindow({
    width: 500, height: 360, resizable: false, minimizable: false, maximizable: false,
    // 隐藏系统标题栏：页面 .head 已自绘标题区（logo + 标题 + 关闭按钮）。
    // 透明窗口让整个窗口只剩中间的圆角卡片，去掉外层渐变底与方形边框；
    // 页面会把卡片实际尺寸通过 update-center:resize 报回来，窗口据此自适应。
    frame: false, transparent: true, backgroundColor: "#00000000",
    autoHideMenuBar: true, center: true, show: false,
    title: "塘里 · 检查更新",
    webPreferences: { preload: path.join(__dirname, "update-center-preload.js"), sandbox: true,
      contextIsolation: true, nodeIntegration: false },
  });
  updateCenterWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  updateCenterWindow.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("file://")) e.preventDefault();
  });
  // 透明窗口先隐藏，等首帧/页面就绪后再显示，避免闪出空白矩形。
  const revealUpdateCenter = () => {
    if (updateCenterWindow && !updateCenterWindow.isDestroyed() && !updateCenterWindow.isVisible()) {
      updateCenterWindow.show();
    }
  };
  updateCenterWindow.once("ready-to-show", revealUpdateCenter);
  updateCenterWindow.webContents.once("did-finish-load", revealUpdateCenter);
  updateCenterWindow.once("closed", () => { updateCenterWindow = null; updateCenterModel = null; });
  updateCenterWindow.loadFile(path.join(__dirname, "web", "update-center.html")).catch((error) => {
    logWallpaperError(error);
    updateCenterWindow?.close();
  });
}

// 让无边框透明窗口的外形始终贴合圆角卡片（含阴影留白），并随内容变化自适应。
// 以窗口中心为锚调整尺寸，用户拖动过窗口后也不会被重新拉回屏幕中央。
function resizeUpdateCenter(event, width, height) {
  const win = updateCenterWindow;
  if (!win || win.isDestroyed() || event.sender !== win.webContents) return;
  const w = Math.max(320, Math.min(900, Math.round(Number(width) || 0)));
  const h = Math.max(180, Math.min(800, Math.round(Number(height) || 0)));
  const bounds = win.getBounds();
  if (bounds.width === w && bounds.height === h) return;
  win.setBounds({
    x: bounds.x + Math.round((bounds.width - w) / 2),
    y: bounds.y + Math.round((bounds.height - h) / 2),
    width: w, height: h,
  });
}

async function checkUpdates(interactive = false) {
  if (localPreview) {
    if (interactive) await dialog.showMessageBox({ message: "本地验收版使用独立数据，暂不检查正式版更新。" });
    return;
  }
  if (updatePhase === "ready") {
    if (interactive) await (updateDownload ? offerInstall() : offerInstaller(updateInstaller));
    return;
  }
  if (["prompting", "confirming"].includes(updatePhase)) return;
  if (["checking", "downloading", "installing"].includes(updatePhase)) {
    if (interactive) await message({ type: "info", message: updatePhase === "checking" ? "正在检查更新" :
      updatePhase === "installing" ? "正在启动更新，请稍候" : `正在下载更新（${updatePercent}%）`, buttons: ["知道了"] });
    return;
  }
  setUpdatePhase("checking");
  let downloading = false;
  try {
    const portable = portableExecutable();
    if (!portable) {
      // 安装版：发现定制版新版时直接自动下载增量更新包（失败回退完整包），
      // 下载并校验完成后再确认重启安装，不再弹出「打开下载页面」让用户手动找包。
      const info = await fetchReleaseInfo(RELEASE_NOTES_CONFIG.custom.repository);
      const latest = normalizeVersion(info.version);
      if (!latest || compareVersions(latest, app.getVersion()) <= 0) {
        setUpdatePhase("idle");
        if (interactive) await showInstalledUpdateNotes(true);
        return;
      }
      updateRelease = { version: latest, notes: "", releaseURL: releaseTagURL(RELEASE_NOTES_CONFIG.custom.repository, latest) };
      setUpdatePhase("available");
      if (!interactive && lastNotifiedUpdate === latest) return;
      lastNotifiedUpdate = latest;
      downloading = true;
      setUpdatePhase("downloading");
      balloon("正在自动下载增量更新包，右键托盘图标可以查看进度。");
      updateInstaller = await downloadInstaller("custom", (percent) => setUpdatePhase("downloading", percent), { version: latest });
      setUpdatePhase("ready");
      await offerInstaller(updateInstaller);
      return;
    }
    const release = await checkForUpdate((url, options) => net.fetch(url, options), app.getVersion());
    if (!release) {
      setUpdatePhase("idle");
      if (interactive) await showInstalledUpdateNotes(true);
      return;
    }
    updateRelease = release;
    setUpdatePhase("available");
    if (!interactive && lastNotifiedUpdate === release.version) return;
    lastNotifiedUpdate = release.version;
    // 与安装版一致：发现新版即自动下载。便携版没有 NSIS 增量包，改为按已签名
    // 清单的分片与本地 EXE 比对，只下载差异分片组成增量包，失败自动回退完整包。
    downloading = true;
    setUpdatePhase("downloading");
    await assertUpdateDiskSpace("portable-delta", [path.dirname(portable)]);
    balloon("正在自动下载增量更新包，右键托盘图标可以查看进度。");
    updateDownload = await downloadUpdate((url, options) => net.fetch(url, options), release, {
      onProgress: (percent) => setUpdatePhase("downloading", percent),
      localFile: portable,
    });
    setUpdatePhase("ready");
    await offerInstall();
  } catch (error) {
    updateInstaller = null;
    setUpdatePhase("idle");
    if (interactive || downloading) await message({ type: "error", message: "更新未完成", detail: `原程序没有改变。请检查网络后重试。\n${error.message}`, buttons: ["知道了"] });
  }
}

function parseOk(line) {
  const out = {};
  String(line).replace(/\b([a-zA-Z]+)=(-?\d+)/g, (_, key, value) => {
    out[key] = value;
    return _;
  });
  return out;
}

function sendState() {
  broadcast("wallpaper-state", wallpaperOn);
  syncDockGlass();
}

function dockGlassFor(entry) {
  if (!wallpaperOn || !entry || dockGlassLayout?.displayId !== entry.id) return null;
  const { x, y, width, height, radius } = dockGlassLayout;
  return { x: x - entry.bounds.x, y: y - entry.bounds.y, width, height, radius };
}

function syncDockGlass() {
  const entry = dockGlassLayout && wallpaperWindows.get(dockGlassLayout.displayId);
  const layout = dockGlassFor(entry);
  const recipient = layout && !entry.window.isDestroyed() ? entry.window.webContents : null;
  if (dockGlassRecipient !== recipient && dockGlassRecipient && !dockGlassRecipient.isDestroyed()) {
    dockGlassRecipient.send("wallpaper:dock-glass", null);
  }
  dockGlassRecipient = recipient;
  if (recipient) recipient.send("wallpaper:dock-glass", layout);
}

function registerWallpaperHotkey() {
  if (globalShortcut.isRegistered("F11")) return true;
  try {
    return globalShortcut.register("F11", () => {
      if (wallpaperOn) toggleWallpaper();
    });
  } catch (err) { logWallpaperError(err); return false; }
}

function unregisterWallpaperHotkey() {
  if (globalShortcut.isRegistered("F11")) globalShortcut.unregister("F11");
}

function logWallpaperError(err) {
  try {
    fs.writeFileSync(path.join(app.getPath("userData"), "wallpaper-error.log"), new Date().toISOString() + "\n" + String(err && err.stack || err));
  } catch (e) { /* ignore */ }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUnmaximize() {
  if (win.isFullScreen()) {
    await Promise.race([
      new Promise((resolve) => {
        win.once("leave-full-screen", resolve);
        win.setFullScreen(false);
      }),
      delay(800),
    ]);
  }
  if (win.isMaximized()) {
    await Promise.race([
      new Promise((resolve) => {
        win.once("unmaximize", resolve);
        win.unmaximize();
      }),
      delay(800),
    ]);
  }
}

function balloon(content) {
  if (!tray) return;
  tray.displayBalloon({ title: "塘里", content });
}

let deskProc = null;
let deskBuf = "";
let deskRetry = null;
let deskFailures = 0;

const DESK_BOOT = `window.__deskScrollDrag=null;
window.__desk=function(type,x,y,b){
  if(type==="leave"){
    var pond=document.getElementById("pond");
    if(pond) pond.dispatchEvent(new PointerEvent("pointerleave",{bubbles:true}));
    return;
  }
  // 铺桌面时鼠标由桌面钩子转发成合成 DOM 事件，Chromium 原生滚动条不吃合成事件，
  // 因此把落在滚动条轨道上的 down/move/up 换算成 scrollTop，补回拖动能力。
  var drag=window.__deskScrollDrag;
  if(drag && (type==="move"||type==="up"||type==="cancel")){
    if(type==="move"){
      drag.el.scrollTop=Math.max(0,Math.min(drag.max,drag.startTop+(y-drag.startY)/drag.usable*drag.max));
    } else {
      window.__deskScrollDrag=null;
    }
    return;
  }
  if(type==="down"){
    var hit=deskScrollTarget(x,y);
    if(hit){
      var t=hit.el, max=t.scrollHeight-t.clientHeight, track=hit.rect.height;
      var thumb=Math.max(24,track*t.clientHeight/t.scrollHeight);
      var usable=Math.max(1,track-thumb);
      var thumbTop=hit.rect.top+(t.scrollTop/max)*usable;
      if(y<thumbTop||y>thumbTop+thumb){
        t.scrollTop=Math.max(0,Math.min(max,((y-hit.rect.top-thumb/2)/usable)*max));
      }
      window.__deskScrollDrag={el:t,startY:y,startTop:t.scrollTop,max:max,usable:usable};
      return;
    }
  }
  var el=document.elementFromPoint(x,y);
  if(!el) return;
  var base={bubbles:true,cancelable:true,composed:true,clientX:x,clientY:y,button:b,view:window};
  if(type==="tap"){
    if(el.id!=="pond") return;
    window.__desk("down",x,y,0);
    window.__desk("up",x,y,0);
    return;
  }
  if(type==="cancel"){
    window.dispatchEvent(new PointerEvent("pointercancel",base));
    return;
  }
  if(type==="move"){
    el.dispatchEvent(new PointerEvent("pointermove",Object.assign({},base,{buttons:0})));
    el.dispatchEvent(new MouseEvent("mousemove",Object.assign({},base,{buttons:0})));
    return;
  }
  if(type==="down"){
    var down=Object.assign({},base,{buttons:b===2?2:1});
    el.dispatchEvent(new PointerEvent("pointerdown",down));
    el.dispatchEvent(new MouseEvent("mousedown",down));
    return;
  }
  if(type==="up"){
    el.dispatchEvent(new PointerEvent("pointerup",base));
    el.dispatchEvent(new MouseEvent("mouseup",base));
    if(b===2) el.dispatchEvent(new MouseEvent("contextmenu",base));
    else el.dispatchEvent(new MouseEvent("click",base));
    return;
  }
  if(type==="wheel"){
    window.__deskScrollDrag=null;
    if(!el.dispatchEvent(new WheelEvent("wheel",Object.assign({},base,{deltaY:b})))) return;
    // A synthetic wheel event does not perform Chromium's default scroll.
    for(var target=el;target;target=target.parentElement){
      var style=getComputedStyle(target);
      if(!/^(auto|scroll)$/.test(style.overflowY)) continue;
      var before=target.scrollTop;
      target.scrollTop+=b;
      if(target.scrollTop!==before || style.overscrollBehaviorY!=="auto") break;
    }
  }
};
function deskScrollTarget(x,y){
  var nodes=document.querySelectorAll("*");
  for(var i=nodes.length-1;i>=0;i--){
    var t=nodes[i];
    if(!t.getBoundingClientRect || t.scrollHeight<=t.clientHeight+1) continue;
    var bar=t.offsetWidth-t.clientWidth;
    if(bar<4) continue;
    var r=t.getBoundingClientRect();
    if(!r.width||!r.height||x<r.right-bar||x>r.right||y<r.top||y>r.bottom) continue;
    var st=getComputedStyle(t);
    if(!/^(auto|scroll)$/.test(st.overflowY)) continue;
    return {el:t,rect:r};
  }
  return null;
}
undefined;`;

function installDeskClient(target = win) {
  if (!target || target.isDestroyed()) return Promise.resolve();
  if (deskProc) target.webContents.send("wallpaper:track-controls", true);
  return target.webContents.executeJavaScript(DESK_BOOT).catch(() => {});
}

function hookExe() {
  const dir = app.getPath("userData");
  fs.mkdirSync(dir, { recursive: true });
  const source = fs.readFileSync(path.join(__dirname, "desk-input.cs"));
  const stamp = crypto.createHash("sha256").update(source).digest("hex").slice(0, 16);
  const exe = path.join(dir, "desk-input-" + stamp + ".exe");
  if (fs.existsSync(exe)) return exe;
  // Compile a new filename so a previous version's running hook never locks
  // the executable needed by an update.
  const tempBase = path.join(dir, "desk-input-build-" + stamp + "-" + process.pid);
  const srcCopy = tempBase + ".cs", tempExe = tempBase + ".exe";
  fs.writeFileSync(srcCopy, source);
  const csc = path.join(process.env.SystemRoot || "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  try {
    const result = spawnSync(csc, ["/nologo", "/optimize+", "/out:" + tempExe, srcCopy], { windowsHide: true, timeout: 30000 });
    if (result.status !== 0) throw new Error(((result.stdout && result.stdout.toString()) || "") + ((result.stderr && result.stderr.toString()) || "") || "编译桌面点击助手失败");
    try { fs.renameSync(tempExe, exe); }
    catch (error) { if (!fs.existsSync(exe)) throw error; }
  } finally {
    try { fs.unlinkSync(srcCopy); } catch (_) { /* Only our temporary build files are removed. */ }
    try { fs.unlinkSync(tempExe); } catch (_) { /* The file was renamed or never created. */ }
  }
  return exe;
}

function deskIconBackupPath() {
  return path.join(app.getPath("userData"), "desktop-icon-positions.json");
}

function sendDeskCommand(command) {
  if (!deskProc || deskProc.killed || !deskProc.stdin || deskProc.stdin.destroyed) return false;
  try { deskProc.stdin.write(command + "\n"); return true; }
  catch (_) { return false; }
}

// 全屏/铺桌面时右键「排列桌面图标」：先保存原始坐标，再由 Win32 助手按网格重排。
function arrangeDesktopIcons() {
  if (!wallpaperOn) return false;
  return sendDeskCommand("arrange-icons|" + deskIconBackupPath());
}

function restoreDesktopIconPositions() {
  if (!wallpaperOn) return false;
  return sendDeskCommand("restore-icon-positions|" + deskIconBackupPath());
}

function stopDeskInput() {
  if (deskRetry) { clearTimeout(deskRetry); deskRetry = null; }
  const proc = deskProc;
  deskProc = null;
  deskBuf = "";
  deskHover = null;
  for (const entry of wallpaperWindows.values()) {
    if (!entry.window.isDestroyed()) entry.window.webContents.send("wallpaper:track-controls", false);
  }
  if (!proc) return;
  // Ask the helper to restore desktop icons (if this session hid them) before
  // it exits. It honours the command and terminates itself; the timer is a
  // fallback for a stuck helper. Without this, killing mid hidden state would
  // leave the user's desktop icons permanently hidden with no way to toggle.
  try { if (proc.stdin.writable) proc.stdin.write("restore-icons\n"); } catch (err) { /* ignore */ }
  const fallback = setTimeout(() => { try { proc.kill(); } catch (err) { /* ignore */ } }, 400);
  if (typeof fallback.unref === "function") fallback.unref();
}

function sendDeskRegions() {
  if (!deskProc?.stdin.writable) return;
  const regions = [];
  for (const { rect, controlRegions = [] } of wallpaperWindows.values()) {
    for (const [l, t, r, b] of controlRegions) {
      regions.push([Math.floor(rect.x + l * rect.width), Math.floor(rect.y + t * rect.height),
        Math.ceil(rect.x + r * rect.width), Math.ceil(rect.y + b * rect.height)].join(","));
    }
  }
  deskProc.stdin.write(regions.join(";") + "\n");
}

ipcMain.on("wallpaper:control-regions", (event, regions) => {
  if (!fromPond(event) || !Array.isArray(regions) || regions.length > 32 ||
      !regions.every(r => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite))) return;
  const entry = [...wallpaperWindows.values()].find(e => !e.window.isDestroyed() && e.window.webContents === event.sender);
  if (!entry) return;
  entry.controlRegions = regions;
  sendDeskRegions();
});

function retryDeskInput(error) {
  if (error) logWallpaperError(error);
  if (!wallpaperOn || deskRetry) return;
  const wait = Math.min(30000, 2000 * (1 + deskFailures++));
  deskRetry = setTimeout(() => { deskRetry = null; if (wallpaperOn) startDeskInput(); }, wait);
}

function deskSend(entry, type, x, y, extra) {
  if (!entry || !entry.window || entry.window.isDestroyed()) return;
  const target = entry.window;
  const js = "window.__desk&&window.__desk(" + JSON.stringify(type) + "," + Number(x) + "*innerWidth," + Number(y) + "*innerHeight," + (extra | 0) + ")";
  if (type !== "move") {
    target.webContents.executeJavaScript(js).catch(() => {});
    return;
  }
  entry.movePending = js;
  if (entry.moveBusy) return;
  const run = () => {
    if (!entry.movePending || target.isDestroyed()) {
      entry.moveBusy = false;
      return;
    }
    const code = entry.movePending;
    entry.movePending = null;
    entry.moveBusy = true;
    target.webContents.executeJavaScript(code).catch(() => {}).then(run);
  };
  run();
}

function onDeskLine(line) {
  const parts = String(line).trim().split(/\s+/);
  if (!parts[0]) return;
  if (parts[0] === "ready") { deskFailures = 0; return; }
  if (parts[0] === "origin") return;
  // C# 桌面交互助手在双击空白处切换图标后发出 "icons hidden" / "icons shown"。
  // 该行不是坐标事件，需在数值解析前处理，否则会被当作无效行丢弃。
  if (parts[0] === "icons") { onDesktopIconsToggled(parts[1]); return; }
  if (parts[0] === "arranged" || parts[0] === "restored") {
    balloon(parts[0] === "arranged" ? `已排列 ${parts[1] || 0} 个桌面图标` : `已恢复 ${parts[1] || 0} 个桌面图标位置`);
    return;
  }
  if (parts[0] === "arrange-failed" || parts[0] === "restore-failed") {
    balloon("桌面图标排列不可用，请确认图标层已显示后重试");
    return;
  }
  if (parts[0] === "leave") {
    if (deskHover) { deskHover.movePending = null; deskSend(deskHover, "leave", 0, 0, 0); deskHover = null; }
    return;
  }
  const sx = Number(parts[1]), sy = Number(parts[2]);
  if (!Number.isFinite(sx) || !Number.isFinite(sy)) return;
  const entry = targetAt([...wallpaperWindows.values()], sx, sy);
  if (entry !== deskHover) {
    if (deskHover) { deskHover.movePending = null; deskSend(deskHover, "leave", 0, 0, 0); }
    deskHover = entry;
  }
  if (!entry) return;
  // WorkerW clicks can be consumed by our mouse hook without moving focus.
  if (parts[0] === "down" || parts[0] === "tap") dockTools?.dismissSurfaces();
  const [x, y] = normalizedPoint(entry.rect, sx, sy);
  if (parts[0] === "wheel") {
    const delta = Number(parts[3]) || 0;
    deskSend(entry, "wheel", x, y, delta > 0 ? -80 : 80);
    return;
  }
  deskSend(entry, parts[0], x, y, Number(parts[3]) || 0);
}

function startDeskInput() {
  stopDeskInput();
  try {
    const exe = hookExe();
    const entries = [...wallpaperWindows.values()].filter((entry) => !entry.window.isDestroyed());
    if (!entries.length) return;
    const screens = entries.map(({ window, rect }) => [hwndOf(window), rect.x, rect.y, rect.width, rect.height].join(",")).join(";");
    const proc = spawn(exe, [hwndOf(entries[0].window), String(process.pid), screens], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    deskProc = proc;
    proc.stdin.on("error", () => {}); // The helper can exit while a resize is in flight.
    sendDeskRegions();
    for (const entry of entries) entry.window.webContents.send("wallpaper:track-controls", true);
    let errorOutput = "";
    proc.stderr.on("data", (chunk) => { errorOutput = (errorOutput + chunk.toString("utf8")).slice(-4000); });
    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", (chunk) => {
      if (deskProc !== proc) return;
      deskBuf += chunk;
      let idx;
      while ((idx = deskBuf.indexOf("\n")) >= 0) {
        const line = deskBuf.slice(0, idx);
        deskBuf = deskBuf.slice(idx + 1);
        onDeskLine(line);
      }
    });
    proc.on("error", (error) => { if (deskProc === proc) { deskProc = null; retryDeskInput(error); } });
    proc.on("exit", (code) => { if (deskProc === proc) {
      deskProc = null;
      retryDeskInput(new Error("桌面交互助手已退出 (" + code + ") " + errorOutput));
    } });
  } catch (err) {
    retryDeskInput(err);
  }
}

async function getWallpaperDisplays() {
  const line = await runPs(["-Action", "monitors"]);
  if (!line.startsWith("OK displays=")) throw new Error("Cannot enumerate Windows monitors: " + line);
  const monitors = line.slice("OK displays=".length).split(";").map((part) => {
    const [x, y, width, height] = part.split(",").map(Number);
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) throw new Error("Invalid monitor bounds");
    return { x, y, width, height };
  });
  const displays = matchDisplays(screen.getAllDisplays(), monitors, (point) => screen.dipToScreenPoint(point));
  const primary = screen.getPrimaryDisplay().id;
  displays.sort((a, b) => (a.id === primary ? -1 : 0) - (b.id === primary ? -1 : 0));
  return displays;
}

function positionArgs(rect) {
  return ["-Left", String(rect.x), "-Top", String(rect.y), "-Width", String(rect.width), "-Height", String(rect.height)];
}

function actualRect(info) {
  return { x: Number(info.x), y: Number(info.y), width: Number(info.w), height: Number(info.h) };
}

function checkPosition(actual, expected) {
  if (["x", "y", "width", "height"].some((key) => !Number.isFinite(actual[key]) || Math.abs(actual[key] - expected[key]) > 2)) {
    throw new Error("Desktop window does not cover its monitor: " + JSON.stringify({ actual, expected }));
  }
}

async function attachWallpaperWindow(target, display) {
  const line = await runPs(["-Action", "attach", "-Hwnd", hwndOf(target), ...positionArgs(display.rect)]);
  const info = parseOk(line);
  if (info.style == null || info.ex == null) throw new Error("Missing desktop window style: " + line);
  const entry = { id: display.id, window: target, style: info.style, ex: info.ex, rect: actualRect(info), bounds: display.bounds };
  try { checkPosition(entry.rect, display.rect); }
  catch (error) { await detachWallpaperWindow(entry); throw error; }
  wallpaperWindows.set(display.id, entry);
  await installDeskClient(target);
  target.webContents.executeJavaScript("window.dispatchEvent(new Event('resize'))").catch(() => {});
  return entry;
}

async function detachWallpaperWindow(entry) {
  if (!entry || !entry.window || entry.window.isDestroyed()) return;
  await runPs(["-Action", "detach", "-Hwnd", hwndOf(entry.window), "-Style", String(entry.style), "-Ex", String(entry.ex), "-NoRestore"]);
}

async function createWallpaperWindow(display) {
  const target = new BrowserWindow({
    ...display.bounds, frame: false, show: false, skipTaskbar: true, focusable: false,
    backgroundColor: "#4fc2b4", autoHideMenuBar: true, icon: appIcon(),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true,
      nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  target.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  try {
    await target.loadFile(path.join(__dirname, "web", "index.html"));
    target.webContents.on("did-finish-load", () => installDeskClient(target));
    await attachWallpaperWindow(target, display);
    // Native ShowWindow alone does not update Chromium's own window lifecycle.
    // Explicitly show each additional renderer, then restore desktop z-order.
    target.showInactive();
    await moveWallpaperWindow(wallpaperWindows.get(display.id), display);
    return target;
  } catch (error) {
    if (!target.isDestroyed()) target.destroy();
    throw error;
  }
}

async function moveWallpaperWindow(entry, display) {
  const info = parseOk(await runPs(["-Action", "move", "-Hwnd", hwndOf(entry.window), ...positionArgs(display.rect)]));
  const rect = actualRect(info);
  checkPosition(rect, display.rect);
  entry.rect = rect;
  entry.bounds = display.bounds;
  entry.window.webContents.executeJavaScript("window.dispatchEvent(new Event('resize'))").catch(() => {});
}

async function clearWallpaperWindows() {
  const entries = [...wallpaperWindows.values()];
  wallpaperWindows.clear();
  syncDockGlass();
  for (const entry of entries) {
    try { await detachWallpaperWindow(entry); } catch (error) { logWallpaperError(error); }
    if (entry.window !== win && !entry.window.isDestroyed()) entry.window.destroy();
  }
}

async function enterWallpaper(atLogin) {
  savedBounds = win.getNormalBounds();
  savedMaximized = win.isMaximized() || win.isFullScreen();
  savedMinimumSize = win.getMinimumSize();
  await waitUnmaximize();
  // A smaller external or laptop display must not inherit the normal window's
  // minimum size. Restore it when leaving desktop mode.
  win.setMinimumSize(1, 1);
  win.setSkipTaskbar(true);
  win.setAlwaysOnTop(false);
  win.setMenuBarVisibility(false);
  wallpaperStarting = true;
  try {
    const displays = await getWallpaperDisplays();
    if (!displays.length) throw new Error("No displays available");
    win.setBounds(displays[0].bounds);
    for (let attempt = 0; ; attempt++) {
      try {
        await attachWallpaperWindow(win, displays[0]);
        break;
      } catch (error) {
        if (error.message !== "ERR no-host" || attempt >= (atLogin ? 5 : 2)) throw error;
        await delay(1000);
        if (applicationQuitting || !win || win.isDestroyed()) return;
      }
    }
    for (const display of displays.slice(1)) await createWallpaperWindow(display);
    win.showInactive();
    await moveWallpaperWindow(wallpaperWindows.get(displays[0].id), displays[0]);
    wallpaperOn = true;
    detachDone = false;
    writePref(true);
    ensureTray();
    refreshTrayMenu();
    const canRestoreWithF11 = registerWallpaperHotkey();
    sendState();
    startDeskInput();
    const message = canRestoreWithF11 ? "已铺到桌面，按 F11 或点击托盘图标可恢复窗口。" :
      "已铺到桌面。全局 F11 不可用，点击塘里托盘图标可恢复窗口。";
    broadcast("wallpaper:notice", message);
    balloon(message);
  } catch (error) {
    await clearWallpaperWindows();
    if (savedMinimumSize && win && !win.isDestroyed()) win.setMinimumSize(...savedMinimumSize);
    throw error;
  } finally { wallpaperStarting = false; }
}

async function refreshWallpaperDisplays() {
  // A display can be connected while the initial windows are still attaching.
  // Keep the notification until that transaction has finished.
  if (wallpaperStarting) { scheduleDisplayRefresh(); return; }
  if (!wallpaperOn || toggleBusy || displayRefreshBusy) { if (wallpaperOn) scheduleDisplayRefresh(); return; }
  displayRefreshBusy = true;
  stopDeskInput();
  try {
    const displays = await getWallpaperDisplays();
    if (!displays.length) throw new Error("No displays available");
    const primary = displays[0];
    let mainEntry = [...wallpaperWindows.values()].find((entry) => entry.window === win);
    if (!mainEntry) throw new Error("Main desktop window is missing");
    if (mainEntry.id !== primary.id) {
      const displaced = wallpaperWindows.get(primary.id);
      if (displaced) {
        wallpaperWindows.delete(primary.id);
        await detachWallpaperWindow(displaced);
        if (!displaced.window.isDestroyed()) displaced.window.destroy();
      }
      wallpaperWindows.delete(mainEntry.id);
      mainEntry.id = primary.id;
      wallpaperWindows.set(primary.id, mainEntry);
    }
    const wanted = new Set(displays.map((display) => display.id));
    for (const [id, entry] of wallpaperWindows) {
      if (wanted.has(id)) continue;
      wallpaperWindows.delete(id);
      try { await detachWallpaperWindow(entry); } finally { if (!entry.window.isDestroyed()) entry.window.destroy(); }
    }
    for (const display of displays) {
      const entry = wallpaperWindows.get(display.id);
      if (!entry) await createWallpaperWindow(display);
      else if (["x", "y", "width", "height"].some((key) => entry.rect[key] !== display.rect[key] || entry.bounds[key] !== display.bounds[key])) {
        await moveWallpaperWindow(entry, display);
      }
    }
  } catch (error) {
    logWallpaperError(error);
    await leaveSpecial();
    balloon("显示器布局更新失败，已恢复窗口；可以按 F11 重试。");
  } finally {
    displayRefreshBusy = false;
    if (wallpaperOn) { syncDockGlass(); startDeskInput(); }
  }
}

function scheduleDisplayRefresh() {
  if (displayRefreshTimer) clearTimeout(displayRefreshTimer);
  displayRefreshTimer = setTimeout(() => { displayRefreshTimer = null; refreshWallpaperDisplays(); }, 350);
}

function detachSync() {
  stopDeskInput();
  if (displayRefreshTimer) { clearTimeout(displayRefreshTimer); displayRefreshTimer = null; }
  if (detachDone || !wallpaperWindows.size) return;
  detachDone = true;
  wallpaperOn = false;
  for (const entry of wallpaperWindows.values()) {
    if (entry.window.isDestroyed()) continue;
    spawnSync(psExe(), ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptFile(),
      "-Action", "detach", "-Hwnd", hwndOf(entry.window), "-Style", String(entry.style), "-Ex", String(entry.ex), "-NoRestore"],
    { windowsHide: true, timeout: 8000 });
    if (entry.window !== win && !entry.window.isDestroyed()) entry.window.destroy();
  }
  wallpaperWindows.clear();
}

async function leaveSpecial(savePreference = true, activate = true) {
  dockDesktopShown = false;
  stopDeskInput();
  unregisterWallpaperHotkey();
  if (displayRefreshTimer) { clearTimeout(displayRefreshTimer); displayRefreshTimer = null; }
  try {
    if (wallpaperOn || wallpaperWindows.size) {
      wallpaperOn = false;
      detachDone = true;
      await clearWallpaperWindows();
    }
  } finally {
    wallpaperOn = false;
    detachDone = false;
    if (win && !win.isDestroyed()) {
      win.setSkipTaskbar(false);
      win.setMenuBarVisibility(false);
      if (savedMinimumSize) win.setMinimumSize(...savedMinimumSize);
      if (savedBounds) win.setBounds(savedBounds);
      if (savedMaximized) win.maximize();
      if (activate) { win.show(); win.focus(); }
      else win.showInactive();
      sendState();
    }
    refreshTrayMenu();
    savedMinimumSize = null;
    if (savePreference) writePref(false);
  }
}

async function toggleWallpaper(atLogin = false) {
  if (toggleBusy || !win || win.isDestroyed()) return { on: wallpaperOn };
  toggleBusy = true;
  try {
    while (displayRefreshBusy) await delay(50);
    if (wallpaperOn) {
      await leaveSpecial();
    } else {
      broadcast("wallpaper:notice", "正在将鱼塘铺到桌面…");
      try {
        await enterWallpaper(atLogin);
      } catch (err) {
        logWallpaperError(err);
        if (applicationQuitting || !win || win.isDestroyed()) return { on: false };
        await leaveSpecial(false, !atLogin);
        const reason = /ERR no-host/.test(err.message) ? "Windows 桌面尚未就绪" :
          /host-coverage|monitor|display|ERR bounds/i.test(err.message) ? "未能匹配显示器和桌面范围" :
          "Windows 未完成桌面挂载";
        const message = reason + "，已恢复窗口。可按 F11 重试，详情见 wallpaper-error.log。";
        broadcast("wallpaper:notice", message);
        balloon(message);
      }
    }
    return { on: wallpaperOn };
  } finally {
    setTimeout(() => { toggleBusy = false; }, 350);
  }
}

async function showDockDesktop(request) {
  while (toggleBusy && !applicationQuitting) await delay(50);
  if (applicationQuitting) return;
  if (!wallpaperOn) return request("toggle");
  const show = !dockDesktopShown;
  await request(show ? "minimize" : "restore");
  dockDesktopShown = show && wallpaperOn;
}

function createWindow() {
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1280, workArea.width),
    height: Math.min(800, workArea.height),
    minWidth: Math.min(360, workArea.width),
    minHeight: Math.min(320, workArea.height),
    title: "塘里",
    icon: appIcon(),
    backgroundColor: "#4fc2b4",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  win.webContents.setBackgroundThrottling(false);
  win.webContents.on("did-finish-load", () => { installDeskClient(); });

  win.once("ready-to-show", () => {
    const atLogin = process.platform === "win32" && process.argv.includes(loginArgument);
    let restoringWallpaper;
    if (atLogin) {
      restoringWallpaper = toggleWallpaper(true);
    } else if (readPref()) {
      win.show();
      restoringWallpaper = toggleWallpaper();
    } else {
      win.maximize();
      win.show();
    }
    if (updateReadyToken()) {
      // Older updaters started the portable launcher hidden. Explicitly show
      // the new interactive window and add a searchable, non-destructive link.
      if (!wallpaperOn) { win.show(); win.focus(); }
      ensureUpdatedPortableShortcut();
    }
    markUpdateReady();
    Promise.resolve(restoringWallpaper).then(() => dockTools?.restoreSavedTakeover()).catch(logWallpaperError);
  });

  win.on("close", () => detachSync());
  win.on("closed", () => {
    win = null;
    if (!applicationQuitting) app.quit();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.loadFile(path.join(__dirname, "web", "index.html"));
}

// The portable launcher unpacks ~600 MB into %TEMP% on every start and only removes it on a clean exit,
// so shutdowns and killed processes leave copies behind until the system drive fills up.
async function sweepPortableLeftovers() {
  if (!process.env.PORTABLE_EXECUTABLE_FILE) return;
  // Electron's fs opens any app.asar it touches and keeps the handle, which would block deleting it.
  const ofs = require("original-fs");
  const tmp = os.tmpdir();
  const exeName = path.basename(process.execPath);
  const mine = path.dirname(process.execPath).toLowerCase();
  const has = (...parts) => ofs.existsSync(path.join(...parts));
  // This launch's own staging folder is created just before we start; anything that recent is left alone.
  const cutoff = Date.now() - process.uptime() * 1000 - 5 * 60 * 1000;
  let entries = [];
  try { entries = await ofs.promises.readdir(tmp, { withFileTypes: true }); } catch (err) { return; }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(tmp, entry.name);
    if (mine.startsWith(dir.toLowerCase())) continue;
    const unpacked = has(dir, exeName) && has(dir, "resources", "app.asar");
    const staging = has(dir, "app-64.7z") && has(dir, "7z-out", exeName);
    if (!unpacked && !staging) continue;
    try {
      const st = await ofs.promises.stat(dir);
      if (Math.max(st.birthtimeMs, st.mtimeMs) > cutoff) continue;
    } catch (err) { continue; }
    if (unpacked) {
      // A running exe cannot be opened for writing, so this skips folders another live instance is using.
      try { ofs.closeSync(ofs.openSync(path.join(dir, exeName), "r+")); } catch (err) { continue; }
    }
    try { await ofs.promises.rm(dir, { recursive: true, force: true, maxRetries: 1 }); } catch (err) { /* ignore */ }
  }
}

async function diagnosticsModel() {
  let displays = [];
  try { displays = screen.getAllDisplays(); } catch (_) { /* Headless */ }
  let mode = "auto";
  try {
    if (win && !win.isDestroyed()) mode = await win.webContents.executeJavaScript("Pond.getPerformanceMode()");
  } catch (_) { /* 页面尚未就绪时保留默认档位 */ }
  const model = buildDiagnosticsModel({
    displays, wallpaperWindows, wallpaperOn,
    mode: typeof mode === "string" ? mode : "auto",
  });
  return { ...model, text: formatDiagnostics(model) };
}

function openDiagnosticsWindow() {
  if (diagnosticsWindow && !diagnosticsWindow.isDestroyed()) {
    diagnosticsWindow.show();
    diagnosticsWindow.focus();
    return;
  }
  const opts = { width: 720, height: 560, minWidth: 520, minHeight: 360,
    title: "塘里 · 运行诊断", backgroundColor: "#f7fbf8",
    webPreferences: { preload: path.join(__dirname, "diagnostics-preload.js"), contextIsolation: true, nodeIntegration: false } };
  try { opts.icon = appIcon(); } catch (_) {}
  diagnosticsWindow = new BrowserWindow(opts);
  diagnosticsWindow.once("closed", () => { diagnosticsWindow = null; });
  diagnosticsWindow.loadFile(path.join(__dirname, "web", "diagnostics.html")).catch(logWallpaperError);
}

ipcMain.handle("desktop:arrange-icons", () => arrangeDesktopIcons());
ipcMain.handle("desktop:restore-icons", () => restoreDesktopIconPositions());
ipcMain.handle("diagnostics:get", () => diagnosticsModel());
ipcMain.handle("diagnostics:open", () => { openDiagnosticsWindow(); return true; });
ipcMain.handle("diagnostics:close", () => {
  if (diagnosticsWindow && !diagnosticsWindow.isDestroyed()) diagnosticsWindow.close();
  return true;
});

ipcMain.handle("wallpaper:toggle", () => toggleWallpaper());
ipcMain.handle("wallpaper:state", () => ({ on: wallpaperOn }));
ipcMain.handle("update:check", () => { openUpdateCenter(); return true; });
ipcMain.handle("update-center:open", () => { openUpdateCenter(); return true; });
ipcMain.on("update-center:resize", resizeUpdateCenter);
ipcMain.handle("update-center:versions", async () => {
  try {
    const model = await buildUpdateCenterVersions();
    updateCenterModel = model;
    return model;
  } catch (error) {
    logWallpaperError(error);
    return { error: error.message || "检查更新失败" };
  }
});
ipcMain.handle("update-center:install", (_event, target) => installFromUpdateCenter(target));
// 原版基础升级走三方合并，与「安装原版 Setup.exe 覆盖」是不同入口，不会启用原版覆盖安装。
ipcMain.handle("update-center:upgrade-baseline", () => upgradeBaselineFromUpdateCenter());
ipcMain.handle("update-center:notes", (_event, url) => {
  const allowed = [RELEASE_NOTES_CONFIG.original.repository, RELEASE_NOTES_CONFIG.custom.repository];
  if (!allowed.some((repo) => String(url || "").startsWith(`${repo}/releases/`))) return false;
  shell.openExternal(url).catch(logWallpaperError);
  return true;
});
ipcMain.handle("update-center:close", () => { updateCenterWindow?.close(); return true; });
// Local builds show both the upstream baseline version and the auto-bumped
// local version in the pond settings panel.
ipcMain.handle("app:versions", () => {
  let local = "";
  try { local = require("./package.json").version || ""; } catch (_) {}
  // 与更新中心使用同一权威来源，避免设置面板与更新中心显示不一致。
  const upstream = resolveUpstreamBaseline(readUpstreamBaseline(), local);
  return { local, upstream };
});
ipcMain.handle("notice:settings:get", () => noticeSettingsView());
ipcMain.handle("notice:settings:set", (event, value) => {
  if (!fromPond(event)) return noticeSettingsView();
  return saveNoticeSettings(value);
});
ipcMain.handle("notice:settings:preview", (event) => {
  if (!fromPond(event)) return false;
  return !!publishNoticeMarquee("走马灯消息设置 · 定位试播预览（悬停文字可暂停）", "desktop", true);
});
// 点击走马灯消息 → 忽略本轮未读，立即停止持续提醒。
ipcMain.handle("notice:unread:ignore", (event, source) => {
  if (!fromPond(event)) return false;
  return !!ignoreUnreadReminder(String(source || ""));
});
ipcMain.handle("wechat:settings:get", () => publicWechatSettings(wechatSettings));
ipcMain.handle("wechat:settings:set", (event, value) => {
  if (!fromPond(event)) return publicWechatSettings(wechatSettings);
  return saveWechatSettings(value);
});

function reloadSettingsFromDisk() {
  noticeSettings = loadNoticeSettings();
  noticeEnabled = noticeSettings.enabled;
  wechatSettings = loadWechatSettings();
  for (const key of Object.keys(previewState)) delete previewState[key];
  Object.assign(previewState, readPreviewState());
  if (noticeEnabled) startNoticeWatcher(); else stopNoticeWatcher();
  syncWechatWatcher();
  reconcileUnreadReminders();
  refreshTrayMenu();
  broadcast("wallpaper:notice-settings", noticeSettingsView());
  broadcast("wallpaper:wechat-settings", publicWechatSettings(wechatSettings));
  broadcast("scene:preview-state", previewState);
}

ipcMain.handle("settings:export", async (event) => {
  if (!fromPond(event)) return { ok: false, error: "无权访问设置" };
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: "导出塘里设置",
    defaultPath: path.join(app.getPath("documents"), `tangli-settings-${new Date().toISOString().slice(0, 10)}.json`),
    filters: [{ name: "JSON 设置文件", extensions: ["json"] }],
  });
  if (canceled || !filePath) return { ok: false, canceled: true };
  try {
    const result = await exportSettings(app.getPath("userData"), app.getVersion());
    await fs.promises.writeFile(filePath, result.json, "utf8");
    return { ok: true, files: result.files };
  } catch (error) {
    logWallpaperError(error);
    return { ok: false, error: error.message || "导出失败" };
  }
});

ipcMain.handle("settings:import", async (event) => {
  if (!fromPond(event)) return { ok: false, error: "无权访问设置" };
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: "导入塘里设置", properties: ["openFile"],
    filters: [{ name: "JSON 设置文件", extensions: ["json"] }],
  });
  if (canceled || !filePaths || !filePaths.length) return { ok: false, canceled: true };
  try {
    const text = await fs.promises.readFile(filePaths[0], "utf8");
    const result = await importSettings(app.getPath("userData"), text);
    if (result.ok) reloadSettingsFromDisk();
    return result;
  } catch (error) {
    logWallpaperError(error);
    return { ok: false, error: error.message || "导入失败" };
  }
});
ipcMain.handle("wechat:settings:preview", (event) => {
  if (!fromPond(event)) return false;
  return !!publishNoticeMarquee("微信有新消息 · 走马灯提醒测试", "wechat", true);
});
ipcMain.handle("music:state", () => musicState);
ipcMain.handle("music:rhythm-enabled", (event, enabled) => {
  if (!fromPond(event)) return rhythmEnabled;
  rhythmEnabled = !!enabled;
  if (rhythmEnabled) {
    startMusicWatcher();
    void startRhythmCapture();
  } else stopMusicWatcher();
  return rhythmEnabled;
});
ipcMain.handle("scene:preview-state", () => ({ ...previewState }));
function updateDockTime() {
  const preview = timePreviews.find(([id]) => id === previewState.time);
  dockTools?.updateHour(preview?.[2] ?? pondHour);
}

function fromPond(event) {
  return event.senderFrame?.frameTreeNodeId === event.sender.mainFrame.frameTreeNodeId &&
    (win?.webContents.id === event.sender.id || [...wallpaperWindows.values()].some((entry) =>
      !entry.window.isDestroyed() && entry.window.webContents.id === event.sender.id));
}

require("./fish-gift-window").register(fromPond, () => wallpaperOn);

ipcMain.handle("wallpaper:dock-glass", (event) => {
  if (!fromPond(event) || !dockGlassLayout) return null;
  const entry = wallpaperWindows.get(dockGlassLayout.displayId);
  return entry && !entry.window.isDestroyed() && entry.window.webContents === event.sender ? dockGlassFor(entry) : null;
});

ipcMain.on("scene:hour", (event, hour) => {
  if (event.sender.id !== win?.webContents.id || !fromPond(event) || !Number.isInteger(hour) || hour < 0 || hour > 24) return;
  pondHour = hour % 24;
  updateDockTime();
});
let journalEditor, finishJournalEntry;
ipcMain.on("desktop-tools:open", (event, action) => {
  if (!fromPond(event)) return;
  if (action === "dock") dockTools?.showSettings();
  if (action === "search") dockTools?.showSearch();
});
ipcMain.handle("journal:edit", (event) => {
  if (!fromPond(event)) return null;
  if (journalEditor && !journalEditor.isDestroyed()) { journalEditor.show(); journalEditor.focus(); return null; }
  return new Promise((resolve) => {
    const owner = event.sender;
    journalEditor = new BrowserWindow({ width: 400, height: 152, useContentSize: true, show: false,
      resizable: false, autoHideMenuBar: true, backgroundColor: "#f6f4ef",
      webPreferences: { preload: path.join(__dirname, "journal-editor-preload.js"), sandbox: true, contextIsolation: true, nodeIntegration: false } });
    finishJournalEntry = resolve;
    const close = () => journalEditor?.close();
    owner.once("destroyed", close);
    journalEditor.once("ready-to-show", () => { journalEditor?.show(); });
    journalEditor.once("closed", () => { owner.removeListener("destroyed", close); journalEditor = finishJournalEntry = null; resolve(null); });
    journalEditor.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    journalEditor.webContents.on("will-navigate", (e) => e.preventDefault());
    journalEditor.loadFile(path.join(__dirname, "web", "journal-entry.html")).catch((error) => { logWallpaperError(error); close(); });
  });
});
ipcMain.handle("journal:submit", (event, text) => {
  if (event.sender !== journalEditor?.webContents || event.senderFrame?.frameTreeNodeId !== event.sender.mainFrame.frameTreeNodeId) return;
  if (typeof text === "string" && text.trim()) {
    finishJournalEntry(text.trim().slice(0, 120));
    journalEditor.close();
  }
});

// 桌面平铺时键盘焦点留在 Explorer，文字输入框改由这个小窗口承载。
let textEditor, finishTextEdit;
ipcMain.handle("desktop-tools:prompt", (event, options) => {
  if (!fromPond(event)) return null;
  const data = {
    title: String((options && options.title) || "输入内容"),
    value: String((options && options.value) || ""),
    maxLength: Math.max(1, Math.min(200, Number(options && options.maxLength) || 120)),
  };
  if (textEditor && !textEditor.isDestroyed()) {
    const done = finishTextEdit;
    finishTextEdit = null;
    textEditor.destroy();
    textEditor = null;
    if (done) done(null);
  }
  return new Promise((resolve) => {
    const owner = event.sender;
    finishTextEdit = resolve;
    const editor = new BrowserWindow({ width: 420, height: 168, useContentSize: true, show: false,
      resizable: false, autoHideMenuBar: true, backgroundColor: "#f6f4ef",
      webPreferences: { preload: path.join(__dirname, "text-editor-preload.js"), sandbox: true,
        contextIsolation: true, nodeIntegration: false } });
    textEditor = editor;
    const close = () => editor.close();
    owner.once("destroyed", close);
    editor.once("ready-to-show", () => { editor.show(); editor.focus(); });
    editor.once("closed", () => {
      owner.removeListener("destroyed", close);
      if (textEditor === editor) textEditor = null;
      if (finishTextEdit) { const done = finishTextEdit; finishTextEdit = null; done(null); }
    });
    editor.webContents.once("did-finish-load", () => editor.webContents.send("text-editor:init", data));
    editor.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    editor.webContents.on("will-navigate", (e) => e.preventDefault());
    editor.loadFile(path.join(__dirname, "web", "text-editor.html")).catch((error) => { logWallpaperError(error); close(); });
  });
});
ipcMain.handle("text-editor:submit", (event, text) => {
  if (event.sender !== textEditor?.webContents || !finishTextEdit) return;
  const editor = textEditor;
  const done = finishTextEdit;
  finishTextEdit = null;
  done(String(text == null ? "" : text).slice(0, 200));
  editor.close();
});
ipcMain.handle("text-editor:cancel", (event) => {
  if (event.sender !== textEditor?.webContents || !finishTextEdit) return;
  const editor = textEditor;
  const done = finishTextEdit;
  finishTextEdit = null;
  done(null);
  editor.close();
});
ipcMain.on("scene:preview", (event, key, value) => {
  if (!fromPond(event) || !Object.hasOwn(previewChoices, key) || !previewChoices[key].includes(value) || previewState[key] === value) return;
  previewState[key] = value;
  try {
    fs.writeFileSync(previewPath + ".tmp", JSON.stringify(previewState), "utf8");
    fs.renameSync(previewPath + ".tmp", previewPath);
  } catch (error) { logWallpaperError(error); }
  broadcast("scene:preview", { key, value });
  if (key === "time") updateDockTime();
});

// A focused Dock/settings window receives its own keyboard events. Listen on
// every Tangli window without reserving other programs' F11 in windowed mode.
app.on("browser-window-created", (_event, window) => {
  window.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || (input.key !== "F11" && input.code !== "F11") ||
        input.control || input.alt || input.shift || input.meta) return;
    event.preventDefault();
    if (!input.isAutoRepeat) toggleWallpaper();
  });
});

app.whenReady().then(() => {
  // 将打包后的 PNG/JPG 请求重定向到 WebP 资产；原图缺失或清单不存在时保持原路径。
  installWebImageInterceptor(protocol, path.join(__dirname, "web"), loadImageManifest(path.join(__dirname, "web")));
  Menu.setApplicationMenu(null);
  appShortcuts = createShortcutRegistrar(globalShortcut, {
    toggleDesktop: () => { if (wallpaperOn) toggleWallpaper(); else if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } },
    openUpdateCenter: () => openUpdateCenter(),
  }, logWallpaperError);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === "geolocation");
  });
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...details.responseHeaders };
    const url = details.url || "";
    if (url.startsWith("https://api.open-meteo.com/") || url.startsWith("https://geocoding-api.open-meteo.com/") || url.startsWith("https://ipwho.is/")) {
      headers["access-control-allow-origin"] = ["*"];
    }
    callback({ responseHeaders: headers });
  });
  if (process.platform === "win32") {
    dockTools = createDock({
      refreshTray: refreshTrayMenu,
      toggleDesktop: showDockDesktop,
      updateGlassLayout: (layout) => { dockGlassLayout = layout; syncDockGlass(); },
      log: (error) => {
        try { fs.appendFileSync(path.join(app.getPath("userData"), "dock-error.log"), new Date().toISOString() + " " + String(error.stack || error) + "\n"); }
        catch { /* Keep the pond available if the error log cannot be written. */ }
      },
    });
    dockTools.start();
    updateDockTime();
  }
  ensureTray();
  screen.on("display-added", scheduleDisplayRefresh);
  screen.on("display-removed", scheduleDisplayRefresh);
  screen.on("display-metrics-changed", scheduleDisplayRefresh);
  trayMonitor = setInterval(ensureTray, 30000);
  createWindow();
  if (app.isPackaged && !localPreview) {
    updateStartupTimer = setTimeout(() => checkUpdates(false), 20000);
    updateInterval = setInterval(() => checkUpdates(false), 6 * 60 * 60 * 1000);
  }
  setTimeout(() => { sweepPortableLeftovers().catch(() => {}); }, 8000);
  startUnreadExpiry();
  setTimeout(() => { startNoticeWatcher(); syncWechatWatcher(); }, 3000);
});


app.on("before-quit", () => {
  applicationQuitting = true;
  if (diagnosticsWindow && !diagnosticsWindow.isDestroyed()) diagnosticsWindow.close();
  appShortcuts?.unregister();
  dockTools?.shutdown();
  if (updateStartupTimer) clearTimeout(updateStartupTimer);
  if (updateInterval) clearInterval(updateInterval);
  if (trayMonitor) clearInterval(trayMonitor);
  if (unreadExpireTimer) clearInterval(unreadExpireTimer);
  stopMusicWatcher();
  stopNoticeWatcher();
  stopWechatWatcher();
  stopWechatTrayWatcher();
  unregisterWallpaperHotkey();
  detachSync();
});

app.on("will-quit", () => {
  destroyTray();
});

app.on("window-all-closed", () => app.quit());
