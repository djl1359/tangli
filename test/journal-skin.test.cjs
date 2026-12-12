const test = require("node:test");
const assert = require("node:assert/strict");

function makeStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    clear: () => data.clear(),
  };
}

globalThis.localStorage = makeStorage();
const skin = require("../web/journal-skin.js");

test("journal skin defaults to cream at 81% opacity", () => {
  skin.reset();
  assert.deepEqual(skin.read(), { color: "#f8f7ee", opacity: 81 });
});

test("hexToRgb accepts long and short hex colors and rejects invalid input", () => {
  assert.deepEqual(skin.hexToRgb("#f8f7ee"), { r: 248, g: 247, b: 238 });
  assert.deepEqual(skin.hexToRgb("fff"), { r: 255, g: 255, b: 255 });
  assert.equal(skin.hexToRgb("not-a-color"), null);
});

test("journal skin writes and reads color and opacity from localStorage", () => {
  skin.reset();
  skin.write("#dcece4", 55);
  assert.deepEqual(skin.read(), { color: "#dcece4", opacity: 55 });
  assert.equal(localStorage.getItem(skin.COLOR_KEY), "#dcece4");
  assert.equal(localStorage.getItem(skin.OPACITY_KEY), "55");
});

test("journal skin supports full transparency and clamps opacity to 0-100", () => {
  skin.reset();
  const stored = skin.write("nonsense", -5);
  assert.equal(stored.color, skin.DEFAULT_COLOR);
  assert.equal(stored.opacity, 0);
  assert.equal(skin.MIN_OPACITY, 0);
  assert.equal(skin.MAX_OPACITY, 100);
  const transparent = skin.write("#123456", 0);
  assert.equal(transparent.opacity, 0);
  assert.deepEqual(skin.read(), { color: "#123456", opacity: 0 });
  const high = skin.write("#123456", 500);
  assert.equal(high.opacity, skin.MAX_OPACITY);
});

test("journal skin apply sets CSS variables on the journal element", () => {
  skin.reset();
  skin.write("#2468ac", 40);
  const props = new Map();
  const element = { style: { setProperty: (name, value) => props.set(name, value) } };
  assert.equal(skin.apply(element), true);
  assert.equal(props.get("--journal-bg-r"), "36");
  assert.equal(props.get("--journal-bg-g"), "104");
  assert.equal(props.get("--journal-bg-b"), "172");
  assert.equal(props.get("--journal-bg-a"), "0.4");
});

test("journal skin reset restores defaults", () => {
  skin.write("#123456", 30);
  const restored = skin.reset();
  assert.deepEqual(restored, { color: skin.DEFAULT_COLOR, opacity: skin.DEFAULT_OPACITY });
  assert.deepEqual(skin.read(), restored);
});
