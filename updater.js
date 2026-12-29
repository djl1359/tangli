"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { verifyFeed, httpsURL, MAX_MANIFEST_BYTES } = require("./update-feed");
const { createSettings } = require("./update-settings");
const UPDATE_CHANNEL = createSettings(require("./update-channel.json"));

const REPOSITORY = UPDATE_CHANNEL.repository;
const MAX_UPDATE_BYTES = 700 * 1024 * 1024;

function parseVersion(value) {
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(String(value || ""));
  if (!match) return null;
  const parts = match.slice(1).map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}

function compareVersions(left, right) {
  const a = parseVersion(left), b = parseVersion(right);
  if (!a || !b) throw new Error("版本号格式不正确");
  for (let index = 0; index < 3; index++) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
  }
  return 0;
}

function timedSignal(timeout) {
  const controller = new AbortController();
  const timer = Number.isFinite(timeout) && timeout > 0 ? setTimeout(() => controller.abort(), timeout) : null;
  if (timer && timer.unref) timer.unref();
  return { signal: controller.signal, done: () => { if (timer) clearTimeout(timer); } };
}

function parseDomesticRelease(envelope, currentVersion, channel) {
  if (!channel || typeof channel.publicKey !== "string") throw new Error("更新签名公钥尚未配置");
  const repository = httpsURL(channel.repository || REPOSITORY);
  const release = verifyFeed(envelope, channel.publicKey, { parseVersion, compareVersions, maxUpdateBytes: MAX_UPDATE_BYTES, currentVersion });
  if (!release) return null;
  return Object.freeze({ ...release,
    url: `${repository}/releases/download/${release.tag}/${release.name}`,
    releaseURL: `${repository}/releases/tag/${release.tag}`,
  });
}

async function boundedJSON(response, maxBytes) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new Error("更新信息过大");
  if (!response.body) throw new Error("更新信息为空");
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0, done = false;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) { done = true; break; }
      total += next.value.length;
      if (total > maxBytes) throw new Error("更新信息过大");
      chunks.push(Buffer.from(next.value));
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally { if (!done) await reader.cancel().catch(() => {}); }
}

async function checkFeed(fetch, currentVersion, timeout, channel, feedUrl) {
  const url = httpsURL(feedUrl);
  const timer = timedSignal(timeout);
  try {
    const response = await fetch(url, { headers: { "User-Agent": "Tangli-Updater" }, cache: "no-store", signal: timer.signal });
    // 定制版尚未为某个 Release 发布签名清单时返回 404，视为「暂无更新」而非故障。
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`检查更新失败（HTTP ${response.status}）`);
    const envelope = await boundedJSON(response, MAX_MANIFEST_BYTES * 2);
    return parseDomesticRelease(envelope, currentVersion, channel);
  } finally { timer.done(); }
}

async function checkForUpdate(fetch, currentVersion, timeout = 5000, channel = UPDATE_CHANNEL) {
  if (!channel || !channel.publicKey) throw new Error("更新签名公钥尚未配置");
  const feedUrls = Array.isArray(channel.feedUrls) ? channel.feedUrls : [channel.feedUrl];
  if (!feedUrls.length || feedUrls.length > 10) throw new Error("更新清单地址无效");
  const checks = feedUrls.map((url) => checkFeed(fetch, currentVersion, timeout, channel, url));
  const results = await Promise.allSettled(checks);
  const releases = results.filter((result) => result.status === "fulfilled" && result.value).map((result) => result.value);
  // Query concurrently so a stale mirror cannot hide a newer signed release.
  releases.sort((a, b) => compareVersions(b.version, a.version));
  if (releases.length) return releases[0];
  if (results.some((result) => result.status === "fulfilled")) return null;
  throw results[0].reason;
}

// 便携版增量包：本地正在运行的便携 EXE 与已签名清单按同样的分片边界切分，
// 只有哈希不同的分片才需要下载。返回可复用分片的索引；本地文件缺失、过短或
// 任一分片被改动时，该分片一律重新下载，绝不降低签名清单的校验强度。
async function reusableLocalParts(localFile, parts) {
  if (!localFile) return [];
  let handle;
  try { handle = await fs.promises.open(localFile, "r"); }
  catch (_) { return []; }
  const reusable = [];
  const buffer = Buffer.alloc(1024 * 1024);
  try {
    let offset = 0;
    for (let index = 0; index < parts.length; index++) {
      const size = parts[index].size;
      const hash = crypto.createHash("sha256");
      let read = 0;
      while (read < size) {
        const result = await handle.read(buffer, 0, Math.min(buffer.length, size - read), offset + read);
        if (!result.bytesRead) break;
        hash.update(buffer.subarray(0, result.bytesRead));
        read += result.bytesRead;
      }
      if (read === size && hash.digest("hex") === parts[index].sha256) reusable.push(index);
      offset += size;
    }
  } catch (_) { return reusable; }
  finally { await handle.close().catch(() => {}); }
  return reusable;
}

async function downloadSource(fetch, file, parts, verified, timer, idleTimeout, onProgress, options = {}) {
  const output = await fs.promises.open(file, "wx");
  const stop = new AbortController();
  const offsets = [];
  let cursor = 0, next = 0, firstError = null, lastPercent = -1, closed = false;
  for (const part of parts) { offsets.push(cursor); cursor += part.size; }
  const progress = parts.map(() => 0);
  const report = () => {
    const percent = Math.min(100, Math.floor(progress.reduce((sum, bytes) => sum + bytes, 0) * 100 / verified.size));
    if (percent !== lastPercent) { lastPercent = percent; onProgress(percent); }
  };

  async function downloadPart(part, index) {
    let lastError = null;
    for (const url of part.urls) {
      let reader = null, idleTimer = null;
      const idle = new AbortController();
      const resetIdle = () => {
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => idle.abort(), idleTimeout);
        if (idleTimer.unref) idleTimer.unref();
      };
      try {
        resetIdle();
        const signal = AbortSignal.any([timer.signal, stop.signal, idle.signal]);
        const response = await fetch(url, { headers: { "User-Agent": "Tangli-Updater" }, signal });
        if (!response.ok || !response.body) throw new Error(`下载更新失败（HTTP ${response.status}）`);
        const reported = Number(response.headers.get("content-length") || 0);
        if (reported && reported !== part.size) throw new Error("更新包大小与发行信息不一致");
        reader = response.body.getReader();
        const partHash = crypto.createHash("sha256");
        let partBytes = 0;
        while (true) {
          const result = await reader.read();
          if (result.done) break;
          resetIdle();
          const buffer = Buffer.from(result.value);
          if (partBytes + buffer.length > part.size) throw new Error("下载内容超过发行包大小");
          partHash.update(buffer);
          for (let offset = 0; offset < buffer.length;) {
            const written = await output.write(buffer, offset, buffer.length - offset, offsets[index] + partBytes + offset);
            if (!written.bytesWritten) throw new Error("无法写入更新包");
            offset += written.bytesWritten;
          }
          partBytes += buffer.length; progress[index] = partBytes; report();
        }
        reader = null;
        if (partBytes !== part.size || partHash.digest("hex") !== part.sha256) throw new Error("更新包校验失败，已保留原程序");
        return;
      } catch (error) {
        lastError = error;
        if (reader) await reader.cancel().catch(() => {});
        progress[index] = 0; report();
        if (timer.signal.aborted || stop.signal.aborted) throw error;
      } finally { if (idleTimer) clearTimeout(idleTimer); }
    }
    throw lastError || new Error("没有可用的更新下载地址");
  }

  // 把已确认与签名清单一致的本地分片写入输出文件，其余分片才走网络下载。
  // 复制失败时把这些分片退回下载队列，不影响最终的整体哈希校验。
  const reusable = new Set(options.localFile ? await reusableLocalParts(options.localFile, parts) : []);
  if (reusable.size) {
    let local = null;
    try {
      local = await fs.promises.open(options.localFile, "r");
      const buffer = Buffer.alloc(1024 * 1024);
      for (const index of reusable) {
        const size = parts[index].size;
        let written = 0;
        while (written < size) {
          const result = await local.read(buffer, 0, Math.min(buffer.length, size - written), offsets[index] + written);
          if (!result.bytesRead) throw new Error("本地程序分片读取失败");
          let sent = 0;
          while (sent < result.bytesRead) {
            const out = await output.write(buffer, sent, result.bytesRead - sent, offsets[index] + written + sent);
            if (!out.bytesWritten) throw new Error("无法写入更新包");
            sent += out.bytesWritten;
          }
          written += result.bytesRead;
        }
        progress[index] = written; report();
      }
    } catch (_) {
      for (const index of reusable) progress[index] = 0;
      report();
      reusable.clear();
    } finally { if (local) await local.close().catch(() => {}); }
  }
  if (typeof options.onDelta === "function" && reusable.size) options.onDelta(reusable.size, parts.length);
  const pending = parts.map((_part, index) => index).filter((index) => !reusable.has(index));

  async function worker() {
    while (!stop.signal.aborted && next < pending.length) {
      const index = pending[next++];
      try { await downloadPart(parts[index], index); }
      catch (error) {
        if (!firstError) firstError = error;
        stop.abort();
        return;
      }
    }
  }

  try {
    await Promise.all(Array.from({ length: Math.min(3, pending.length) }, () => worker()));
    if (firstError) throw firstError;
    await output.close(); closed = true;
    const hash = crypto.createHash("sha256");
    let total = 0, signature = Buffer.alloc(0);
    for await (const buffer of fs.createReadStream(file)) {
      if (signature.length < 2) signature = Buffer.concat([signature, buffer.subarray(0, 2 - signature.length)]);
      total += buffer.length; hash.update(buffer);
    }
    if (total !== verified.size || hash.digest("hex") !== verified.sha256) throw new Error("更新包校验失败，已保留原程序");
    if (signature.length !== 2 || signature.toString("ascii") !== "MZ") throw new Error("更新包不是有效的 Windows 程序");
  } finally {
    stop.abort();
    if (!closed) await output.close().catch(() => {});
  }
}

async function downloadUpdate(fetch, release, { tempRoot = os.tmpdir(), onProgress = () => {}, timeout = null,
  idleTimeout = 20000, channel = UPDATE_CHANNEL, localFile = "", onDelta = () => {} } = {}) {
  // Every source, including GitHub itself, must be bound to our signed manifest.
  if (!release || !release.signedEnvelope) throw new Error("更新信息缺少项目签名");
  const verified = parseDomesticRelease(release.signedEnvelope, "0.0.0", channel);
  if (!verified) throw new Error("更新信息无效");
  const dir = await fs.promises.mkdtemp(path.join(tempRoot, "tangli-update-"));
  const file = path.join(dir, "update.exe");
  const timer = timedSignal(timeout);
  let succeeded = false;
  try {
    const github = [{ urls: [verified.url], size: verified.size, sha256: verified.sha256 }];
    // 便携版优先下载「增量包」：只取与本地 EXE 不同的已签名分片；增量链路失败时
    // 依次回退到全量分片与 GitHub 完整包，三级来源都受同一份签名清单约束。
    const sources = verified.parts ? [
      Object.freeze({ parts: verified.parts, localFile }),
      Object.freeze({ parts: verified.parts, localFile: "" }),
      Object.freeze({ parts: github, localFile: "" }),
    ] : [Object.freeze({ parts: github, localFile: "" })];
    const errors = [];
    for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
      try {
        if (sourceIndex) onProgress(0);
        await downloadSource(fetch, file, sources[sourceIndex].parts, verified, timer, idleTimeout, onProgress,
          { localFile: sources[sourceIndex].localFile, onDelta });
        succeeded = true;
        return { file, dir, version: verified.version, sha256: verified.sha256 };
      } catch (error) {
        errors.push(error);
        await fs.promises.unlink(file).catch(() => {});
        if (timer.signal.aborted) break;
      }
    }
    throw errors[errors.length - 1];
  } finally {
    timer.done();
    if (!succeeded) {
      await fs.promises.unlink(file).catch(() => {});
      await fs.promises.rmdir(dir).catch(() => {});
    }
  }
}

module.exports = { MAX_UPDATE_BYTES, parseVersion, compareVersions, parseDomesticRelease, checkForUpdate, downloadUpdate, reusableLocalParts };
