(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FestivalCalendar = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";

  // 节日判定与主题表：浏览器与 Node 共用的纯函数模块。
  // 农历来自 ICU 的 chinese 日历（与 web/pond-clock.js 同一来源），
  // 节气日期来自 web/solar-term.js；不引入第三方农历库。
  // 生效窗口 = [当天 - 1 天, 当天 + days - 1]，按本地日历日比较，
  // 前 1 天为预热态 eve，其余为节庆态 festival；重叠时取 priority 最大者。
  // 24 节气也作为 term 类主题参与同一窗口与优先级规则，只是 priority 更低、
  // 徽章素材族不同，因此清明节与冬至仍由民俗节日主题覆盖。

  const DEFAULT_TZ = "Asia/Shanghai";
  const SolarTerm = (typeof window !== "undefined")
    ? (window.SolarTerm || null)
    : (typeof require === "function" ? require("./solar-term.js") : null);

  // kind: lunar = 农历固定月日；lunar-last = 腊月最后一日；
  //       term = 节气当日；gregorian = 公历固定月日。
  const FESTIVALS = Object.freeze([
    { key: "spring", name: "春节", kind: "lunar", month: 1, day: 1, days: 7, priority: 100, color: "#C4382E", greeting: "岁启新章 · 新春大吉", particle: "lantern" },
    { key: "chuxi", name: "除夕", kind: "lunar-last", days: 2, priority: 95, color: "#B5322C", greeting: "辞旧守岁 · 阖家团圆", particle: "spark" },
    { key: "lantern", name: "元宵节", kind: "lunar", month: 1, day: 15, days: 2, priority: 90, color: "#E2703A", greeting: "上元灯明 · 月满人圆", particle: "lantern" },
    { key: "longtaitou", name: "龙抬头", kind: "lunar", month: 2, day: 2, days: 1, priority: 60, color: "#2E8B7A", greeting: "龙抬首 · 万物生", particle: "petal" },
    { key: "shangsi", name: "上巳节", kind: "lunar", month: 3, day: 3, days: 1, priority: 40, color: "#D98BA6", greeting: "祓禊踏青 · 春水初生", particle: "petal" },
    { key: "qingming", name: "清明节", kind: "term", term: "清明", days: 3, priority: 85, color: "#5B8C4A", greeting: "气清景明 · 慎终追远", particle: "willow" },
    { key: "duanwu", name: "端午节", kind: "lunar", month: 5, day: 5, days: 3, priority: 85, color: "#3F7D55", greeting: "粽叶飘香 · 安康顺遂", particle: "leaf" },
    { key: "qixi", name: "七夕节", kind: "lunar", month: 7, day: 7, days: 1, priority: 60, color: "#D07C9B", greeting: "星河鹊影 · 七夕安好", particle: "star" },
    { key: "zhongyuan", name: "中元节", kind: "lunar", month: 7, day: 15, days: 1, priority: 30, color: "#6B7280", greeting: "月色澄明 · 寄思以静", particle: "lotus", solemn: true },
    { key: "midautumn", name: "中秋节", kind: "lunar", month: 8, day: 15, days: 3, priority: 90, color: "#C8902F", greeting: "月满人间 · 千里婵娟", particle: "osmanthus" },
    { key: "chongyang", name: "重阳节", kind: "lunar", month: 9, day: 9, days: 1, priority: 60, color: "#C08A2E", greeting: "菊黄登高 · 岁岁安康", particle: "chrysanthemum" },
    { key: "laba", name: "腊八节", kind: "lunar", month: 12, day: 8, days: 1, priority: 55, color: "#B4603E", greeting: "粥暖腊八 · 年味渐浓", particle: "grain" },
    { key: "xiaonian", name: "小年", kind: "lunar", month: 12, day: 23, days: 2, priority: 70, color: "#B93A32", greeting: "糖瓜粘灶 · 除尘迎新", particle: "window" },
    { key: "dongzhi", name: "冬至", kind: "term", term: "冬至", days: 1, priority: 65, color: "#6E8CA8", greeting: "一阳来复 · 冬至安暖", particle: "snow" },
    { key: "newyear", name: "元旦", kind: "gregorian", month: 1, day: 1, days: 3, priority: 50, color: "#C89B3C", greeting: "元启新岁 · 顺遂安康", particle: "star", optional: true },
    { key: "labour", name: "劳动节", kind: "gregorian", month: 5, day: 1, days: 5, priority: 50, color: "#B8892F", greeting: "耕耘有获 · 劳动光荣", particle: "grain", optional: true },
    { key: "nationalday", name: "国庆节", kind: "gregorian", month: 10, day: 1, days: 7, priority: 80, color: "#C0342B", greeting: "山河锦绣 · 家国长安", particle: "flag", optional: true },
  ]);

  // 24 节气也套用同一套「节日样」主题卡片。键统一加 term- 前缀，避免与
  // 清明节 / 冬至两个同名节日冲突；priority 20 低于全部民俗节日，因此
  // 清明、冬至仍走原有节日主题，其余 22 个节气由这里提供专属徽章与祝语。
  // 顺序与 web/solar-term.js 的 NAMES（黄经索引 0..23）一致，便于交叉校验。
  const TERM_THEMES = [
    { key: "term-chunfen", term: "春分", season: "春", color: "#3F8A67", greeting: "昼夜均分 · 燕子归来" },
    { key: "term-qingming", term: "清明", season: "春", color: "#5B8C4A", greeting: "气清景明 · 万物皆显" },
    { key: "term-guyu", term: "谷雨", season: "春", color: "#4E8C6A", greeting: "雨生百谷 · 春色将阑" },
    { key: "term-lixia", term: "立夏", season: "夏", color: "#C05A3E", greeting: "万物并秀 · 夏日初长" },
    { key: "term-xiaoman", term: "小满", season: "夏", color: "#B8892F", greeting: "麦粒渐满 · 小得盈满" },
    { key: "term-mangzhong", term: "芒种", season: "夏", color: "#A8762C", greeting: "有芒可种 · 不违农时" },
    { key: "term-xiazhi", term: "夏至", season: "夏", color: "#C4553B", greeting: "日长至极 · 一阴初生" },
    { key: "term-xiaoshu", term: "小暑", season: "夏", color: "#C9713E", greeting: "温风徐至 · 暑气渐升" },
    { key: "term-dashu", term: "大暑", season: "夏", color: "#B8433A", greeting: "炎蒸至极 · 静待秋声" },
    { key: "term-liqiu", term: "立秋", season: "秋", color: "#B98A3E", greeting: "凉风有信 · 一叶知秋" },
    { key: "term-chushu", term: "处暑", season: "秋", color: "#A8803C", greeting: "暑气至此 · 秋意渐生" },
    { key: "term-bailu", term: "白露", season: "秋", color: "#8C9B7A", greeting: "露凝而白 · 秋水澄明" },
    { key: "term-qiufen", term: "秋分", season: "秋", color: "#B0843C", greeting: "昼夜再均 · 桂子飘香" },
    { key: "term-hanlu", term: "寒露", season: "秋", color: "#8A7E52", greeting: "露气寒冷 · 菊有黄华" },
    { key: "term-shuangjiang", term: "霜降", season: "秋", color: "#A4653C", greeting: "霜华初降 · 秋色渐深" },
    { key: "term-lidong", term: "立冬", season: "冬", color: "#5C7A8C", greeting: "水始成冰 · 万物收藏" },
    { key: "term-xiaoxue", term: "小雪", season: "冬", color: "#6E8CA8", greeting: "雪未盛也 · 天地初寒" },
    { key: "term-daxue", term: "大雪", season: "冬", color: "#5D7694", greeting: "积雪盈尺 · 静候阳生" },
    { key: "term-dongzhi", term: "冬至", season: "冬", color: "#6E8CA8", greeting: "一阳来复 · 昼短情长" },
    { key: "term-xiaohan", term: "小寒", season: "冬", color: "#546E8A", greeting: "寒气渐深 · 梅香初动" },
    { key: "term-dahan", term: "大寒", season: "冬", color: "#4E6478", greeting: "岁寒至极 · 静待春回" },
    { key: "term-lichun", term: "立春", season: "春", color: "#4E8C5B", greeting: "东风解冻 · 万物始生" },
    { key: "term-yushui", term: "雨水", season: "春", color: "#5B8FA8", greeting: "好雨知时 · 润物无声" },
    { key: "term-jingzhe", term: "惊蛰", season: "春", color: "#6E8B4A", greeting: "春雷始鸣 · 蛰虫惊走" },
  ];

  const TERMS = Object.freeze(TERM_THEMES.map((t) => Object.freeze(Object.assign({}, t, {
    name: t.term, kind: "term", days: 1, priority: 20, category: "term",
    sprite: "assets/term-tip-" + t.key + ".png",
  }))));

  // 主题统一入口：节日与节气共用窗口、两态与优先级规则。
  const ENTRIES = Object.freeze(FESTIVALS.concat(TERMS));
  const KEYS = Object.freeze(FESTIVALS.map((f) => f.key));
  const TERM_KEYS = Object.freeze(TERMS.map((t) => t.key));
  const BY_KEY = new Map(ENTRIES.map((f) => [f.key, f]));

  const lunarFmtCache = new Map();
  const dayFmtCache = new Map();
  const indexCache = new Map();

  function lunarFmt(tz) {
    if (!lunarFmtCache.has(tz)) {
      lunarFmtCache.set(tz, new Intl.DateTimeFormat("zh-CN-u-ca-chinese", {
        timeZone: tz, month: "numeric", day: "numeric",
      }));
    }
    return lunarFmtCache.get(tz);
  }

  function dayFmt(tz) {
    if (!dayFmtCache.has(tz)) {
      dayFmtCache.set(tz, new Intl.DateTimeFormat("en-CA", {
        timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
      }));
    }
    return dayFmtCache.get(tz);
  }

  // 本地日历日标签 YYYY-MM-DD，字典序即日期序。
  function localDayKey(date, tz) {
    const parts = {};
    dayFmt(tz).formatToParts(date).forEach((p) => { parts[p.type] = p.value; });
    return parts.year + "-" + parts.month + "-" + parts.day;
  }

  // 纯日期标签的加减，不涉及时刻与时区换算。
  function shiftDayKey(key, delta) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ""));
    if (!m) return null;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) + Number(delta || 0) * 86400000);
    const pad = (n) => String(n).padStart(2, "0");
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }

  // ICU 的 numeric 月份在闰月带「闰」前缀，例如「闰6-1」。
  function lunarNumeric(date, tz) {
    const parts = {};
    lunarFmt(tz).formatToParts(date).forEach((p) => { parts[p.type] = p.value; });
    const month = String(parts.month || "");
    const day = Number(parts.day);
    const m = Number(month.replace(/\D/g, ""));
    if (!Number.isFinite(m) || !Number.isFinite(day)) return null;
    return { month: m, day, leap: /闰/.test(month) };
  }

  // 构建某公历年前后的「农历月日 -> 本地日历日」索引，每年每时区缓存一次。
  // 采样 UTC 正午，避免时区分界处的日期歧义；闰月不写入，节日按正统月日取。
  function lunarIndex(year, tz) {
    const cacheKey = year + "|" + tz;
    if (indexCache.has(cacheKey)) return indexCache.get(cacheKey);
    if (indexCache.size > 6) indexCache.clear();
    const byDate = new Map();
    let prev12Key = null;
    const last12 = [];
    const start = Date.UTC(year - 1, 11, 1, 12);
    for (let i = 0; i < 430; i++) {
      const date = new Date(start + i * 86400000);
      const key = localDayKey(date, tz);
      const p = lunarNumeric(date, tz);
      if (!p) continue;
      if (!p.leap) {
        const id = p.month + "-" + p.day;
        if (!byDate.has(id)) byDate.set(id, []);
        byDate.get(id).push(key);
      }
      if (p.month === 12 && !p.leap) prev12Key = key;
      else if (prev12Key) { last12.push(prev12Key); prev12Key = null; }
    }
    if (prev12Key) last12.push(prev12Key);
    byDate.set("12-last", last12);
    indexCache.set(cacheKey, byDate);
    return byDate;
  }

  // 同一农历月日在约 430 天窗口内可能出现两次，优先取本公历年内的，
  // 再取次年年初（腊月/正月节日）与上年年末。
  function pickYear(list, year) {
    if (!list || !list.length) return null;
    const y = String(year);
    return list.find((k) => k.slice(0, 4) === y) ||
      list.find((k) => k.slice(0, 4) === String(year + 1) && Number(k.slice(5, 7)) <= 2) ||
      list.find((k) => k.slice(0, 4) === String(year - 1) && Number(k.slice(5, 7)) === 12) || null;
  }

  function termDayKey(name, year, tz) {
    if (!SolarTerm || typeof SolarTerm.buildTerms !== "function") return null;
    const hit = SolarTerm.buildTerms(year).find((t) =>
      t.name === name && new Date(t.time).getUTCFullYear() === year);
    return hit ? localDayKey(new Date(hit.time), tz) : null;
  }

  function festivalDayKey(f, year, tz) {
    if (f.kind === "gregorian") {
      return shiftDayKey(String(year) + "-" + String(f.month).padStart(2, "0") + "-" + String(f.day).padStart(2, "0"), 0);
    }
    if (f.kind === "term") return termDayKey(f.term, year, tz);
    const idx = lunarIndex(year, tz);
    const id = f.kind === "lunar-last" ? "12-last" : f.month + "-" + f.day;
    return pickYear(idx.get(id), year);
  }

  // 主题键带 term- 前缀，素材文件名去掉该前缀：assets/term-tip-<拼音>.png。
  function termSprite(key) {
    return "assets/term-tip-" + String(key).replace(/^term-/, "") + ".png";
  }

  function themeFor(key) {
    const f = BY_KEY.get(key);
    if (!f) return null;
    const isTerm = f.category === "term";
    return {
      key: f.key, name: f.name, color: f.color, greeting: f.greeting,
      particle: f.particle || null, solemn: !!f.solemn, optional: !!f.optional,
      category: isTerm ? "term" : "festival", season: isTerm ? f.season : null,
      days: f.days, priority: f.priority,
      // 节日与节气各用一族圆徽章，互不复用。
      sprite: isTerm ? termSprite(f.key) : "assets/festival-tip-" + f.key + ".png",
    };
  }

  // 主入口：返回当前生效节日（含预热态），窗口外返回 null。
  function resolve(date, options) {
    const opts = options || {};
    const tz = opts.tz || DEFAULT_TZ;
    const target = date instanceof Date ? date : (date ? new Date(date) : new Date());
    if (Number.isNaN(target.getTime())) return null;
    const key = localDayKey(target, tz);
    const year = Number(key.slice(0, 4));
    const includeOptional = opts.includeOptional === true;
    const includeTerms = opts.includeTerms !== false;
    let best = null;
    for (const f of ENTRIES) {
      if (f.optional && !includeOptional) continue;
      if (f.category === "term" && !includeTerms) continue;
      const day = festivalDayKey(f, year, tz);
      if (!day) continue;
      const start = shiftDayKey(day, -1);
      const end = shiftDayKey(day, f.days - 1);
      if (!start || key < start || key > end) continue;
      if (!best || f.priority > best.priority) {
        best = {
          key: f.key, name: f.name, phase: key === start ? "eve" : "festival",
          dayIndex: Math.round((Date.parse(key + "T00:00:00Z") - Date.parse(day + "T00:00:00Z")) / 86400000),
          totalDays: f.days, priority: f.priority, dayKey: key, festivalDay: day,
          windowStart: start, windowEnd: end, tz,
          color: f.color, greeting: f.greeting, particle: f.particle || null,
          solemn: !!f.solemn, optional: !!f.optional,
          category: f.category === "term" ? "term" : "festival",
          season: f.category === "term" ? f.season : null,
          sprite: f.category === "term"
            ? termSprite(f.key)
            : "assets/festival-tip-" + f.key + ".png",
        };
      }
    }
    return best;
  }

  return {
    DEFAULT_TZ, FESTIVALS, TERMS, ENTRIES, KEYS, TERM_KEYS, themeFor, resolve,
    localDayKey, shiftDayKey, lunarNumeric, lunarIndex, festivalDayKey,
  };
});
