(() => {
  "use strict";

  // Butterflies are drawn with their head towards local -Y. Canvas rotate(theta)
  // maps (0,-1) to (sin(theta), -cos(theta)), so the drawing rotation must be
  // derived from the velocity vector instead of reusing the wander angle used
  // to generate that velocity. Otherwise the insect flies sideways or appears
  // to move backwards.
  const TAU = Math.PI * 2;

  function normalizeAngle(angle) {
    if (!Number.isFinite(angle)) return 0;
    return ((angle + Math.PI) % TAU + TAU) % TAU - Math.PI;
  }

  function headingFromVelocity(vx, vy) {
    if (!Number.isFinite(vx) || !Number.isFinite(vy)) return 0;
    if (Math.abs(vx) < 1e-9 && Math.abs(vy) < 1e-9) return 0;
    return Math.atan2(vx, -vy);
  }

  function noseVector(heading) {
    return { x: Math.sin(heading), y: -Math.cos(heading) };
  }

  function turnToward(current, target, maxStep) {
    if (!Number.isFinite(target)) return current;
    if (!Number.isFinite(current)) return normalizeAngle(target);
    const delta = normalizeAngle(target - current);
    const step = Math.max(0, Math.min(Math.abs(delta), Math.abs(maxStep || 0)));
    return normalizeAngle(current + Math.sign(delta) * step);
  }

  // The wander angle keeps a shallow, mostly horizontal flight path; lift and
  // wind are applied separately. `velocity` returns the actual displacement
  // per second so heading can follow the real trajectory.
  function velocity(angle, speed, alive, wind, liftY) {
    return {
      vx: Math.cos(angle) * speed * alive + wind,
      vy: Math.sin(angle) * speed * 0.22 * alive + liftY,
    };
  }

  // Smooth ordinary turns, but snap if the body would lag by more than
  // `maxLag`. This guarantees the insect never flies sideways or backwards
  // while the wander angle, lift or wind changes direction.
  function followDirection(current, target, maxStep, maxLag) {
    const next = turnToward(current, target, maxStep);
    const limit = Math.cos(Math.max(0, Math.min(Math.PI, maxLag === undefined ? Math.PI / 4 : maxLag)));
    const drawn = noseVector(next);
    const moving = noseVector(target);
    if (drawn.x * moving.x + drawn.y * moving.y < limit) return normalizeAngle(target);
    return next;
  }

  const api = { TAU, normalizeAngle, headingFromVelocity, noseVector, turnToward, velocity, followDirection };
  if (typeof window !== "undefined") window.ButterflyFlight = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
