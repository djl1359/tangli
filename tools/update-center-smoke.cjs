// Electron integration smoke test for the update-center window and its IPC.
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "update-center-smoke-profile");
const result = path.join(root, "dist", "update-center-smoke.json");
fs.mkdirSync(profile, { recursive: true });
electron.app.setPath("appData", profile);
const entry = path.join(root, "main.js");
const instrument = `
app.whenReady().then(() => {
  win.show = () => {}; win.showInactive = () => {}; win.focus = () => {};
  setTimeout(async () => {
    try {
      runPs = async () => "OK detached=1";
      startDeskInput = () => {}; stopDeskInput = () => {};
      registerWallpaperHotkey = () => {}; unregisterWallpaperHotkey = () => {};
      balloon = () => {}; writePref = () => {};

      // 固定版本查询结果，避免烟测依赖网络。
      fetchReleaseInfo = async (repo) => {
        if (repo.indexOf('djl1359') >= 0) return { version: '1.4.13', assets: [] };
        return { version: '1.4.1', assets: [] };
      };

      const model = await buildUpdateCenterVersions();
      const opened = [];
      shell.openExternal = async (url) => { opened.push(url); };

      // 构造一个真实 BrowserWindow 加载更新中心页面。
      openUpdateCenter();
      await new Promise((resolve, reject) => {
        const wc = updateCenterWindow.webContents;
        wc.once('did-finish-load', resolve);
        wc.once('did-fail-load', (e, code, desc) => reject(new Error(desc)));
      });
      // 等首帧渲染 + ResizeObserver/IPC 把窗口尺寸同步到卡片外形。
      await new Promise((r) => setTimeout(r, 350));
      const rendered = await updateCenterWindow.webContents.executeJavaScript('document.querySelectorAll("#versions .row").length');
      const labels = await updateCenterWindow.webContents.executeJavaScript(
        'Array.from(document.querySelectorAll("#versions .row .label")).map(n=>n.textContent)');
      const headline = await updateCenterWindow.webContents.executeJavaScript('document.getElementById("headline").textContent');
      const originalTag = await updateCenterWindow.webContents.executeJavaScript(
        'document.querySelectorAll("#versions .row .ref-tag").length');

      // 无边框窗口：内容区与窗口高度几乎一致；自绘标题区可拖动、关闭按钮不可拖动。
      const winBounds = updateCenterWindow.getBounds();
      const contentBounds = updateCenterWindow.getContentBounds();
      const frameDelta = winBounds.height - contentBounds.height;
      const winTitle = updateCenterWindow.getTitle();
      const dragRegion = await updateCenterWindow.webContents.executeJavaScript(
        'getComputedStyle(document.querySelector(".head")).getPropertyValue("-webkit-app-region").trim()');
      const closeRegion = await updateCenterWindow.webContents.executeJavaScript(
        'getComputedStyle(document.querySelector("#btn-close")).getPropertyValue("-webkit-app-region").trim()');

      // 只显示中间的圆角矩形：窗口透明、页面无渐变底、窗口尺寸贴合卡片。
      const shape = await updateCenterWindow.webContents.executeJavaScript(
        '(function(){var c=document.querySelector(".card"),r=c.getBoundingClientRect(),' +
        'cs=getComputedStyle(c),bs=getComputedStyle(document.body);return {' +
        'cardW:Math.round(r.width),cardH:Math.round(r.height),radius:cs.borderRadius,' +
        'bodyImage:bs.backgroundImage,bodyColor:bs.backgroundColor,' +
        'bodyPadding:bs.paddingLeft};})()');
      const winBg = typeof updateCenterWindow.getBackgroundColor === 'function'
        ? String(updateCenterWindow.getBackgroundColor()) : '';
      // 透明窗口实际像素：四角应完全透明，卡片中心应不透明。
      const snap = await updateCenterWindow.webContents.capturePage();
      const px = snap.toBitmap();
      const snapSize = snap.getSize();
      const cornerAlpha = px[3];
      const midAlpha = px[(Math.floor(snapSize.height / 2) * snapSize.width
        + Math.floor(snapSize.width / 2)) * 4 + 3];
      const winW = winBounds.width, winH = winBounds.height;

      // 内容变化后窗口应跟着卡片长高（ResizeObserver -> resize IPC -> 保持中心 setBounds）。
      const centerBefore = { x: winBounds.x + winW / 2, y: winBounds.y + winH / 2 };
      await updateCenterWindow.webContents.executeJavaScript(
        'document.getElementById("progress-wrap").classList.remove("hidden")');
      await new Promise((r) => setTimeout(r, 450));
      const grown = updateCenterWindow.getBounds();
      const grownCardH = await updateCenterWindow.webContents.executeJavaScript(
        'Math.round(document.querySelector(".card").getBoundingClientRect().height)');
      const centerAfter = { x: grown.x + grown.width / 2, y: grown.y + grown.height / 2 };

      // 网络不可用场景：最新版不得拿本地版本号冒充，完整说明仍分别打开最新版说明。
      fetchReleaseInfo = async () => { throw new Error('offline'); };
      const offline = await buildUpdateCenterVersions();
      const offlineNotes = offline.buttons.map(b => b.url);
      const offlineValues = offline.rows.map(r => r.value);

      const expected = {
        frameDelta, winTitle, dragRegion, closeRegion, offlineValues, offlineNotes,
        shape, winBg, cornerAlpha, midAlpha, winW, winH,
        grown: { w: grown.width, h: grown.height }, grownCardH,
        centerBefore, centerAfter,
        offlineWarnings: offline.warnings,
        upToDate: model.upToDate,
        rows: model.rows.map(r => [r.label, r.value, r.clickable]),
        title: model.title,
        renderedRows: rendered,
        labels,
        headline,
        originalInstallDisabled: model.originalInstallDisabled,
        originalTargetExists: Object.prototype.hasOwnProperty.call(model.installTargets, 'original'),
        originalReferenceTags: originalTag,
      };
      const checks = {
        rendered: rendered === 4,
        labels: JSON.stringify(labels) === JSON.stringify(['当前版本（定制版）：','当前最新版本（定制版）：','当前原版版本：','原版最新版本：']),
        headline: headline === '当前已是最新版本',
        clickable: model.rows[1].clickable === false && model.rows[3].clickable === false && model.rows[3].target === null && model.rows[3].referenceOnly === true,
        original: model.originalInstallDisabled === true && Object.prototype.hasOwnProperty.call(model.installTargets, 'original') === false && originalTag === 1 && model.buttons.length === 2,
        frame: frameDelta <= 2,
        shape: shape.bodyImage === 'none' && shape.bodyColor === 'rgba(0, 0, 0, 0)' && shape.radius.indexOf('18px') === 0 && shape.bodyPadding === '20px',
        alpha: cornerAlpha <= 8 && midAlpha > 200,
        fitW: winW - shape.cardW >= 20 && winW - shape.cardW <= 60,
        fitH: winH - shape.cardH >= 20 && winH - shape.cardH <= 60,
        grow: grown.height - winH >= 20,
        growFit: grown.height - grownCardH >= 20 && grown.height - grownCardH <= 60,
        center: Math.abs(centerAfter.x - centerBefore.x) <= 2 && Math.abs(centerAfter.y - centerBefore.y) <= 2,
        title: winTitle === '塘里 · 检查更新',
        region: dragRegion === 'drag' && closeRegion === 'no-drag',
        offline: offlineValues[1] === '—' && offlineValues[3] === '—' && offlineValues[0] === model.versions.custom && offline.warnings.length === 2,
        notes: offlineNotes[0] === 'https://github.com/devin2255/tangli/releases/latest' && offlineNotes[1] === 'https://github.com/djl1359/tangli/releases/latest',
      };
      const pass = Object.values(checks).every(Boolean) && rendered === 4 &&
        JSON.stringify(labels) === JSON.stringify(['当前版本（定制版）：','当前最新版本（定制版）：','当前原版版本：','原版最新版本：']) &&
        headline === '当前已是最新版本' &&
        model.rows[1].clickable === false &&
        model.rows[3].clickable === false && model.rows[3].target === null &&
        model.rows[3].referenceOnly === true &&
        model.originalInstallDisabled === true &&
        Object.prototype.hasOwnProperty.call(model.installTargets, 'original') === false &&
        originalTag === 1 &&
        model.buttons.length === 2 &&
        frameDelta <= 2 &&
        shape.bodyImage === 'none' &&
        shape.bodyColor === 'rgba(0, 0, 0, 0)' &&
        shape.radius.indexOf('18px') === 0 &&
        shape.bodyPadding === '20px' &&
        cornerAlpha <= 8 && midAlpha > 200 &&
        winW - shape.cardW >= 20 && winW - shape.cardW <= 60 &&
        winH - shape.cardH >= 20 && winH - shape.cardH <= 60 &&
        grown.height - winH >= 20 &&
        grown.height - grownCardH >= 20 && grown.height - grownCardH <= 60 &&
        Math.abs(centerAfter.x - centerBefore.x) <= 2 &&
        Math.abs(centerAfter.y - centerBefore.y) <= 2 &&
        winTitle === '塘里 · 检查更新' &&
        dragRegion === 'drag' && closeRegion === 'no-drag' &&
        offlineValues[1] === '—' && offlineValues[3] === '—' &&
        offlineValues[0] === model.versions.custom &&
        offline.warnings.length === 2 &&
        offlineNotes[0] === 'https://github.com/devin2255/tangli/releases/latest' &&
        offlineNotes[1] === 'https://github.com/djl1359/tangli/releases/latest';
      if (!pass) throw new Error('update-center mismatch: ' + JSON.stringify({ expected, checks }));
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: true, expected }, null, 2));
      app.quit();
    } catch (error) {
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: false, error: String(error.stack || error) }));
      app.exit(1);
    }
  }, 2400);
});`;
const target = new Module(entry, module);
target.filename = entry;
target.paths = Module._nodeModulePaths(root);
target._compile(fs.readFileSync(entry, "utf8") + instrument, entry);
