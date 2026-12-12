(() => {
  "use strict";

  // Environmental rules for pond wildlife. Counts are targets: Pond keeps the
  // maximum pool of each species and shows only the active prefix, so a
  // seasonal change never needs to destroy user-placed fish or occupied lily
  // seats. Latitude supplies the climate background; season weights supply
  // the local time of year (already hemisphere-aware); temperature can veto
  // activity when the weather is too cold.
  const LIMITS = { butterflies: 6, dragonflies: 3, frogs: 4, turtles: 5 };
  const SEASON = {
    butterflies: { spring: 0.65, summer: 1, autumn: 0.5, winter: 0.02 },
    dragonflies: { spring: 0.2, summer: 1, autumn: 0.25, winter: 0 },
    frogs: { spring: 0.75, summer: 1, autumn: 0.35, winter: 0 },
    turtles: { spring: 0.65, summer: 1, autumn: 0.45, winter: 0.05 },
    fish: { spring: 0.75, summer: 1, autumn: 0.7, winter: 0.35 },
  };
  const THERMAL = {
    butterflies: [6, 24],
    dragonflies: [10, 26],
    frogs: [7, 24],
    turtles: [6, 26],
    fish: [0, 22],
  };
  const CLIMATE_FLOOR = {
    tropical: { butterflies: 0.55, dragonflies: 0.5, frogs: 0.55, turtles: 0.6, fish: 0.7 },
    subtropical: { butterflies: 0.18, dragonflies: 0.15, frogs: 0.2, turtles: 0.25, fish: 0.5 },
    temperate: { butterflies: 0.06, dragonflies: 0.04, frogs: 0.05, turtles: 0.08, fish: 0.35 },
    polar: { butterflies: 0.01, dragonflies: 0, frogs: 0, turtles: 0.01, fish: 0.2 },
  };
  const WEATHER = {
    butterflies: { clear: 1, wind: 0.55, rain: 0.35, drizzle: 0.6, snow: 0.02, fog: 0.75 },
    dragonflies: { clear: 1, wind: 0.5, rain: 0.25, drizzle: 0.55, snow: 0.01, fog: 0.7 },
    frogs: { clear: 1, wind: 0.85, rain: 1.2, drizzle: 1.1, snow: 0.02, fog: 0.95 },
    turtles: { clear: 1, wind: 0.9, rain: 0.9, drizzle: 0.95, snow: 0.02, fog: 0.95 },
    fish: { clear: 1, wind: 0.95, rain: 1.05, drizzle: 1, snow: 0.6, fog: 0.9 },
  };
  const MIN_VISIBLE = 0.12;

  function smoothstep(edge0, edge1, value) {
    const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  function climateOf(latitude) {
    if (!Number.isFinite(latitude)) return "temperate";
    const abs = Math.abs(latitude);
    if (abs < 23.5) return "tropical";
    if (abs < 35) return "subtropical";
    if (abs < 55) return "temperate";
    return "polar";
  }

  function activityOf(species, weights, temperature, latitude, weather) {
    const w = weights || { summer: 1 };
    const season = SEASON[species];
    const seasonal = (w.spring || 0) * season.spring + (w.summer || 0) * season.summer +
      (w.autumn || 0) * season.autumn + (w.winter || 0) * season.winter;
    const zone = CLIMATE_FLOOR[climateOf(latitude)];
    const thermal = Number.isFinite(temperature)
      ? smoothstep(THERMAL[species][0] - 2, THERMAL[species][1], temperature)
      : 1;
    const weatherFactor = (WEATHER[species] && WEATHER[species][weather]) || 1;
    return Math.max(0, Math.min(1.2, Math.max(seasonal, zone[species]) * thermal * weatherFactor));
  }

  function countOf(species, activity) {
    const limit = LIMITS[species];
    if (activity < MIN_VISIBLE) return 0;
    return Math.max(0, Math.min(limit, Math.round(limit * activity)));
  }

  // `weights` are season weights from PondSeasons; hemisphere is already baked
  // into them. `latitude` only controls the climate floor, so a warm tropical
  // winter still has insects while a sub-zero temperate winter has none.
  function resolve(weights, temperature, latitude, weather) {
    const butterflies = activityOf("butterflies", weights, temperature, latitude, weather);
    const dragonflies = activityOf("dragonflies", weights, temperature, latitude, weather);
    const frogs = activityOf("frogs", weights, temperature, latitude, weather);
    const turtles = activityOf("turtles", weights, temperature, latitude, weather);
    const fish = activityOf("fish", weights, temperature, latitude, weather);
    return {
      zone: climateOf(latitude),
      counts: {
        butterflies: countOf("butterflies", butterflies),
        dragonflies: countOf("dragonflies", dragonflies),
        frogs: countOf("frogs", frogs),
        turtles: countOf("turtles", turtles),
      },
      activity: { butterflies, dragonflies, frogs, turtles, fish },
      fish: Math.min(1, Math.max(0.15, fish)),
    };
  }

  const api = { LIMITS, SEASON, THERMAL, CLIMATE_FLOOR, MIN_VISIBLE,
    smoothstep, climateOf, activityOf, countOf, resolve };
  if (typeof window !== "undefined") window.PondWildlife = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
