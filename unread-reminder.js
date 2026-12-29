"use strict";

// 未读消息持续提醒状态机（纯函数、无副作用），配合走马灯的无限循环滚动。
//
// 语义：微信 / QQ / 系统通知任一来源「有未读」就一直提醒，直到
//   1) 用户点击走马灯选择忽略（ignore），或
//   2) 收到已读信号（observe 传入 false），或
//   3) 超时兜底（expire，用于拿不到已读信号的降级模式）。
//
// 忽略只作用于「本轮未读」：同一批未读的重复信号不会重新提醒，但一旦
// 明确有新消息（observe 传入 fresh=true），立即解除忽略并开启新一轮。
// 每个来源互相独立，互不干扰。

const REMINDER_SOURCES = Object.freeze(["wechat", "qq", "system"]);
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000; // 降级模式的 10 分钟兜底
const UNREAD_TEXT = Object.freeze({
  wechat: "微信有未读消息 · 点击忽略",
  qq: "QQ有未读消息 · 点击忽略",
  system: "系统通知未读 · 点击忽略",
});

function unreadText(source) {
  return UNREAD_TEXT[String(source || "").toLowerCase()] || "有未读消息 · 点击忽略";
}

function createUnreadReminder(options) {
  const o = options || {};
  const timeoutMs = Number.isFinite(o.timeoutMs) && o.timeoutMs > 0 ? o.timeoutMs : DEFAULT_TIMEOUT_MS;
  // 已读信号去抖：托盘图标闪动会在「有未读/静默」之间快速交替，
  // 必须持续稳定一段时间才判定消息已读，否则持续提醒会反复中断。
  const clearDelayMs = Number.isFinite(o.clearDelayMs) && o.clearDelayMs > 0 ? o.clearDelayMs : 0;
  const keys = Array.isArray(o.sources) && o.sources.length ? o.sources.slice() : REMINDER_SOURCES.slice();
  const states = new Map();
  for (const key of keys) {
    states.set(key, { unread: false, ignored: false, since: 0, lastSignalAt: 0, generation: 0, clearSince: 0 });
  }

  // 未知来源归入 system（降级模式无法识别应用）。
  function normalize(source) {
    const key = String(source || "").toLowerCase();
    if (states.has(key)) return key;
    return states.has("system") ? "system" : null;
  }

  function snapshot() {
    const out = {};
    for (const [key, st] of states) {
      out[key] = { unread: st.unread, ignored: st.ignored, since: st.since,
        lastSignalAt: st.lastSignalAt, generation: st.generation, clearSince: st.clearSince };
    }
    return out;
  }

  return {
    // 上报一次未读信号。返回 { source, started, stopped, generation }：
    //   started  → 需要开始/重启走马灯提醒
    //   stopped  → 需要隐藏走马灯
    // options.fresh 表示「明确有新消息」：即使本轮已被忽略、或正在提醒，
    // 也解除忽略并开启新一轮；普通重复未读信号不会重启提醒。
    observe(source, unread, now, options) {
      const key = normalize(source);
      const idle = { source: key, started: false, stopped: false, generation: 0 };
      if (!key) return idle;
      const t = Number.isFinite(now) ? now : Date.now();
      const st = states.get(key);
      const wasActive = st.unread && !st.ignored;
      st.lastSignalAt = t;
      if (unread) {
        // 又出现未读信号：取消待确认的已读，避免闪动误判。
        st.clearSince = 0;
        if (options && options.fresh && st.unread) {
          // 新消息：解除忽略闩锁、重置本轮计时并重新播报。
          st.ignored = false;
          st.since = t;
          st.generation += 1;
          return { source: key, started: true, stopped: false, generation: st.generation };
        }
        // 从「已读」重新进入「未读」= 新一轮，解除此前的忽略。
        if (!st.unread) {
          st.unread = true;
          st.ignored = false;
          st.since = t;
          st.generation += 1;
        }
        return { source: key, started: !wasActive && !st.ignored,
          stopped: false, generation: st.generation };
      }
      // 已读信号需稳定 clearDelayMs 才生效（默认 0 = 立即）。
      if (clearDelayMs > 0 && wasActive) {
        if (!st.clearSince) { st.clearSince = t; return { source: key, started: false, stopped: false, generation: st.generation }; }
        if (t - st.clearSince < clearDelayMs) return { source: key, started: false, stopped: false, generation: st.generation };
      }
      // 清掉本轮状态。只有此前确实在提醒时才需要广播隐藏
      //（已忽略的提醒早已隐藏，不必重复广播）。
      const stopped = wasActive;
      st.unread = false;
      st.ignored = false;
      st.since = 0;
      st.clearSince = 0;
      return { source: key, started: false, stopped, generation: st.generation };
    },

    // 用户点击走马灯「忽略」。
    ignore(source, now) {
      const key = normalize(source);
      if (!key) return { source: key, stopped: false };
      const t = Number.isFinite(now) ? now : Date.now();
      const st = states.get(key);
      const wasActive = st.unread && !st.ignored;
      st.ignored = true;
      st.clearSince = 0;
      st.lastSignalAt = t;
      return { source: key, stopped: wasActive };
    },

    // 超时兜底：返回因超时而结束的来源列表。
    expire(now, options) {
      const t = Number.isFinite(now) ? now : Date.now();
      const limit = Number.isFinite(options?.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : timeoutMs;
      const out = [];
      for (const [key, st] of states) {
        if (st.unread && !st.ignored && t - st.since >= limit) {
          st.unread = false;
          st.ignored = false;
          st.since = 0;
          st.clearSince = 0;
          out.push(key);
        }
      }
      return out;
    },

    // 当前仍在提醒的来源列表。
    active() {
      const out = [];
      for (const [key, st] of states) if (st.unread && !st.ignored) out.push(key);
      return out;
    },

    isActive(source) {
      const key = normalize(source);
      if (!key) return false;
      const st = states.get(key);
      return !!(st.unread && !st.ignored);
    },

    state: snapshot,
    reset() {
      for (const st of states.values()) {
        st.unread = false; st.ignored = false; st.since = 0; st.lastSignalAt = 0; st.generation = 0; st.clearSince = 0;
      }
    },
  };
}

module.exports = { REMINDER_SOURCES, DEFAULT_TIMEOUT_MS, UNREAD_TEXT, unreadText, createUnreadReminder };
