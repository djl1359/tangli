"use strict";
// Electron 端到端烟测：池塘设置选项卡布局——三个 pane 内容在可视区内，无纵向/横向滚动条。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "fish-tabs-layout-profile");
const result = path.join(root, "dist", "fish-tabs-layout-smoke.json");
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
      noticeEnabled = false; stopNoticeWatcher(); stopWechatWatcher();
      await new Promise((resolve) => {
        if (win.webContents.isLoading()) win.webContents.once('did-finish-load', resolve);
        else resolve();
      });

      // Use CDP to set a viewport large enough for a desktop panel.
      const dbg = win.webContents.debugger;
      dbg.attach();
      await dbg.sendCommand('Emulation.setDeviceMetricsOverride',
        { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

      const measure = \`(() => {
        const ov = document.getElementById('overlay-fish');
        ov.classList.remove('hidden');
        const box = document.getElementById('fish-counts');
        if (!box.children.length) {
          const names = ['锦鲤','金鱼','孔雀鱼','斗鱼','斑马鱼'];
          for (const n of names) {
            const row = document.createElement('div'); row.className='fish-row';
            row.innerHTML = '<div class="fish-portrait"></div><div><div class="fish-name">'+n+'</div><div class="fish-detail">温和 · 群游</div></div><div class="fish-stepper"><button>−</button><input type="number" value="3"><button>+</button></div>';
            box.appendChild(row);
          }
        }
        const panel = ov.querySelector('.panel-fish');
        const tabs = [...document.querySelectorAll('[data-fish-tab]')];
        const panes = [...document.querySelectorAll('[data-fish-pane]')];
        const out = { panel: {}, panes: {} };
        const pr = panel.getBoundingClientRect();
        out.panel = { w: Math.round(pr.width), h: Math.round(pr.height),
          overflowX: panel.scrollWidth > panel.clientWidth + 1, overflowY: panel.scrollHeight > panel.clientHeight + 1 };
        for (const p of panes) {
          const key = p.dataset.fishPane;
          tabs.find(t => t.dataset.fishTab === key).click();
          const lastVisible = p.scrollHeight <= p.clientHeight + 1;
          const noHScroll = p.scrollWidth <= p.clientWidth + 1;
          out.panes[key] = { scrollH: p.scrollHeight, clientH: p.clientHeight,
            scrollW: p.scrollWidth, clientW: p.clientWidth, noVScroll: lastVisible, noHScroll };
        }
        return out;
      })()\`;
      const layout = await win.webContents.executeJavaScript(measure);
      await dbg.sendCommand('Emulation.clearDeviceMetricsOverride');
      dbg.detach();

      const pass = layout.panel.overflowX === false && layout.panel.overflowY === false &&
        ['pond','look','notice'].every(k => layout.panes[k] && layout.panes[k].noVScroll && layout.panes[k].noHScroll);
      const expected = { layout };
      if (!pass) throw new Error('tabs layout has scrollbars: ' + JSON.stringify(expected));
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
