const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const activity = require("../web/boss-activity.js");
const dance = require("../web/boss-dance.js");

function setup({ initial = {}, fail = () => false, hold = () => false, activity: activityOverride = activity, rig = false } = {}) {
  const values = new Map(Object.entries(initial)), pending = [], drawn = [];
  class FakeImage {
    constructor() { this.complete = false; this.naturalWidth = 0; this.naturalHeight = 0; this.listeners = {}; }
    set src(value) {
      this.url = value;
      const finish = () => {
        this.complete = true;
        this.naturalWidth = fail(value) ? 0 : 1024;
        this.naturalHeight = this.naturalWidth;
        (this.listeners[this.naturalWidth ? "load" : "error"] || []).forEach((callback) => callback());
      };
      if (hold(value)) pending.push(finish);
      else queueMicrotask(finish);
    }
    get src() { return this.url; }
    addEventListener(type, callback) { (this.listeners[type] ||= []).push(callback); }
  }
  function context2d() {
    return new Proxy({ globalAlpha: 1, createRadialGradient() { return { addColorStop() {} }; },
      drawImage(image) { if (image.src) drawn.push(image.src); } }, {
      get(target, key) { return key in target ? target[key] : () => {}; },
      set(target, key, value) { target[key] = value; return true; },
    });
  }
  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
  };
  const window = {};
  const sandbox = { window, localStorage, Image: FakeImage, PondBossActivity: activityOverride, PondBossDance: dance,
    document: { createElement: () => ({ width: 0, height: 0, getContext: context2d }) }, console };
  if (rig) sandbox.PondBossDanceRig = { draw(g, image) { if (image.src) drawn.push(image.src); return true; } };
  const script = fs.readFileSync(path.join(__dirname, "../web/boss-character.js"), "utf8");
  vm.runInNewContext(script, sandbox, { filename: "boss-character.js" });
  return { create: window.PondBossCharacter.create,
    absolutePartnerPoint: window.PondBossCharacter.absolutePartnerPoint,
    values, pending, drawn, context2d };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test("each brother keeps an independent outfit and restores it after restart", async () => {
  const h = setup();
  const first = h.create(), second = h.create({ variant: "friend" });
  assert.equal(await first.setOutfit("floral"), true);
  assert.equal(await second.setOutfit("classic"), true);
  assert.equal(h.values.get("bitan.boss.outfit"), "floral");
  assert.equal(h.values.get("bitan.friend.outfit"), "classic");

  assert.equal(await second.setOutfit("floral"), true);
  assert.equal(await first.setOutfit("classic"), true);
  const restoredFirst = h.create(), restoredSecond = h.create({ variant: "friend" });
  await flush();
  assert.equal(restoredFirst.outfit, "classic");
  assert.equal(restoredSecond.outfit, "floral");
  restoredSecond.setPosition(200, 200, 60, 0);
  restoredSecond.drawTop(h.context2d());
  assert.ok(h.drawn.includes("friend-floral-rest-v1.png"), "the restored outfit should be rendered");
});

test("the second friend's floral outfit remains visible during a face-down breaststroke", async () => {
  const h = setup();
  const second = h.create({ variant: "friend" });
  assert.equal(await second.setOutfit("floral"), true);
  second.setPosition(200, 200, 60, 0);
  assert.equal(second.hit(200, 200), true);
  second.update(2.1, () => {}, () => null);
  second.drawWater(h.context2d());
  assert.ok(h.drawn.includes("friend-floral-swim-cycle-v1.png"), "the floral breaststroke atlas should be rendered");
});

test("a failed outfit load keeps the previous clothing and persisted choice", async () => {
  const h = setup({ fail: (src) => src === "friend-floral-swim-cycle-v1.png" });
  const second = h.create({ variant: "friend" });
  assert.equal(await second.setOutfit("floral"), false);
  assert.equal(second.outfit, "classic");
  assert.equal(h.values.get("bitan.friend.outfit"), "classic");
  second.setPosition(200, 200, 60, 0);
  second.drawTop(h.context2d());
  assert.ok(h.drawn.includes("friend-black-rest-v1.png"));
});

test("a late floral load cannot override a newer switch back to black", async () => {
  const h = setup({ hold: (src) => src.startsWith("friend-floral-") });
  const second = h.create({ variant: "friend" });
  const slow = second.setOutfit("floral");
  assert.equal(await second.setOutfit("classic"), true);
  h.pending.forEach((finish) => finish());
  assert.equal(await slow, false);
  assert.equal(second.outfit, "classic");
  assert.equal(h.values.get("bitan.friend.outfit"), "classic");
});

test("the second friend can switch to the beauty look and restore it after restart", async () => {
  const h = setup();
  const second = h.create({ variant: "friend" });
  assert.equal(await second.setOutfit("beauty"), true);
  assert.equal(h.values.get("bitan.friend.outfit"), "beauty");
  const restored = h.create({ variant: "friend" });
  await flush();
  assert.equal(restored.outfit, "beauty");
  restored.setPosition(200, 200, 60, 0);
  restored.drawTop(h.context2d());
  assert.ok(h.drawn.includes("friend-beauty-casual-rest-v1.png"), "the restored beauty look should be rendered");
});

test("the beauty look switches among fish, swimsuit and casual appearances", async () => {
  const h = setup();
  const second = h.create({ variant: "friend" });
  assert.equal(await second.setOutfit("beauty"), true);
  assert.equal(await second.setBeautyStyle("fish"), true);
  assert.equal(second.beautyStyle, "fish");
  assert.equal(h.values.get("bitan.friend.beautyStyle"), "fish");
  second.setPosition(200, 200, 60, 0);
  second.drawTop(h.context2d());
  assert.ok(h.drawn.includes("friend-beauty-merfolk-rest-v1.png"));

  assert.equal(await second.setBeautyStyle("swim"), true);
  second.drawTop(h.context2d());
  assert.ok(h.drawn.includes("friend-beauty-swimsuit-rest-v1.png"));

  assert.equal(await second.setBeautyStyle("casual"), true);
  second.drawTop(h.context2d());
  assert.ok(h.drawn.includes("friend-beauty-casual-rest-v1.png"));
  const restored = h.create({ variant: "friend" });
  await flush();
  assert.equal(restored.outfit, "beauty");
  assert.equal(restored.beautyStyle, "casual");
});

test("casual and swimsuit looks swim as the fish person after entering the water", async () => {
  const waterActivity = {
    create: () => ({ mode: "swim", pose: "lying", elapsed: 0, duration: 6, clock: 0, from: "lying" }),
    advance(a, dt) { a.elapsed += dt; a.clock += dt; return []; },
    progress(a) { return Math.min(1, a.elapsed / a.duration); },
    swimStroke() { return { first: 0, next: 0, blend: 0 }; },
    swimPose() { return { armLeft: 0, armRight: 0, elbowLeft: 0, elbowRight: 0 }; },
    strike() { return true; },
  };
  for (const style of ["casual", "swimsuit"]) {
    const h = setup({ activity: waterActivity });
    const second = h.create({ variant: "friend" });
    assert.equal(await second.setOutfit("beauty"), true);
    if (style !== "casual") assert.equal(await second.setBeautyStyle(style), true);
    second.setPosition(200, 200, 60, 0);
    second.update(0.016, () => {}, () => null);
    second.drawWater(h.context2d());
    assert.ok(h.drawn.includes("friend-beauty-merfolk-swim-cycle-v1.png"),
      `${style} should use the mermaid atlas in the water`);
    assert.ok(!h.drawn.includes(`friend-beauty-${style}-swim-cycle-v1.png`),
      `${style} should not keep its land outfit in the water`);
  }
});

test("a struck beauty enters the water with the music dive atlas", async () => {
  const h = setup({ rig: true });
  const second = h.create({ variant: "friend" });
  assert.equal(await second.setOutfit("beauty"), true);
  second.setPosition(200, 200, 60, 0);
  assert.equal(second.hit(200, 200), true);
  second.update(0.8, () => {}, () => null);
  second.drawTop(h.context2d());
  assert.ok(h.drawn.includes("friend-beauty-casual-reaction-v1.png"),
    "the beauty should use the dive atlas when knocked into the water");
  assert.ok(!h.drawn.includes("friend-beauty-casual-reaction-rig-v1.png"),
    "the beauty should not use the whip reaction rig");
});

test("a beauty swims to the next leaf with the music to-center mermaid stroke", async () => {
  const waterActivity = {
    create: () => ({ mode: "swim", pose: "lying", elapsed: 0, duration: 6, clock: 0, from: "lying" }),
    advance(a, dt) { a.elapsed += dt; a.clock += dt; return []; },
    progress(a) { return Math.min(1, a.elapsed / a.duration); },
    swimStroke() { return { first: 0, next: 0, blend: 0 }; },
    swimPose() { return { armLeft: 0, armRight: 0, elbowLeft: 0, elbowRight: 0 }; },
    strike() { return true; },
  };
  const h = setup({ activity: waterActivity, rig: true });
  const second = h.create({ variant: "friend" });
  assert.equal(await second.setOutfit("beauty"), true);
  await second.setBeautyStyle("fish");
  second.setPosition(200, 200, 60, 0);
  second.update(0.016, () => {}, () => null);
  second.drawWater(h.context2d());
  assert.ok(h.drawn.includes("friend-beauty-merfolk-mermaid-v1.png"),
    "the beauty should swim with the mermaid stroke used by the music show");
});

test("a beauty appearance chosen before the beauty look is applied later", async () => {
  const h = setup();
  const second = h.create({ variant: "friend" });
  assert.equal(await second.setBeautyStyle("fish"), true);
  assert.equal(await second.setOutfit("beauty"), true);
  second.setPosition(200, 200, 60, 0);
  second.drawTop(h.context2d());
  assert.ok(h.drawn.includes("friend-beauty-merfolk-rest-v1.png"));
});

test("a failed beauty appearance load keeps the previous appearance", async () => {
  const h = setup({ fail: (src) => src === "friend-beauty-swimsuit-rest-v1.png" });
  const second = h.create({ variant: "friend" });
  assert.equal(await second.setOutfit("beauty"), true);
  assert.equal(await second.setBeautyStyle("swim"), false);
  assert.equal(second.beautyStyle, "casual");
  second.setPosition(200, 200, 60, 0);
  second.drawTop(h.context2d());
  assert.ok(h.drawn.includes("friend-beauty-casual-rest-v1.png"));
});

test("the first brother never loads beauty appearance assets", async () => {
  const h = setup();
  const first = h.create();
  assert.equal(await first.setBeautyStyle("fish"), true);
  assert.equal(await first.setOutfit("beauty"), true);
  first.setPosition(200, 200, 60, 0);
  first.drawTop(h.context2d());
  assert.ok(!h.drawn.some((src) => src.startsWith("friend-beauty-")));
});

test("the first brother stays classic when the beauty look is requested", async () => {
  const h = setup();
  const first = h.create();
  assert.equal(await first.setOutfit("beauty"), true);
  assert.equal(first.outfit, "classic");
  assert.equal(h.values.get("bitan.boss.outfit"), "classic");
});

test("duet interaction anchors the partner to the performance centre", () => {
  const h = setup();
  const point = h.absolutePartnerPoint(
    { point: { x: 48, y: -32 }, center: { x: 640, y: 360 } },
    { x: 0, y: 0 },
  );
  assert.equal(point.x, 688);
  assert.equal(point.y, 328);
  assert.equal(h.absolutePartnerPoint({ point: { x: NaN, y: 10 } }, { x: 640, y: 360 }), null);
  assert.equal(h.absolutePartnerPoint(null, { x: 640, y: 360 }), null);
});
