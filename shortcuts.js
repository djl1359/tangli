"use strict";

// 全局快捷键声明与注册器（纯逻辑，便于单测）。
// 与 Dock 的 Ctrl+Alt+K 错开，不覆盖 F11 平铺热键。

const SHORTCUTS = Object.freeze([
  Object.freeze({ accelerator: "Ctrl+Alt+P", action: "toggleDesktop", label: "铺到桌面 / 恢复窗口" }),
  Object.freeze({ accelerator: "Ctrl+Alt+U", action: "openUpdateCenter", label: "检查更新" }),
]);

function createShortcutRegistrar(registrar, handlers, log = () => {}) {
  const actions = handlers || {};
  const registered = [];
  let ok = true;
  for (const item of SHORTCUTS) {
    try {
      const handler = actions[item.action];
      if (typeof handler !== "function") continue;
      const success = registrar.register(item.accelerator, handler);
      if (success !== false) registered.push(item.accelerator);
      else ok = false;
    } catch (error) {
      ok = false;
      log(error);
    }
  }
  return {
    ok,
    registered: () => registered.slice(),
    unregister() {
      for (const accelerator of registered) {
        try { registrar.unregister(accelerator); } catch (error) { log(error); }
      }
      registered.length = 0;
    },
  };
}

module.exports = { SHORTCUTS, createShortcutRegistrar };
