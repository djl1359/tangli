"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { SHORTCUTS, createShortcutRegistrar } = require("../shortcuts");

function mockRegistrar(fail = []) {
  const map = new Map();
  return {
    map,
    register(accel, handler) {
      if (fail.includes(accel)) return false;
      map.set(accel, handler);
      return true;
    },
    unregister(accel) { map.delete(accel); },
  };
}

test("快捷键声明与 Dock/F11 不冲突", () => {
  assert.deepEqual(SHORTCUTS.map((s) => s.accelerator), ["Ctrl+Alt+P", "Ctrl+Alt+U"]);
  assert.deepEqual(SHORTCUTS.map((s) => s.action), ["toggleDesktop", "openUpdateCenter"]);
  assert.equal(SHORTCUTS.some((s) => s.accelerator === "F11" || s.accelerator === "Ctrl+Alt+K"), false);
});

test("注册器绑定处理器并支持整体注销", () => {
  const reg = mockRegistrar();
  let desktop = 0, updates = 0;
  const s = createShortcutRegistrar(reg, {
    toggleDesktop: () => { desktop++; },
    openUpdateCenter: () => { updates++; },
  });
  assert.equal(s.ok, true);
  assert.deepEqual(s.registered(), ["Ctrl+Alt+P", "Ctrl+Alt+U"]);
  reg.map.get("Ctrl+Alt+P")();
  reg.map.get("Ctrl+Alt+U")();
  assert.equal(desktop, 1);
  assert.equal(updates, 1);
  s.unregister();
  assert.equal(reg.map.size, 0);
  assert.deepEqual(s.registered(), []);
});

test("部分注册失败时记录失败且已注册项仍可注销", () => {
  const reg = mockRegistrar(["Ctrl+Alt+U"]);
  const errors = [];
  const s = createShortcutRegistrar(reg, {
    toggleDesktop: () => {},
    openUpdateCenter: () => {},
  }, (err) => errors.push(err));
  assert.equal(s.ok, false);
  assert.deepEqual(s.registered(), ["Ctrl+Alt+P"]);
  s.unregister();
  assert.equal(reg.map.size, 0);
  assert.deepEqual(errors, []);
});
