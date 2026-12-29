"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");

test("桌面助手 C# 实现网格排列与坐标备份恢复", () => {
  const cs = read("desk-input.cs");
  for (const token of [
    "LVM_GETITEMCOUNT", "LVM_GETITEMRECT", "LVM_GETITEMPOSITION", "LVM_SETITEMPOSITION32",
    "ArrangeDesktopIcons", "RestoreDesktopIconPositions", "arrange-icons|", "restore-icon-positions|",
    "GetClientRect", "WriteAllText", "Emit(\"arranged \"", "Emit(\"restored \"",
  ]) {
    assert.ok(cs.includes(token), `desk-input.cs 缺少 ${token}`);
  }
  assert.match(cs, /cellW = Math\.Max\(80, maxW \+ 14\)/);
  assert.match(cs, /cellH = Math\.Max\(90, maxH \+ 16\)/);
});

test("主进程、preload 与右键菜单完整接通排列/恢复入口", () => {
  const main = read("main.js");
  const preload = read("preload.js");
  const ui = read("web/ui.js");
  assert.match(main, /ipcMain\.handle\("desktop:arrange-icons"/);
  assert.match(main, /ipcMain\.handle\("desktop:restore-icons"/);
  assert.match(main, /sendDeskCommand\("arrange-icons\|" \+ deskIconBackupPath\(\)\)/);
  assert.match(main, /sendDeskCommand\("restore-icon-positions\|" \+ deskIconBackupPath\(\)\)/);
  assert.match(main, /parts\[0\] === "arranged" \|\| parts\[0\] === "restored"/);
  assert.match(preload, /arrangeIcons: \(\) => ipcRenderer\.invoke\("desktop:arrange-icons"\)/);
  assert.match(preload, /restoreIconPositions: \(\) => ipcRenderer\.invoke\("desktop:restore-icons"\)/);
  assert.match(ui, /wallpaperOn \|\| document\.fullscreenElement/);
  assert.match(ui, /"排列桌面图标"/);
  assert.match(ui, /"恢复桌面图标位置"/);
});
