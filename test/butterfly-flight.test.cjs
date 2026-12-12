"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const flight = require("../web/butterfly-flight.js");

const close = (actual, expected, epsilon = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} is not close to ${expected}`);

test("canvas heading follows the actual velocity vector", () => {
  const cases = [[1, 0], [0, 1], [-1, 0], [0, -1], [3, -2], [-5, 4]];
  for (const [vx, vy] of cases) {
    const heading = flight.headingFromVelocity(vx, vy);
    const nose = flight.noseVector(heading);
    const length = Math.hypot(vx, vy);
    close(nose.x, vx / length);
    close(nose.y, vy / length);
  }
});

test("turnToward rotates across the ±π boundary by the shortest arc", () => {
  close(flight.normalizeAngle(flight.turnToward(3.10, -3.10, 0.2) - 3.10 - 0.08318530717958623), 0, 1e-6);
  close(flight.normalizeAngle(flight.turnToward(3.10, -3.10, 0.01) - 3.11), 0, 1e-9);
  close(flight.normalizeAngle(flight.turnToward(-3.10, 3.10, 0.01) + 3.11), 0, 1e-9);
});

test("wind that reverses the course also reverses the drawn heading", () => {
  const velocity = flight.velocity(Math.PI, 30, 1, 42, 0);
  assert.ok(velocity.vx > 0, "a 42px/s wind must overpower a 30px/s leftward course");
  const nose = flight.noseVector(flight.headingFromVelocity(velocity.vx, velocity.vy));
  assert.ok(nose.x > 0.9, "the butterfly must face right when it is actually drifting right");
});

test("followDirection snaps instead of flying sideways or backwards", () => {
  const target = flight.headingFromVelocity(1, 0);
  const snapped = flight.followDirection(flight.headingFromVelocity(-1, 0), target, 0.01, Math.PI / 4);
  close(flight.normalizeAngle(snapped - target), 0, 1e-9);

  const smoothed = flight.followDirection(target - 0.1, target, 0.01, Math.PI / 4);
  assert.ok(Math.abs(flight.normalizeAngle(smoothed - target)) > 0, "small turns stay smooth");
  const drawn = flight.noseVector(smoothed);
  const moving = flight.noseVector(target);
  assert.ok(drawn.x * moving.x + drawn.y * moving.y >= Math.SQRT1_2 - 1e-9,
    "the body must stay within 45° of the direction of travel");
});
