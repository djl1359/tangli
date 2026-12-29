"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  CONTROL_TYPES, controlKind, rangeValueFromClientX, buildRegressionChecklist,
} = require("../web/desktop-controls-model");

test("控件工厂声明覆盖下拉/滑块/颜色/文本四类原生控件", () => {
  assert.deepEqual(CONTROL_TYPES.map((t) => t.kind), ["select", "range", "color", "text"]);
  assert.equal(controlKind({ tagName: "SELECT" }), "select");
  assert.equal(controlKind({ tagName: "INPUT", type: "range" }), "range");
  assert.equal(controlKind({ tagName: "INPUT", type: "color" }), "color");
  assert.equal(controlKind({ tagName: "INPUT", type: "text" }), "text");
  assert.equal(controlKind({ tagName: "INPUT", type: "checkbox" }), "");
  assert.equal(controlKind({ tagName: "BUTTON" }), "");
});

test("滑块按步长按比例换算并钳制在取值范围内", () => {
  assert.equal(rangeValueFromClientX({ min: 0, max: 100, step: 10, rectLeft: 100, rectWidth: 200, clientX: 160 }), 30);
  assert.equal(rangeValueFromClientX({ min: 0, max: 100, step: 10, rectLeft: 100, rectWidth: 200, clientX: 10 }), 0);
  assert.equal(rangeValueFromClientX({ min: 0, max: 100, step: 10, rectLeft: 100, rectWidth: 200, clientX: 500 }), 100);
  assert.equal(rangeValueFromClientX({ min: 20, max: 80, step: 5, rectLeft: 0, rectWidth: 0, clientX: 50 }), 20);
});

test("回归清单：web/index.html 中所有原生表单控件均被桌面模式覆盖", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "web", "index.html"), "utf8");
  const elements = [];
  const tagRe = /<(select|input)\b([^>]*)>/gi;
  let match;
  while ((match = tagRe.exec(html))) {
    const attrs = match[2];
    const id = /id="([^"]+)"/.exec(attrs)?.[1] || "";
    const type = (/type="([^"]+)"/.exec(attrs)?.[1] || "text").toLowerCase();
    elements.push({ tagName: match[1].toUpperCase(), type, id,
      disabled: /\bdisabled\b/.test(attrs), readOnly: /\breadonly\b/i.test(attrs) });
  }
  const checklist = buildRegressionChecklist(elements);
  assert.ok(checklist.length > 10, "应扫描到设置面板中的表单控件");
  const kinds = new Set(checklist.map((item) => item.kind));
  for (const kind of kinds) {
    assert.ok(CONTROL_TYPES.some((t) => t.kind === kind), `桌面模式缺少 ${kind} 控件工厂`);
  }
  const declared = new Set(CONTROL_TYPES.map((t) => t.kind));
  for (const item of checklist) assert.equal(declared.has(item.kind), true);
});
