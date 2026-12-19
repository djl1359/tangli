"use strict";

// 定制版升级后的功能完整性校验：纯函数模型与判定逻辑。
//
// 静默安装定制版 Setup.exe 时，理论上会完整替换 app.asar 与 dock 资源，但
// 曾出现过「更新原版后本地功能消失」的问题。虽然原版安装入口已被永久禁用，
// 仍需在定制版升级完成后做一次轻量校验：确认关键的定制模块随新版本一起落盘。
//
// 校验分两层：
//   1. 文件层：app.asar 存在且为非空；
//   2. 内容层：在 app.asar 二进制中搜索一组「定制功能指纹字符串」，全部命中才算完整。
//
// 纯函数、无副作用；PowerShell 助手按同一份指纹清单做等价字符串搜索。

const CUSTOM_FEATURES = Object.freeze([
  Object.freeze({ key: "wechat-notify", label: "微信消息分层检测", marker: "createFlashGovernor" }),
  Object.freeze({ key: "notice-marquee", label: "消息走马灯", marker: "wallpaper:notice-marquee" }),
  Object.freeze({ key: "notice-settings", label: "走马灯可设置", marker: "notice-settings.json" }),
  Object.freeze({ key: "fish-tabs", label: "池塘设置选项卡", marker: "data-fish-pane" }),
  Object.freeze({ key: "update-center", label: "更新中心", marker: "originalInstallDisabled" }),
  Object.freeze({ key: "desktop-icons", label: "桌面图标隐藏", marker: "双击鼠标隐藏了桌面图标" }),
]);

// 判断给定文本（app.asar 内容或其摘要）是否包含全部定制指纹。
// 返回 { ok, missing: [...] }，missing 为未命中的功能 label。
function verifyMarkers(content) {
  const text = String(content == null ? "" : content);
  const missing = [];
  for (const feature of CUSTOM_FEATURES) {
    if (!text.includes(feature.marker)) missing.push(feature.label);
  }
  return Object.freeze({ ok: missing.length === 0, missing: Object.freeze(missing) });
}

// 由各功能命中情况构造校验结果；供 PowerShell 输出解析后复用。
function verifyFromHits(hits) {
  const map = hits && typeof hits === "object" ? hits : {};
  const missing = [];
  for (const feature of CUSTOM_FEATURES) {
    if (map[feature.key] !== true) missing.push(feature.label);
  }
  return Object.freeze({ ok: missing.length === 0, missing: Object.freeze(missing) });
}

// 解析 PowerShell 助手输出的校验行协议：
//   verify|ok                或   verify|missing|<key>,<key>
function parseVerifyLine(line) {
  const text = String(line || "").trim();
  if (text === "verify|ok") return Object.freeze({ ok: true, missing: Object.freeze([]) });
  if (text.startsWith("verify|missing|")) {
    const keys = text.slice("verify|missing|".length).split(",").map((s) => s.trim()).filter(Boolean);
    const labels = [];
    for (const key of keys) {
      const feature = CUSTOM_FEATURES.find((f) => f.key === key);
      if (feature) labels.push(feature.label);
      else labels.push(key);
    }
    return Object.freeze({ ok: false, missing: Object.freeze(labels) });
  }
  return null;
}

module.exports = {
  CUSTOM_FEATURES,
  verifyMarkers,
  verifyFromHits,
  parseVerifyLine,
};
