"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const wildlife = require("../web/pond-wildlife.js");

const winter = { spring: 0, summer: 0, autumn: 0, winter: 1 };
const summer = { spring: 0, summer: 1, autumn: 0, winter: 0 };
const spring = { spring: 1, summer: 0, autumn: 0, winter: 0 };
const autumn = { spring: 0, summer: 0, autumn: 1, winter: 0 };

test("climate bands use latitude without assuming a hemisphere", () => {
  assert.equal(wildlife.climateOf(10), "tropical");
  assert.equal(wildlife.climateOf(-10), "tropical");
  assert.equal(wildlife.climateOf(30), "subtropical");
  assert.equal(wildlife.climateOf(-30), "subtropical");
  assert.equal(wildlife.climateOf(45), "temperate");
  assert.equal(wildlife.climateOf(-45), "temperate");
  assert.equal(wildlife.climateOf(60), "polar");
  assert.equal(wildlife.climateOf(null), "temperate");
});

test("temperate summer shows the full wildlife cast", () => {
  const result = wildlife.resolve(summer, 27, 40, "clear");
  assert.equal(result.zone, "temperate");
  assert.deepEqual(result.counts, { butterflies: 6, dragonflies: 3, frogs: 4, turtles: 5 });
  assert.ok(result.fish > 0.95);
});

test("temperate winter and a summer cold snap remove insects, frogs and turtles", () => {
  const coldWinter = wildlife.resolve(winter, -4, 40, "clear");
  assert.deepEqual(coldWinter.counts, { butterflies: 0, dragonflies: 0, frogs: 0, turtles: 0 });
  assert.ok(coldWinter.fish < 0.5, "fish remain but become sluggish in cold water");

  const coldSnap = wildlife.resolve(summer, 3, 40, "clear");
  assert.deepEqual(coldSnap.counts, { butterflies: 0, dragonflies: 0, frogs: 0, turtles: 0 });
});

test("warm tropical winter keeps insects and frogs active", () => {
  const result = wildlife.resolve(winter, 29, 10, "clear");
  assert.equal(result.zone, "tropical");
  assert.ok(result.counts.butterflies >= 3, "butterflies remain in a tropical winter");
  assert.ok(result.counts.frogs >= 2, "frogs remain in a tropical winter");
  assert.ok(result.counts.turtles > 0);
});

test("spring, summer and autumn produce distinct but bounded populations", () => {
  const values = [spring, summer, autumn].map((weights) => wildlife.resolve(weights, 24, 40, "clear").counts);
  assert.ok(values[0].butterflies > 0 && values[0].butterflies < 6);
  assert.equal(values[1].butterflies, 6);
  assert.ok(values[2].butterflies > 0 && values[2].butterflies < values[1].butterflies);
  assert.ok(values[1].dragonflies > values[0].dragonflies);
  for (const counts of values) {
    assert.ok(counts.butterflies >= 0 && counts.butterflies <= 6);
    assert.ok(counts.dragonflies >= 0 && counts.dragonflies <= 3);
    assert.ok(counts.frogs >= 0 && counts.frogs <= 4);
    assert.ok(counts.turtles >= 0 && counts.turtles <= 5);
  }
});

test("rain favours frogs but suppresses butterflies", () => {
  const clear = wildlife.resolve(summer, 24, 40, "clear");
  const rain = wildlife.resolve(summer, 24, 40, "rain");
  assert.ok(rain.activity.frogs > clear.activity.frogs);
  assert.ok(rain.activity.butterflies < clear.activity.butterflies);
});

test("missing temperature still respects climate and season", () => {
  const tropical = wildlife.resolve(winter, null, 10, "clear");
  const temperate = wildlife.resolve(winter, null, 40, "clear");
  assert.ok(tropical.counts.butterflies > temperate.counts.butterflies);
  assert.equal(temperate.counts.dragonflies, 0);
});
