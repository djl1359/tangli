"use strict";
// Electron 端到端烟测：池塘设置 → 外观 → 「池底显示内容」控件联动。
// 断言：三行各有开关与常用格式下拉；改动写入 localStorage；恢复默认生效。
// Usage: env -u ELECTRON_RUN_AS_NODE node_modules/electron/dist/electron.exe tools/clock-settings-smoke.cjs
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "clock-settings-smoke-profile");
const result = path.join(root, "dist", "clock-settings-smoke.json");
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
      noticeEnabled = false; stopNoticeWatcher();
      await new Promise((resolve) => {
        if (win.webContents.isLoading()) win.webContents.once('did-finish-load', resolve);
        else resolve();
      });
      const probe = (code) => win.webContents.executeJavaScript(code);
      const initial = await probe(\`(() => {
        document.getElementById('btn-fish').click();
        const ids = ['clock-date-enabled','clock-date-format','clock-time-enabled','clock-time-format',
                     'clock-lunar-enabled','clock-lunar-format','clock-display-reset','clock-display-status'];
        const exists = ids.every((id) => !!document.getElementById(id));
        const opts = (id) => document.getElementById(id).options.length;
        return { exists, dateOptions: opts('clock-date-format'), timeOptions: opts('clock-time-format'),
          lunarOptions: opts('clock-lunar-format'),
          defaults: [document.getElementById('clock-date-enabled').checked,
                     document.getElementById('clock-time-enabled').checked,
                     document.getElementById('clock-lunar-enabled').checked],
          formats: [document.getElementById('clock-date-format').value,
                    document.getElementById('clock-time-format').value,
                    document.getElementById('clock-lunar-format').value],
          panes: [...document.querySelectorAll('[data-fish-pane]')].map((p) => p.dataset.fishPane),
        };
      })()\`);
      const edited = await probe(\`(() => {
        const toggle = document.getElementById('clock-lunar-enabled');
        toggle.checked = false;
        toggle.dispatchEvent(new Event('change', { bubbles: true }));
        const select = document.getElementById('clock-date-format');
        select.value = 'iso';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        return { stored: JSON.parse(localStorage.getItem('bitan.clock.display') || 'null'),
          lunarDisabled: document.getElementById('clock-lunar-format').disabled,
          renderedToggle: document.getElementById('clock-lunar-enabled').checked,
          status: document.getElementById('clock-display-status').textContent };
      })()\`);
      const reset = await probe(\`(() => {
        document.getElementById('clock-display-reset').click();
        return { stored: JSON.parse(localStorage.getItem('bitan.clock.display') || 'null'),
          defaults: [document.getElementById('clock-date-enabled').checked,
                     document.getElementById('clock-time-enabled').checked,
                     document.getElementById('clock-lunar-enabled').checked],
          formats: [document.getElementById('clock-date-format').value,
                    document.getElementById('clock-time-format').value,
                    document.getElementById('clock-lunar-format').value],
          status: document.getElementById('clock-display-status').textContent };
      })()\`);
      const checks = {
        controls: initial.exists,
        optionCounts: initial.dateOptions === 7 && initial.timeOptions === 6 && initial.lunarOptions === 5,
        defaults: initial.defaults.every(Boolean) &&
          JSON.stringify(initial.formats) === JSON.stringify(['cn-week','hms','lunar']),
        toggleStored: edited.stored && edited.stored.lunarEnabled === false && edited.stored.dateFormat === 'iso',
        toggleRender: edited.lunarDisabled === true && edited.renderedToggle === false && edited.status === '已应用',
        resetStored: reset.stored === null,
        resetRender: reset.defaults.every(Boolean) &&
          JSON.stringify(reset.formats) === JSON.stringify(['cn-week','hms','lunar']) &&
          reset.status === '已恢复默认',
      };
      const failed = Object.keys(checks).filter((key) => !checks[key]);
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: failed.length === 0, checks, failed, initial, edited, reset }, null, 2));
      if (failed.length) console.error('池底显示设置断言失败：' + failed.join(', '));
      else console.log('池底显示设置控件联动正常');
      app.quit();
      if (failed.length) app.exit(1);
    } catch (error) {
      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({ ok: false, error: String(error.stack || error) }, null, 2));
      console.error(error.message);
      app.exit(1);
    }
  }, 2400);
});`;
const target = new Module(entry, module);
target.filename = entry;
target.paths = Module._nodeModulePaths(root);
target._compile(fs.readFileSync(entry, "utf8") + instrument, entry);
