"use strict";
// Electron 端到端烟测：池塘设置面板布局优化。
// 断言：每个选项卡的两列卡片式分区等高、无纵向滚动、版本信息与关键控件均在可视区内；
// 窄屏(<760px)自动回退为单列堆叠且不丢失任何控件。
// 面板采用选项卡，需逐页激活后测量，否则隐藏页的控件尺寸恒为 0。
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "fish-settings-layout-profile");
const result = path.join(root, "dist", "fish-settings-layout-smoke.json");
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

      const measure = \`(() => {
        const ov = document.getElementById('overlay-fish');
        ov.classList.remove('hidden');
        const box = document.getElementById('fish-counts');
        if (!box.children.length) {
          const names = ['锦鲤','金鱼','孔雀鱼','斗鱼','斑马鱼','神仙鱼','灯鱼'];
          for (const n of names) {
            const row = document.createElement('div'); row.className='fish-row';
            row.innerHTML = '<div class="fish-portrait"></div><div><div class="fish-name">'+n+'</div><div class="fish-detail">温和 · 群游</div></div><div class="fish-stepper"><button>−</button><input type="number" value="3"><button>+</button></div>';
            box.appendChild(row);
          }
        }
        const body = ov.querySelector('.fish-settings-body');
        const panel = ov.querySelector('.panel-fish');
        const footer = ov.querySelector('.fish-settings-footer');
        const r = (el) => { const x = el.getBoundingClientRect(); return { x: Math.round(x.x), y: Math.round(x.y), w: Math.round(x.width), h: Math.round(x.height), bottom: Math.round(x.bottom) }; };
        const keyIds = ['fish-counts','fish-size','fish-save','journal-skin-swatches','journal-skin-opacity',
                        'journal-skin-reset','clock-skin-font','clock-skin-opacity','version-upstream','version-local',
                        'performance-mode','music-rhythm','fish-info','beauty-style-setting',
                        'clock-date-enabled','clock-date-format','clock-time-enabled','clock-time-format',
                        'clock-lunar-enabled','clock-lunar-format','clock-display-reset'];
        const ids = {};
        for (const id of keyIds) ids[id] = !!document.getElementById(id);
        // 条件显示或位于 footer 的控件不参与「可视区内」判定，另由存在性与 footer 断言覆盖。
        const pondIds = ['fish-counts','fish-size','version-upstream','version-local','performance-mode','music-rhythm','fish-info'];
        const lookIds = ['journal-skin-swatches','journal-skin-opacity','journal-skin-reset',
                         'clock-skin-font','clock-skin-opacity',
                         'clock-date-enabled','clock-date-format','clock-time-enabled','clock-time-format',
                         'clock-lunar-enabled','clock-lunar-format','clock-display-reset'];
        const snap = (tab, visibleIds) => {
          document.querySelector('[data-fish-tab="' + tab + '"]').click();
          const grid = ov.querySelector('.fish-pane.active .fish-pane-grid');
          const br = r(body), pr = r(panel);
          const inBody = (el) => { const x = el.getBoundingClientRect(); return x.top >= br.y - 2 && x.bottom <= br.bottom + 2; };
          const inPanel = (el) => { const x = el.getBoundingClientRect(); return x.width > 0 && x.top >= pr.y - 2 && x.bottom <= pr.bottom + 2; };
          const style = (el) => ({ background: getComputedStyle(el).backgroundColor, radius: getComputedStyle(el).borderTopLeftRadius });
          const a = ov.querySelector('.fish-col-a'), b = ov.querySelector('.fish-col-b');
          return {
            pane: tab,
            viewport: { w: innerWidth, h: innerHeight },
            panel: pr,
            body: { ...br, clientH: body.clientHeight, scrollH: body.scrollHeight,
                    gridCols: grid ? getComputedStyle(grid).gridTemplateColumns : 'none',
                    overflowY: getComputedStyle(body).overflowY },
            colA: a ? { ...r(a), ...style(a) } : null,
            colB: b ? { ...r(b), ...style(b) } : null,
            versionInBody: inBody(ov.querySelector('.version-info')),
            footerInViewport: r(footer).bottom <= innerHeight,
            keyVisible: visibleIds.every((id) => { const el = document.getElementById(id); return el && inPanel(el); }),
          };
        };
        return { pond: snap('pond', pondIds), look: snap('look', lookIds), ids };
      })()\`;

      const wide = await win.webContents.executeJavaScript(measure);
      // 用 CDP 覆盖设备指标触发 @media (min-width:760px)，避免改动被桌面附着逻辑锁定的窗口尺寸
      win.webContents.debugger.attach('1.3');
      await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride',
        { width: 700, height: 900, deviceScaleFactor: 1, mobile: false });
      await new Promise((r) => setTimeout(r, 500));
      const narrow = await win.webContents.executeJavaScript(measure);
      await win.webContents.debugger.sendCommand('Emulation.clearDeviceMetricsOverride');
      win.webContents.debugger.detach();

      const allIds = Object.values(wide.ids).every(Boolean) && Object.values(narrow.ids).every(Boolean);
      const cols = (snap) => snap.body.gridCols.split(' ').filter(Boolean).length;
      const pass =
        wide.pond.body.scrollH <= wide.pond.body.clientH + 1 &&
        cols(wide.pond) === 2 && cols(wide.look) === 2 &&
        wide.pond.colA.h === wide.pond.colB.h &&
        wide.pond.colA.radius !== '0px' && wide.pond.colA.background !== 'rgba(0, 0, 0, 0)' &&
        wide.pond.versionInBody &&
        [wide.pond, wide.look, narrow.pond, narrow.look].every((snap) => snap.footerInViewport) &&
        wide.pond.keyVisible && wide.look.keyVisible &&
        cols(narrow.pond) === 1 && cols(narrow.look) === 1 &&
        allIds;

      const expected = { wide, narrow, allIds };
      if (!pass) throw new Error('fish settings layout mismatch: ' + JSON.stringify(expected));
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
