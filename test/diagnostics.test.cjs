"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { rectEquals, buildDiagnosticsModel, formatDiagnostics } = require("../diagnostics");

const displays = [
  { id: 1, label: "内置显示器", primary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: { x: 0, y: 0, width: 1920, height: 1040 }, scaleFactor: 1.25,
    rect: { x: 0, y: 0, width: 1920, height: 1080 } },
  { id: 2, label: "外接显示器", primary: false, bounds: { x: 1920, y: 0, width: 2560, height: 1440 },
    workArea: { x: 1920, y: 0, width: 2560, height: 1400 }, scaleFactor: 1,
    rect: { x: 1920, y: 0, width: 2560, height: 1440 } },
];

test("桌面覆盖状态依据实际矩形与显示器范围比对", () => {
  assert.equal(rectEquals({ x: 0, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 10, height: 10 }), true);
  assert.equal(rectEquals(null, { x: 0, y: 0, width: 10, height: 10 }), false);
  const windows = new Map([[1, { rect: { x: 0, y: 0, width: 1920, height: 1080 } }]]);
  const model = buildDiagnosticsModel({ displays, wallpaperWindows: windows, wallpaperOn: true, mode: "smooth", fps: 29.76, now: 1000 });
  assert.equal(model.displays.length, 2);
  assert.equal(model.displays[0].covered, true);
  assert.equal(model.displays[1].attached, false);
  assert.equal(model.displays[1].covered, false);
  assert.equal(model.summary.allCovered, false);
  assert.equal(model.summary.coveredCount, 1);
  assert.equal(model.performance.fps, 29.8);
  assert.equal(model.performance.mode, "smooth");
  const text = formatDiagnostics(model);
  assert.match(text, /桌面模式：已铺到桌面/);
  assert.match(text, /外接显示器/);
  assert.match(text, /未覆盖/);
});

test("全部覆盖与普通窗口模式输出正确摘要", () => {
  const windows = new Map(displays.map((d) => [d.id, { rect: d.rect }]));
  const model = buildDiagnosticsModel({ displays, wallpaperWindows: windows, wallpaperOn: true, now: 1000 });
  assert.equal(model.summary.allCovered, true);
  assert.equal(model.summary.attachedCount, 2);
  const idle = buildDiagnosticsModel({ displays, wallpaperOn: false, now: 1000 });
  assert.equal(idle.summary.allCovered, false);
  assert.equal(idle.summary.coveredCount, 0);
  assert.match(formatDiagnostics(idle), /桌面模式：普通窗口/);
  assert.match(formatDiagnostics(null), /暂无诊断数据/);
});
