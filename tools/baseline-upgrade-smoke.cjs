// Electron integration smoke test for "upgrade the local upstream baseline"
// in the update-center window. The local-sync merge itself is exercised by
// tools/baseline-merge-smoke.cjs; here we stub the child process to cover the
// IPC decision branches and the rendered action button.
const electron = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const profile = path.join(root, "dist", "baseline-upgrade-smoke-profile");
const result = path.join(root, "dist", "baseline-upgrade-smoke.json");
fs.mkdirSync(profile, { recursive: true });
electron.app.setPath("appData", profile);
const entry = path.join(root, "main.js");
const instrument = `
const assert = require('node:assert/strict');
app.whenReady().then(() => {
  win.show = () => {}; win.showInactive = () => {}; win.focus = () => {};
  setTimeout(async () => {
    try {
      runPs = async () => "OK detached=1";
      startDeskInput = () => {}; stopDeskInput = () => {};
      registerWallpaperHotkey = () => {}; unregisterWallpaperHotkey = () => {};
      balloon = () => {}; writePref = () => {};

      // 固定网络版本：定制版 1.4.19 已是最新，原版 1.4.1 高于本地基线 1.4.0。
      fetchReleaseInfo = async (repo) => repo.indexOf('djl1359') >= 0
        ? { version: '1.4.19', assets: [] } : { version: '1.4.1', assets: [] };

      const PREFIX = 'TANGLI_SYNC_RESULT:';
      const calls = [];
      let mode = 'ok';
      const features = require('./upgrade-verify').CUSTOM_FEATURES.map(f => f.marker).join('\\n');
      const stubbed = (args) => {
        calls.push(args.slice());
        if (args[0] === 'restore') return Promise.resolve({ code: 0, stderr: '',
          stdout: PREFIX + JSON.stringify({ command: 'restore', ok: true, restored: 1 }) });
        const apply = args.indexOf('--apply') >= 0;
        const payload = apply
          ? { command: 'sync', version: '1.4.1', tag: 'v1.4.1', applied: true, conflicts: 0,
              report: '.local-sync/previews/x/upgrade-report.md',
              backup: '.local-sync/backups/pre-sync-smoke', baseline: '1.4.1',
              baselineManifest: 'ok', versionScript: 'ok', localVersion: '1.4.20' }
          : { command: 'sync', version: '1.4.1', tag: 'v1.4.1', applied: false,
              conflicts: mode === 'conflict' ? 2 : 0,
              resolvedConflicts: 3, report: '.local-sync/previews/x/upgrade-report.md',
              officialChanges: 13 };
        return Promise.resolve({ code: 0, stderr: '', stdout: PREFIX + JSON.stringify(payload) });
      };

      detectBaselineEnvironment = () => ({ hasLocalSync: true, hasState: true, baselineSource: 'state' });
      runLocalSync = stubbed;
      readFeatureContents = () => mode === 'missing' ? [''] : [features];

      updateCenterModel = await buildUpdateCenterVersions();
      const model = updateCenterModel;
      assert.equal(model.baselineUpgradable, true, '源码工作区应允许升级原版基础');
      assert.equal(model.baselineUpgrade.version, '1.4.1');
      assert.equal(model.baselineUpgrade.baseline, '1.4.0');
      assert.equal(model.baselineUpgrade.target, 'baseline');
      assert.equal(model.originalInstallDisabled, true, '原版覆盖安装仍须禁用');
      assert.equal(Object.prototype.hasOwnProperty.call(model.installTargets, 'original'), false);
      assert.equal(model.actions[0].label, '升级原版基础到 v1.4.1');
      assert.match(model.originalNotice, /保留全部定制功能/);
      assert.match(model.originalNotice, /本地定制功能将全部丢失/);

      // 渲染层：真实窗口加载页面后，动作区应可见且按钮文案来自模型。
      openUpdateCenter();
      await new Promise((resolve, reject) => {
        const wc = updateCenterWindow.webContents;
        wc.once('did-finish-load', resolve);
        wc.once('did-fail-load', (e, code, desc) => reject(new Error(desc)));
      });
      await new Promise(r => setTimeout(r, 700));
      const visible = await updateCenterWindow.webContents.executeJavaScript(
        '!document.getElementById("baseline-action").classList.contains("hidden")');
      const label = await updateCenterWindow.webContents.executeJavaScript(
        'document.getElementById("btn-baseline-upgrade").textContent');
      const notice = await updateCenterWindow.webContents.executeJavaScript(
        'document.getElementById("notice").textContent');
      const scrollY = await updateCenterWindow.webContents.executeJavaScript(
        'document.documentElement.scrollHeight > document.documentElement.clientHeight');
      assert.equal(visible, true, '升级动作区应显示');
      assert.equal(label, '升级原版基础到 v1.4.1');
      assert.match(notice, /三方合并/);
      assert.equal(scrollY, false, '窗口不应出现纵向滚动条');

      // 分支 1：正常升级 → dry-run + apply，定制功能指纹通过。
      const ok = await upgradeBaselineFromUpdateCenter();
      assert.equal(ok.ok, true);
      assert.equal(ok.version, '1.4.1');
      assert.match(ok.message, /定制功能完整保留/);
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[0], ['sync', '--version', '1.4.1', '--json']);
      assert.deepEqual(calls[1], ['sync', '--version', '1.4.1', '--json', '--apply']);

      // 分支 2：dry-run 有核心代码冲突 → 不执行 apply，本地文件不动。
      calls.length = 0; mode = 'conflict';
      const conflict = await upgradeBaselineFromUpdateCenter();
      assert.equal(conflict.ok, false);
      assert.match(conflict.message, /2 处核心代码冲突/);
      assert.equal(calls.length, 1);

      // 分支 3：应用后指纹缺失 → 自动 restore 回退，结果明确标注未完成。
      calls.length = 0; mode = 'missing';
      const missing = await upgradeBaselineFromUpdateCenter();
      assert.equal(missing.ok, false);
      assert.match(missing.message, /已自动从升级前备份回退/);
      assert.ok(calls.some(c => c[0] === 'restore' && c.includes('--backup')), '应调用 restore 回退');

      // 分支 4：安装版（无源码工作区）→ 模型不可升级且给出源码版提示。
      detectBaselineEnvironment = () => ({ hasLocalSync: false, hasState: false, baselineSource: 'manifest' });
      const installed = await buildUpdateCenterVersions();
      assert.equal(installed.baselineUpgradable, false);
      assert.match(installed.originalNotice, /请在源码版工作区执行/);
      updateCenterModel = installed;
      calls.length = 0;
      const denied = await upgradeBaselineFromUpdateCenter();
      assert.match(denied.error, /当前不能升级原版基础|缺少本地源码工作区/);
      assert.equal(calls.length, 0);

      fs.writeFileSync(${JSON.stringify(result)}, JSON.stringify({
        ok: true, model: {
          baselineUpgradable: model.baselineUpgradable,
          version: model.baselineUpgrade.version,
          baseline: model.baselineUpgrade.baseline,
          actionLabel: model.actions[0].label,
          originalInstallDisabled: model.originalInstallDisabled,
        }, visible, label, scrollY,
        branches: { ok: ok.ok, conflict: conflict.ok, missing: missing.ok, denied: !!denied.error },
      }, null, 2));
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
