"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const src = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");
const boot = /const DESK_BOOT = `([\s\S]*?)`;/.exec(src)?.[1] || "";

test("桌面转发脚本提供滚动条轨道命中与拖拽换算", () => {
  assert.ok(boot, "DESK_BOOT 必须存在");
  assert.match(boot, /window\.__deskScrollDrag=null/);
  assert.match(boot, /if\(type==="down"\)\{[\s\S]*?var hit=deskScrollTarget\(x,y\)/);
  assert.match(boot, /function deskScrollTarget\(x,y\)/);
  assert.match(boot, /t\.scrollHeight<=t\.clientHeight\+1/);
  assert.match(boot, /var bar=t\.offsetWidth-t\.clientWidth/);
  assert.match(boot, /\^\(auto\|scroll\)\$\/\.test\(st\.overflowY\)/);
  assert.match(boot, /drag\.el\.scrollTop=Math\.max\(0,Math\.min\(drag\.max/);
});

test("拖拽状态只在滚动条上生效，不破坏滚轮与合成输入链路", () => {
  assert.match(boot, /if\(drag && \(type==="move"\|\|type==="up"\|\|type==="cancel"\)\)/);
  assert.match(boot, /if\(type==="wheel"\)\{[\s\S]*?window\.__deskScrollDrag=null/);
  assert.match(boot, /new WheelEvent\("wheel"/);
  assert.match(boot, /new PointerEvent\("pointerdown"/);
  assert.match(boot, /new MouseEvent\("click"/);
});
