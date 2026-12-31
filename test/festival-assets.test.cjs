"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const F = require("../web/festival-calendar.js");

const web = path.join(__dirname, "..", "web");
const assets = path.join(web, "assets");
const manifest = JSON.parse(fs.readFileSync(path.join(web, "image-manifest.json"), "utf8"));

test("festival and solar-term badge families are both in the manifest", () => {
  for (const t of F.TERMS) {
    const short = t.key.replace(/^term-/, "");
    const png = "assets/term-tip-" + short + ".png";
    const entry = manifest.files[png];
    assert.ok(entry, "missing manifest entry: " + png);
    assert.equal(entry.width, 256);
    assert.equal(entry.height, 256);
    assert.equal(entry.webp, "assets/term-tip-" + short + ".webp");
    assert.ok(fs.existsSync(path.join(web, entry.webp)), "missing webp file: " + entry.webp);
    assert.ok(fs.existsSync(path.join(web, png)), "missing png source: " + png);
    assert.equal(F.themeFor(t.key).sprite, png);
  }
  const present = F.TERMS.filter((t) =>
    fs.existsSync(path.join(assets, "term-tip-" + t.key.replace(/^term-/, "") + ".webp")));
  assert.equal(present.length, 24);
  const allTermWebp = fs.readdirSync(assets).filter((n) => n.startsWith("term-tip-") && n.endsWith(".webp"));
  assert.equal(allTermWebp.length, 24, "exactly 24 solar-term badge assets");
});

test("only the tooltip sprite families remain in the manifest", () => {
  assert.equal(manifest.version, 1);
  const files = manifest.files;
  assert.ok(files && typeof files === "object");

  const legacy = Object.keys(files).filter((k) => k.includes("festival-decor-"));
  assert.deepEqual(legacy, [], "legacy shared festival-decor assets must not remain");
  const pond = Object.keys(files).filter((k) => k.includes("festival-pond-"));
  assert.deepEqual(pond, [], "pond-only decoration assets must not remain");

  for (const key of F.KEYS) {
    const tip = "assets/festival-tip-" + key + ".png";
    const entry = files[tip];
    assert.ok(entry, "missing manifest entry: " + tip);
    assert.equal(entry.width, 256);
    assert.equal(entry.height, 256);
    assert.ok(entry.webp && entry.webp.endsWith(".webp"), "missing webp mapping: " + tip);
    assert.equal(entry.webp, "assets/festival-tip-" + key + ".webp");
    assert.ok(fs.existsSync(path.join(web, entry.webp)), "missing webp file: " + entry.webp);
    assert.ok(fs.existsSync(path.join(web, tip)), "missing png source: " + tip);

    const theme = F.themeFor(key);
    assert.equal(theme.sprite, tip);
    assert.equal(theme.pondSprite, undefined);
  }
});

test("every festival has exactly one tooltip WebP asset", () => {
  const present = F.KEYS.filter((k) => fs.existsSync(path.join(assets, "festival-tip-" + k + ".webp")));
  assert.equal(present.length, F.KEYS.length);
  const allFestivalWebp = fs.readdirSync(assets).filter((n) => n.startsWith("festival-") && n.endsWith(".webp"));
  assert.equal(allFestivalWebp.length, F.KEYS.length, "no extra festival asset families");
});
