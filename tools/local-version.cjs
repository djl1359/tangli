"use strict";

// Local customization version keeper.
//
// The upstream updater only accepts strict x.y.z versions (see updater.js)
// and offers an update whenever the signed release is newer than the local
// version. Bumping the patch number gives local customizations a higher
// version than the official build, so the updater will not replace them.
//
// Baseline floor: whenever the official upstream baseline is upgraded and
// merged into this project, the local version is automatically raised to at
// least <baseline> + 1 patch (e.g. baseline 1.5.1 -> local >= 1.5.2). This
// keeps the customized edition strictly above the merged upstream version
// even when the previous local version came from an older series (1.4.23).
//
// Usage:
//   node tools/local-version.cjs            # bump only when watched code changed
//   node tools/local-version.cjs --force    # bump unconditionally
//   node tools/local-version.cjs --quiet    # suppress stdout
//   node tools/local-version.cjs --sync-fingerprint
//        # accept the current source as the same local version (no bump).
//        # Used when a change is folded into an already published version.
//
// The script is also invoked by start-tangli.cmd through Electron's bundled
// Node runtime, so it needs no separate Node.js installation.

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { readBaseline } = require("../upstream-baseline");
const { parseVersion, compareVersions } = require("../updater");

const root = path.resolve(__dirname, "..");
const stateFile = path.join(root, "local-version.json");
const pkgFile = path.join(root, "package.json");
const lockFile = path.join(root, "package-lock.json");

// Only locally customized source files are watched. package.json, the state
// file and this script itself are deliberately excluded to avoid self-triggered
// version bumps.
const watched = [
  "desk-input.cs",
  "main.js",
  "preload.js",
  "web/pond.js",
  "web/boss-character.js",
  "web/boss-dance.js",
  "web/style.css",
  "web/index.html",
  "web/ui.js",
  "web/journal-skin.js",
  "web/pond-clock.js",
  "web/butterfly-flight.js",
  "web/pond-wildlife.js",
  "test/journal-skin.test.cjs",
  "test/pond-clock.test.cjs",
  "test/butterfly-flight.test.cjs",
  "test/pond-wildlife.test.cjs",
  "dock/native.js",
  "dock/index-worker.js",
  "test/dock.test.cjs",
  "test/season-render.test.cjs",
  "test/butterfly-render.test.cjs",
  "test/clock-render.test.cjs",
  "web/friend-beauty-rest-v1.png",
  "web/friend-beauty-swim-v1.png",
  "web/friend-beauty-swim-cycle-v1.png",
  "web/friend-beauty-reaction-v1.png",
  "web/friend-beauty-reaction-rig-v1.png",
  "web/friend-beauty-mermaid-v1.png",
];
for (const prefix of ["merfolk", "swimsuit", "casual"]) {
  for (const kind of ["rest", "swim", "swim-cycle", "reaction", "reaction-rig", "mermaid"]) {
    watched.push(`web/friend-beauty-${prefix}-${kind}-v1.png`);
  }
}

function fingerprint() {
  const hash = crypto.createHash("sha256");
  for (const rel of watched) {
    let data;
    try {
      data = fs.readFileSync(path.join(root, rel));
    } catch (_) {
      data = Buffer.from("MISSING:" + rel, "utf8");
    }
    hash.update(rel);
    hash.update("\0");
    hash.update(data);
    hash.update("\0");
  }
  return hash.digest("hex");
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}

function setVersion(file, version) {
  const json = readJson(file);
  json.version = version;
  if (json.packages && json.packages[""]) json.packages[""].version = version;
  writeJson(file, json);
}

function bump(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version || ""));
  if (!match) throw new Error("版本号格式不正确：" + version);
  let major = Number(match[1]);
  let minor = Number(match[2]);
  let patch = Number(match[3]) + 1;
  if (patch > 99) { patch = 0; minor += 1; }
  if (minor > 99) { minor = 0; major += 1; }
  return `${major}.${minor}.${patch}`;
}

// 定制版的最低版本号：原版基线 + 1 个 patch（沿用 bump 的进位规则）。
// 例如官方基线 1.5.1 -> 1.5.2，1.5.99 -> 1.6.0。
function versionAboveBaseline(baseline) {
  const parts = parseVersion(baseline);
  if (!parts) return "";
  let [major, minor, patch] = parts;
  patch += 1;
  if (patch > 99) { patch = 0; minor += 1; }
  if (minor > 99) { minor = 0; major += 1; }
  return `${major}.${minor}.${patch}`;
}

// 统一决定下一个定制版号：指纹变化或 --force 时 +1，但绝不低于基线 +1。
function chooseVersion({ current, baseline, fingerprintChanged = false, force = false }) {
  const floor = versionAboveBaseline(baseline);
  const needBump = Boolean(fingerprintChanged || force);
  const candidate = needBump ? bump(current) : current;
  if (floor && compareVersions(candidate, floor) < 0) {
    return { next: floor, floor, reason: "baseline-floor" };
  }
  return { next: candidate, floor, reason: needBump ? "bump" : "keep" };
}

function recordBump(state, next, reason, fp) {
  state.version = next;
  state.fingerprint = fp;
  state.watched = watched.slice();
  state.count = (state.count || 0) + 1;
  const entry = { version: next, at: new Date().toISOString() };
  if (reason === "baseline-floor") entry.reason = reason;
  state.history = (state.history || []).concat([entry]).slice(-20);
  state.updatedAt = new Date().toISOString();
  writeJson(stateFile, state);
}

function main() {
  const args = new Set(process.argv.slice(2));
  const force = args.has("--force");
  const quiet = args.has("--quiet");
  const syncFingerprint = args.has("--sync-fingerprint");
  const say = (message) => { if (!quiet) console.log(message); };

  const fp = fingerprint();
  const baseline = readBaseline();
  const current = readJson(pkgFile).version;
  let state = null;
  try { state = readJson(stateFile); } catch (_) { /* first run */ }

  if (!state) {
    state = {
      version: current,
      fingerprint: fp,
      watched: watched.slice(),
      count: 0,
      history: [],
      updatedAt: new Date().toISOString(),
    };
    writeJson(stateFile, state);
    const decision = chooseVersion({ current, baseline, force });
    if (!force && !syncFingerprint && decision.reason !== "baseline-floor") {
      say(`LOCAL_VERSION baseline ${current} ${fp.slice(0, 12)}`);
      return;
    }
  }

  // Fold the current source into the existing version: accept the new
  // fingerprint without bumping package.json (used for in-place revisions
  // of an already published version). The baseline floor still applies.
  if (syncFingerprint) {
    const decision = chooseVersion({ current, baseline });
    const next = decision.next;
    if (next !== current) {
      setVersion(pkgFile, next);
      if (fs.existsSync(lockFile)) setVersion(lockFile, next);
      recordBump(state, next, decision.reason, fp);
      say(`LOCAL_VERSION floor ${current} -> ${next} (baseline ${baseline})`);
    } else {
      state.version = current;
      state.fingerprint = fp;
      state.watched = watched.slice();
      state.updatedAt = new Date().toISOString();
      writeJson(stateFile, state);
      say(`LOCAL_VERSION sync (no bump) ${current} ${fp.slice(0, 12)}`);
    }
    return;
  }

  const fingerprintChanged = state.fingerprint !== fp;
  const decision = chooseVersion({ current, baseline, fingerprintChanged, force });
  if (decision.next !== current) {
    setVersion(pkgFile, decision.next);
    if (fs.existsSync(lockFile)) setVersion(lockFile, decision.next);
    recordBump(state, decision.next, decision.reason, fp);
    const tag = decision.reason === "baseline-floor" ? "floor" : "bump";
    const suffix = decision.reason === "baseline-floor" ? ` (baseline ${baseline})` : "";
    say(`LOCAL_VERSION ${tag} ${current} -> ${decision.next} ${fp.slice(0, 12)}${suffix}`);
  } else {
    say(`LOCAL_VERSION unchanged ${current} ${fp.slice(0, 12)}`);
  }
}

if (require.main === module) main();

module.exports = { bump, versionAboveBaseline, chooseVersion, fingerprint, watched };
