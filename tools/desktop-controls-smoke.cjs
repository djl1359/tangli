"use strict";
// Electron 端到端烟测：平铺模式下原生表单控件由适配层接管。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "desktop-controls-smoke-profile");
const result = path.join(root, "dist", "desktop-controls-smoke.json");
fs.mkdirSync(profile, { recursive: true });
electron.app.setPath("appData", profile);

const entry = path.join(root, "main.js");
const instrument = `
app.whenReady().then(() => {
  win.show = () => {}; win.showInactive = () => {}; win.focus = () => {};
  let rendererLog = "";
  win.webContents.on('console-message', (_event, _level, message) => { rendererLog += message + "\\n"; });
  setTimeout(async () => {
    try {
      runPs = async () => "OK detached=1";
      startDeskInput = () => {}; stopDeskInput = () => {};
      registerWallpaperHotkey = () => {}; unregisterWallpaperHotkey = () => {};
      balloon = () => {}; writePref = () => {};
      noticeEnabled = false; stopNoticeWatcher();

      await new Promise((resolve) => {
        if (win.webContents.isLoading()) win.webContents.once('did-finish-load', resolve);
        else resolve();
      });

      const controls = await win.webContents.executeJavaScript(\`(() => {
        try {
        document.body.classList.add('wallpaper-mode');
        document.getElementById('overlay-fish').classList.remove('hidden');
        const click = (el, extra) => el.dispatchEvent(new MouseEvent('click',
          Object.assign({ bubbles: true, cancelable: true, composed: true }, extra || {})));
        const events = [];

        const select = document.getElementById('notice-speed');
        select.addEventListener('change', () => events.push('select:' + select.value));
        click(select);
        const popupOpen = !!document.querySelector('.desktop-option-popup');
        const options = [...document.querySelectorAll('.desktop-option')];
        const different = options.find((item) => item.textContent !== select.options[select.selectedIndex].textContent);
        const picked = different || options[0];
        const expectedLabel = picked.textContent;
        click(picked);
        const selectValue = select.value;
        const selectLabel = select.options[select.selectedIndex].textContent;
        const popupClosed = !document.querySelector('.desktop-option-popup');

        const range = document.getElementById('fish-size');
        const before = range.value;
        const r = range.getBoundingClientRect();
        range.addEventListener('input', () => events.push('range:' + range.value));
        range.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true,
          clientX: r.left + r.width * 0.75, clientY: r.top + r.height / 2 }));
        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true,
          clientX: r.left + r.width * 0.9, clientY: r.top + r.height / 2 }));
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        const after = range.value;

        const toggle = document.getElementById('clock-date-enabled');
        const checkedBefore = toggle.checked;
        let toggleChanged = false;
        toggle.addEventListener('change', () => { toggleChanged = true; });
        click(toggle);
        const toggleWorked = toggle.checked !== checkedBefore && toggleChanged;

        const color = document.getElementById('journal-skin-color');
        click(color);
        const colorPopup = !!document.querySelector('.desktop-color-popup');
        const swatch = document.querySelector('.desktop-color-option');
        if (swatch) click(swatch);
        const colorValue = color.value;
        const colorClosed = !document.querySelector('.desktop-color-popup');

        window.__promptResult = 'pending';
        window.desktopTools.prompt({ title: '城市名称', value: '旧值', maxLength: 20 })
          .then((value) => { window.__promptResult = value; });
        return { popupOpen, popupClosed, selectValue, selectLabel, expectedLabel,
          before, after, toggleWorked, colorPopup, colorClosed, colorValue, events,
          optionLabels: options.map((item) => item.textContent),
          currentLabel: select.options[select.selectedIndex] && select.options[select.selectedIndex].textContent,
          state: window.desktopControls.state() };
        } catch (error) { return { error: String(error.stack || error) }; }
      })()\`);

      if (controls.error) throw new Error(controls.error);
      await new Promise((resolve) => setTimeout(resolve, 700));
      if (textEditor && !textEditor.isDestroyed()) {
        await Promise.race([
          textEditor.webContents.executeJavaScript('window.textEditor && window.textEditor.submit("杭州")').catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 500)),
        ]);
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
      const promptResult = await win.webContents.executeJavaScript('window.__promptResult');

      const pass = controls.popupOpen === true && controls.popupClosed === true &&
        controls.selectLabel === controls.expectedLabel && controls.events.includes('select:' + controls.selectValue) &&
        controls.before !== controls.after && controls.events.some((item) => item.startsWith('range:')) &&
        controls.toggleWorked === true &&
        controls.colorPopup === true && controls.colorClosed === true && !!controls.colorValue &&
        controls.state.popup === false && promptResult === '杭州';
      const expected = { controls, promptResult };
      if (!pass) throw new Error('desktop controls mismatch: ' + JSON.stringify(expected));
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: true, expected }, null, 2));
      app.quit();
    } catch (error) {
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: false, error: String(error.stack || error), rendererLog }));
      app.exit(1);
    }
  }, 2400);
});`;
const target = new Module(entry, module);
target.filename = entry;
target.paths = Module._nodeModulePaths(root);
target._compile(fs.readFileSync(entry, "utf8") + instrument, entry);
