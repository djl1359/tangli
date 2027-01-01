(function () {
  const NAMES = ["小满", "青团", "赤鲤", "墨白", "荷叶", "铃音", "黄金", "白金", "丹顶", "青花", "胭脂", "素雪", "金鳞", "碧波", "雨荷", "云锦", "琥珀", "月白", "朱砂", "松烟", "桃夭", "竹青", "兰舟", "星河", "晚霞", "朝露", "桂花", "荔枝", "石榴", "银杏"];
  const CITIES = [
    ["北京", 39.9042, 116.4074],
    ["上海", 31.2304, 121.4737],
    ["广州", 23.1291, 113.2644],
    ["深圳", 22.5431, 114.0579],
    ["杭州", 30.2741, 120.1551],
    ["成都", 30.5728, 104.0668],
  ];
  const COLORS = ["#e23b32", "#e0a12e", "#2b2b2b", "#6d8ea3"];
  const DEMO = [
    ["auto", "自动天气"],
    ["clear", "晴天"],
    ["wind", "大风"],
    ["rain", "下雨"],
    ["snow", "下雪"],
    ["drizzle", "雾雨"],
  ];

  const SEASONS = [
    ["auto", "自动季节"],
    ["spring", "春天"],
    ["summer", "夏天"],
    ["autumn", "秋天"],
    ["winter", "冬天"],
  ];

  const TIMES = PondLight.previews;

  const MOONS = [
    ["auto", "跟随日期"],
    ["crescent", "蛾眉月"],
    ["first", "上弦月"],
    ["full", "满月"],
    ["last", "下弦月"],
    ["waning", "残月"],
  ];

  const $ = (id) => document.getElementById(id);
  let place = null;
  let placeRevision = 0;
  let report = null;
  let demo = "auto";
  let musicOverride = "auto";
  let interactionOverride = "auto";
  let systemMusicPlaying = false;
  const rhythmKey = "bitan.music.rhythm";
  const fishInfoKey = "bitan.fish.info";
  const festivalKey = "bitan.festival.enabled";
  const festivalOptionalKey = "bitan.festival.optional";
  const festivalTermsKey = "bitan.festival.terms";
  const festivalPanelKey = "bitan.festival.panel";
  const festivalPanelOpacityKey = "bitan.festival.panel.opacity";
  const festivalPanelEdgeKey = "bitan.festival.panel.edge";
  const festivalPanelVerticalKey = "bitan.festival.panel.vertical";
  const festivalPanelTermIconKey = "bitan.festival.panel.termIcon";
  const festivalPanelTermIconStyles = ["seal", "lantern", "emoji", "none"];
  const festivalPanelTermNameKey = "bitan.festival.panel.termName";
  const festivalPanelTermNameStyles = ["calligraphy", "art"];
  const festivalPanelDefaultOpacity = 88;
  const festivalPanelDefaultEdge = 0;
  const skin = () => window.journalSkin;
  const clockSkin = () => window.PondClock;
  let rhythmEnabled = true;
  try { rhythmEnabled = localStorage.getItem(rhythmKey) !== "0"; } catch (_) { /* Use the default. */ }
  function setRhythmEnabled(value) {
    rhythmEnabled = value;
    $("music-rhythm").checked = rhythmEnabled;
    Pond.setMusicRhythmEnabled(rhythmEnabled);
    applyMusicShow();
    if (window.systemMusic && window.systemMusic.setRhythmEnabled) window.systemMusic.setRhythmEnabled(rhythmEnabled).catch(() => {});
  }
  function applyMusicShow() {
    const previewing = musicOverride !== "auto" || interactionOverride !== "auto";
    Pond.setMusicPlaying(previewing || (rhythmEnabled && systemMusicPlaying));
    Pond.setMusicFormation(PondPerformance.formations.includes(musicOverride) ? musicOverride : "auto");
    if (Pond.setDuetMove) Pond.setDuetMove(interactionOverride === "show" ? "auto" : interactionOverride);
  }
  let tool = "brush";
  let color = COLORS[0];
  let flipped = false;
  let drawing = false;
  let lastPt = null;
  let wallpaperOn = false;
  function setWallpaperMode(on) {
    wallpaperOn = !!on;
    document.body.classList.toggle("wallpaper-mode", wallpaperOn);
  }
  const view = $("koi-view");
  const speciesPicker = $("custom-fish-species");
  const fishDrafts = new Map();
  let pattern;

  function draftFor(species) {
    if (!fishDrafts.has(species)) {
      const layer = document.createElement("canvas");
      layer.width = view.width;
      layer.height = view.height;
      fishDrafts.set(species, layer);
    }
    return fishDrafts.get(species);
  }

  function weatherName(code) {
    const map = {
      0: "晴", 1: "多云", 2: "多云", 3: "阴", 45: "雾", 48: "雾",
      51: "毛毛雨", 53: "毛毛雨", 55: "毛毛雨", 56: "冻雨", 57: "冻雨",
      61: "小雨", 63: "中雨", 65: "大雨", 66: "冻雨", 67: "冻雨",
      71: "小雪", 73: "中雪", 75: "大雪", 77: "雪",
      80: "阵雨", 81: "阵雨", 82: "强阵雨", 85: "阵雪", 86: "阵雪",
      95: "雷雨", 96: "雷雨", 99: "雷雨",
    };
    return map[code] || "多云";
  }

  function weatherEffect(code) {
    if ([71, 73, 75, 77, 85, 86].indexOf(code) >= 0) return "snow";
    if ([51, 53, 55, 56, 57].indexOf(code) >= 0) return "drizzle";
    if ([45, 48].indexOf(code) >= 0) return "fog";
    if ([61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].indexOf(code) >= 0) return "rain";
    return "clear";
  }

  function cleanName(name) {
    return String(name || "").replace(/[<>]/g, "").trim().slice(0, 14);
  }

  function randomName() {
    return NAMES[Math.floor(Math.random() * NAMES.length)];
  }

  function toast(text, duration = 2200) {
    const el = $("toast");
    el.textContent = text;
    el.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add("hidden"), duration);
  }

  function openOverlay(id) {
    $(id).classList.remove("hidden");
    $("demo-menu").classList.add("hidden");
    $("menu").classList.add("hidden");
  }

  function closeOverlay(id) {
    $(id).classList.add("hidden");
  }

  let lastReportedHour = null;
  function clockTick() {
    window.pondJournal.tick();
    const tz = (place && place.tz) || "Asia/Shanghai";
    let parts;
    try {
      parts = {};
      new Intl.DateTimeFormat("zh-CN", {
        timeZone: tz,
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        weekday: "long",
        month: "numeric",
        day: "numeric",
      }).formatToParts(new Date()).forEach((p) => { parts[p.type] = p.value; });
    } catch (err) {
      parts = {};
      new Intl.DateTimeFormat("zh-CN", {
        hour: "2-digit", minute: "2-digit", hour12: false,
        weekday: "long", month: "numeric", day: "numeric",
      }).formatToParts(new Date()).forEach((p) => { parts[p.type] = p.value; });
    }
    const hh = String(parts.hour || "0").padStart(2, "0");
    const mm = String(parts.minute || "0").padStart(2, "0");
    $("clock").textContent = hh + ":" + mm;
    $("date-label").textContent = (parts.month || "") + "月" + (parts.day || "") + "日 " + (parts.weekday || "");
    $("tz-label").textContent = tz.indexOf("Shanghai") >= 0 ? "北京时间" : "当地时间";
    if (window.Pond && Pond.setClock) Pond.setClock(tz);
    const hour = Number(hh);
    if (hour !== lastReportedHour && window.scenePreview?.hour) {
      lastReportedHour = hour;
      window.scenePreview.hour(hour);
    }
  }

  function renderDays() {
    const box = $("days");
    box.textContent = "";
    const daily = report && report.daily;
    if (!daily) return;
    ["今天", "明天", "后天"].forEach((label, i) => {
      const day = document.createElement("div");
      day.className = "day";
      const b = document.createElement("b");
      b.textContent = label;
      const em = document.createElement("em");
      em.textContent = weatherName(daily.weather_code[i]);
      const span = document.createElement("span");
      const lo = Math.round(daily.temperature_2m_min[i]);
      const hi = Math.round(daily.temperature_2m_max[i]);
      span.textContent = lo + " / " + hi + "°";
      day.appendChild(b);
      day.appendChild(em);
      day.appendChild(span);
      box.appendChild(day);
    });
  }

  function applyAtmosphere() {
    const code = report && report.current ? report.current.weather_code : 0;
    const wind = report && report.current ? report.current.wind_speed_10m : 0;
    let effect = demo === "auto" ? weatherEffect(code) : demo;
    if (demo === "auto" && effect === "clear" && wind >= 32) effect = "wind";
    const temperature = report && report.current && report.current.temperature_2m;
    const overcast = demo === "auto" && [1, 2, 3].includes(code);
    Pond.setAtmosphere({ effect, overcast, wind: demo === "wind" ? 40 : wind,
      tz: (place && place.tz) || "Asia/Shanghai", latitude: place ? place.lat : null,
      temperature: temperature == null ? null : Number(temperature) });
  }

  function renderWeather() {
    if (!report || !report.current) {
      $("now-label").textContent = "天气暂时不可用";
      return;
    }
    const temp = Math.round(report.current.temperature_2m);
    $("place-label").textContent = place ? place.name : "未知城市";
    $("now-label").textContent = weatherName(report.current.weather_code) + " · " + temp + "°C";
    const at = report.fetchedAt ? new Date(report.fetchedAt) : new Date();
    const hh = String(at.getHours()).padStart(2, "0");
    const mm = String(at.getMinutes()).padStart(2, "0");
    $("updated").textContent = hh + ":" + mm + " 更新 · 每半小时刷新";
    renderDays();
    applyAtmosphere();
    markChips();
  }

  async function loadWeather() {
    if (!place) return;
    const requested = { lat: place.lat, lon: place.lon };
    const isCurrent = () => {
      if (!place || place.lat !== requested.lat || place.lon !== requested.lon) return false;
      try {
        const selected = JSON.parse(localStorage.getItem("bitan.place") || "null");
        return !selected || (Number(selected.lat) === requested.lat && Number(selected.lon) === requested.lon);
      } catch (_) { return true; }
    };
    $("now-label").textContent = "正在获取天气…";
    const url = "https://api.open-meteo.com/v1/forecast?latitude=" + requested.lat +
      "&longitude=" + requested.lon +
      "&current=temperature_2m,weather_code,wind_speed_10m" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=3";
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error("status " + res.status);
      const nextReport = await res.json();
      if (!isCurrent()) return;
      report = nextReport;
      report.fetchedAt = Date.now();
      if (report.timezone && place.tz !== report.timezone) { place.tz = report.timezone; savePlace(); }
      try { localStorage.setItem("bitan.weather", JSON.stringify({ place, report })); } catch (err) { /* ignore */ }
      renderWeather();
      clockTick();
    } catch (err) {
      if (!isCurrent()) return;
      $("now-label").textContent = "暂时连不上天气服务";
      if (report) renderDays();
    }
  }

  function savePlace() {
    try { localStorage.setItem("bitan.place", JSON.stringify(place)); } catch (err) { /* ignore */ }
  }

  async function usePlace(next) {
    placeRevision++;
    place = {
      name: next.name,
      lat: Number(next.lat),
      lon: Number(next.lon),
      tz: next.tz || "Asia/Shanghai",
    };
    savePlace();
    $("place-label").textContent = place.name;
    $("use-geo").checked = false;
    markChips();
    closeOverlay("overlay-city");
    applyAtmosphere();
    clockTick();
    await loadWeather();
  }

  function markChips() {
    document.querySelectorAll("#city-chips button").forEach((btn) => {
      btn.classList.toggle("on", place && btn.dataset.name === place.name);
    });
  }

  let citySearchRevision = 0;

  // Offline index first: every domestic city (including Taiwan) resolves instantly in Chinese.
  // Open-Meteo geocoding only adds international results when the local index has fewer than six hits.
  async function searchCity() {
    const q = $("city-input").value.trim();
    const box = $("city-results");
    box.textContent = "";
    if (!q) return;
    const revision = ++citySearchRevision;
    const cities = window.PondCities;
    const local = cities ? cities.search(q, 8) : [];
    const key = (row) => (cities ? cities.key(row.name) : row.name);
    const shown = (row) => local.some((hit) => key(hit) === key(row) || near(hit, row));
    renderCityResults(box, local);
    // A pinyin query with an exact local hit does not need Open-Meteo's fuzzy matches.
    if (local.length >= 6 || (/^[a-z]+$/i.test(q) && local.length && local[0].score <= 2)) return;
    // International results arrive later; a level-1 exact hit (or an exact pinyin match) stays above them.
    try {
      const remote = await fetchRemoteCities(q, 6);
      if (revision !== citySearchRevision) return;
      const fresh = remote.filter((row) => !shown(row));
      const localFirst = local.length && (local[0].score === 0 || local[0].score === 2);
      renderCityResults(box, (localFirst ? local.concat(fresh) : fresh.concat(local)).slice(0, 8));
    } catch (err) {
      if (revision !== citySearchRevision) return;
      if (!local.length) renderCityResults(box, [], "搜索失败，请稍后再试");
    }
  }

  // Same place under a different script or spelling (Suqian / 宿迁市): roughly 20 km apart.
  function near(a, b) {
    const dy = a.latitude - b.latitude;
    const dx = (a.longitude - b.longitude) * Math.cos((a.latitude * Math.PI) / 180);
    return Math.hypot(dx, dy) < 0.2;
  }

  function fetchRemoteCities(q, count) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const url = "https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(q) +
      "&count=" + count + "&language=zh&format=json";
    return fetch(url, { signal: controller.signal })
      .then((res) => res.json())
      .then((data) => (data.results || []).map((row) => ({
        name: row.name, admin1: row.admin1 || "", latitude: row.latitude, longitude: row.longitude, timezone: row.timezone,
      })))
      .finally(() => clearTimeout(timer));
  }

  function renderCityResults(box, rows, emptyMessage) {
    box.textContent = "";
    if (!rows.length) {
      const empty = document.createElement("div");
      empty.className = "fine";
      empty.textContent = emptyMessage || "没有找到这个城市";
      box.appendChild(empty);
      return;
    }
    rows.forEach((row) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = row.label || (row.name + (row.admin1 ? " · " + row.admin1 : ""));
      btn.addEventListener("click", () => usePlace({
        name: row.name,
        lat: row.latitude,
        lon: row.longitude,
        tz: row.timezone,
      }));
      box.appendChild(btn);
    });
  }

  async function useHere() {
    const revision = ++placeRevision;
    $("place-label").textContent = "正在定位…";
    $("use-geo").checked = true;
    try {
      const pos = await new Promise((resolve, reject) => {
        if (!navigator.geolocation) { reject(new Error("no geo")); return; }
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 6000, maximumAge: 600000 });
      });
      if (revision !== placeRevision) return;
      let name = "当前位置";
      try {
        const rev = await fetch("https://geocoding-api.open-meteo.com/v1/reverse?latitude=" + pos.coords.latitude + "&longitude=" + pos.coords.longitude + "&language=zh&format=json");
        if (rev.ok) {
          const data = await rev.json();
          if (data.results && data.results[0]) name = data.results[0].name;
        }
      } catch (err) { /* 没有逆地理也没关系 */ }
      if (revision !== placeRevision) return;
      let tz;
      const cities = window.PondCities;
      if (cities) {
        const local = cities.resolvePlace(name, pos.coords.latitude, pos.coords.longitude, 120);
        if (local) { name = local.name; tz = local.timezone; }
      }
      await usePlace({ name, lat: pos.coords.latitude, lon: pos.coords.longitude, tz });
      if (placeRevision === revision + 1) $("use-geo").checked = true;
      return;
    } catch (err) { if (revision !== placeRevision) return; /* 继续用网络位置 */ }
    try {
      const res = await fetch("https://ipwho.is/");
      const data = await res.json();
      if (revision !== placeRevision) return;
      if (!data.success) throw new Error("ip");
      let name = data.city || "当前位置";
      let lat = data.latitude;
      let lon = data.longitude;
      let tz = data.timezone && data.timezone.id;
      const cities = window.PondCities;
      if (cities && ["CN", "TW", "HK", "MO"].indexOf(data.country_code) >= 0) {
        const local = cities.resolvePlace(name, lat, lon);
        if (local) { name = local.name; lat = local.latitude; lon = local.longitude; tz = local.timezone; }
      } else {
        try {
          const found = await fetch("https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(name) + "&count=1&language=zh&format=json");
          const json = await found.json();
          if (json.results && json.results[0]) {
            name = json.results[0].name;
            lat = json.results[0].latitude;
            lon = json.results[0].longitude;
          }
        } catch (err) { /* 用原始坐标 */ }
      }
      if (revision !== placeRevision) return;
      await usePlace({ name, lat, lon, tz });
      if (placeRevision === revision + 1) $("use-geo").checked = true;
    } catch (err) {
      if (revision !== placeRevision) return;
      $("use-geo").checked = false;
      toast("没有拿到位置，可以手动选一个城市");
      if (!place) await usePlace({ name: "杭州", lat: 30.2741, lon: 120.1551 });
    }
  }

  function fishCountInput() {
    return Object.fromEntries(PondFish.species.map((item) => [item.id, $("fish-count-" + item.id).value]));
  }

  function refreshFishCountStatus() {
    const result = PondFish.validate(fishCountInput());
    const status = $("fish-count-status");
    status.textContent = result.ok ? `普通鱼共 ${result.total} 条，上限 ${PondFish.maxTotal} 条，自绘鱼另计。` : result.error;
    status.classList.toggle("error", !result.ok);
    $("fish-save").disabled = !result.ok;
  }

  function showFishSize(size) {
    $("fish-size").value = String(size);
    $("fish-size").setAttribute("aria-valuetext", size + "%");
    $("fish-size-value").value = size + "%";
    $("fish-size-down").disabled = size <= PondFish.size.min;
    $("fish-size-up").disabled = size >= PondFish.size.max;
  }

  function renderJournalSkin() {
    const api = skin();
    if (!api) return;
    const state = api.read();
    const box = $("journal-skin-swatches");
    if (box) {
      box.textContent = "";
      api.PRESETS.forEach((preset) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "journal-skin-swatch" + (preset.value.toLowerCase() === state.color.toLowerCase() ? " on" : "");
        button.style.background = preset.value;
        button.title = preset.name;
        button.setAttribute("aria-label", "池畔小记颜色：" + preset.name);
        button.addEventListener("click", () => {
          api.write(preset.value, $("journal-skin-opacity").valueAsNumber);
          api.apply();
          renderJournalSkin();
          $("journal-skin-status").textContent = "已应用";
        });
        box.appendChild(button);
      });
    }
    const color = $("journal-skin-color");
    if (color) color.value = state.color;
    const opacity = $("journal-skin-opacity");
    if (opacity) opacity.value = String(state.opacity);
    const output = $("journal-skin-opacity-value");
    if (output) output.textContent = state.opacity + "%";
    const status = $("journal-skin-status");
    if (status) status.textContent = "";
  }

  function renderClockSkin() {
    const api = clockSkin();
    if (!api || !api.readSkin) return;
    const state = api.readSkin();
    const fontSelect = $("clock-skin-font");
    if (fontSelect) {
      if (!fontSelect.options.length && api.FONTS) {
        api.FONTS.forEach((font) => {
          const option = document.createElement("option");
          option.value = font.value;
          option.textContent = font.name;
          fontSelect.appendChild(option);
        });
      }
      if (state.font !== undefined) fontSelect.value = state.font;
    }
    const sizeRange = $("clock-skin-size");
    if (sizeRange) {
      if (api.MIN_SIZE !== undefined) sizeRange.min = String(api.MIN_SIZE);
      if (api.MAX_SIZE !== undefined) sizeRange.max = String(api.MAX_SIZE);
      if (state.size !== undefined) sizeRange.value = String(state.size);
    }
    const sizeOutput = $("clock-skin-size-value");
    if (sizeOutput && state.size !== undefined) sizeOutput.textContent = state.size + "%";
    const box = $("clock-skin-swatches");
    if (box) {
      box.textContent = "";
      api.PRESETS.forEach((preset) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "journal-skin-swatch" + (preset.value.toLowerCase() === state.color.toLowerCase() ? " on" : "");
        button.style.background = preset.value;
        button.title = preset.name;
        button.setAttribute("aria-label", "水底时钟颜色：" + preset.name);
        button.addEventListener("click", () => {
          api.writeSkin(preset.value, $("clock-skin-opacity").valueAsNumber);
          renderClockSkin();
          $("clock-skin-status").textContent = "已应用";
        });
        box.appendChild(button);
      });
    }
    const color = $("clock-skin-color");
    if (color) color.value = state.color;
    const opacity = $("clock-skin-opacity");
    if (opacity) opacity.value = String(state.opacity);
    const output = $("clock-skin-opacity-value");
    if (output) output.textContent = state.opacity + "%";
    const status = $("clock-skin-status");
    if (status) status.textContent = "";
  }

  function renderClockDisplay() {
    const api = clockSkin();
    if (!api || !api.readDisplay) return;
    const state = api.readDisplay();
    const rows = [
      { key: "date", enabled: state.dateEnabled, format: state.dateFormat, formats: api.DATE_FORMATS },
      { key: "time", enabled: state.timeEnabled, format: state.timeFormat, formats: api.TIME_FORMATS },
      { key: "lunar", enabled: state.lunarEnabled, format: state.lunarFormat, formats: api.LUNAR_FORMATS },
    ];
    for (const row of rows) {
      const toggle = $("clock-" + row.key + "-enabled");
      const select = $("clock-" + row.key + "-format");
      if (!toggle || !select) continue;
      if (!select.options.length) {
        for (const item of row.formats) select.appendChild(new Option(item.name, item.value));
      }
      toggle.checked = row.enabled;
      select.value = row.format;
      select.disabled = !row.enabled;
    }
    const status = $("clock-display-status");
    if (status) status.textContent = "";
  }

  let noticeSettingsCache = null;
  const NOTICE_LAYOUT_CONTROLS = [
    ["notice-left", "notice-left-value", "leftRatio", (v) => Math.round(v * 100) + "%"],
    ["notice-top", "notice-top-value", "topRatio", (v) => Math.round(v * 100) + "%"],
    ["notice-width", "notice-width-value", "widthRatio", (v) => Math.round(v * 100) + "%"],
    ["notice-font", "notice-font-value", "fontSizePx", (v) => Math.round(v) + "px"],
  ];

  function syncNoticeOutputs() {
    const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
    set("notice-repeats-value", ($("notice-repeats")?.value || "5") + " 次");
    for (const [id, outputId, key, format] of NOTICE_LAYOUT_CONTROLS) {
      const input = $(id);
      if (input && $(outputId)) $(outputId).textContent = format(Number(input.value));
    }
    set("notice-countdown-value", ($("notice-countdown")?.value || "10") + " 分钟");
  }

  function applyNoticeSettingsUI(cfg) {
    if (!cfg) return;
    noticeSettingsCache = cfg;
    const enabled = $("notice-enabled"), speed = $("notice-speed"), repeats = $("notice-repeats");
    if (enabled) enabled.checked = cfg.enabled !== false;
    if (speed) speed.value = ["slow", "normal", "fast"].includes(cfg.speed) ? cfg.speed : "normal";
    if (repeats) repeats.value = String(Math.min(10, Math.max(1, Number(cfg.repeats) || 5)));
    const layout = cfg.effectiveLayout || cfg.layout || {};
    for (const [id, , key, format] of NOTICE_LAYOUT_CONTROLS) {
      const input = $(id);
      if (!input) continue;
      const scale = key.endsWith("Ratio") ? 100 : 1;
      const min = Number(input.min), max = Number(input.max);
      const value = Number(layout[key]);
      input.value = String(Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value * scale))) : min);
    }
    const countdown = $("notice-countdown");
    if (countdown) {
      const minutes = Math.round((Number(cfg.countdownMs) || 600000) / 60000);
      countdown.value = String(Math.min(Number(countdown.max), Math.max(Number(countdown.min), minutes)));
    }
    for (const input of document.querySelectorAll("[data-notice-source]")) {
      input.checked = cfg.sources ? cfg.sources[input.dataset.noticeSource] !== false : true;
      input.disabled = enabled ? !enabled.checked : false;
    }
    const resolution = $("notice-resolution");
    if (resolution) resolution.textContent = cfg.resolution
      ? `当前分辨率 ${cfg.resolution} 的校准值单独保存，不展示消息正文；设置立即生效。`
      : "仅显示来源与短提示，不展示消息正文；校准值按当前分辨率单独保存，设置立即生效。";
    syncNoticeOutputs();
  }

  function renderNoticeSettings() {
    if (!$("notice-enabled") || !window.noticeSettings) return;
    Promise.resolve(window.noticeSettings.get()).then((cfg) => {
      applyNoticeSettingsUI(cfg);
      if ($("notice-status")) $("notice-status").textContent = "";
    }).catch(() => {});
  }

  function collectNoticeSettings() {
    const sources = {};
    for (const input of document.querySelectorAll("[data-notice-source]")) {
      sources[input.dataset.noticeSource] = input.checked;
    }
    const layout = { heightPx: noticeSettingsCache?.layout?.heightPx || 44 };
    for (const [id, , key] of NOTICE_LAYOUT_CONTROLS) {
      const scale = key.endsWith("Ratio") ? 100 : 1;
      layout[key] = (Number($(id)?.value) || 0) / scale;
    }
    return {
      enabled: $("notice-enabled").checked, sources,
      speed: $("notice-speed").value, repeats: Number($("notice-repeats").value) || 5,
      layout,
      countdownMs: (Number($("notice-countdown")?.value) || 10) * 60000,
      calibrations: noticeSettingsCache?.calibrations || {},
    };
  }

  function renderWechatSettings() {
    const enabled = $("wechat-enabled"), detail = $("wechat-detail"), status = $("wechat-status");
    if (!enabled || !detail || !window.wechatSettings) return;
    Promise.resolve(window.wechatSettings.get()).then((cfg) => {
      if (!cfg) return;
      enabled.checked = cfg.enabled !== false;
      detail.checked = cfg.detail === true;
      detail.disabled = !enabled.checked;
      if (status) status.textContent = "";
    }).catch(() => {});
  }

  function renderFishSettings() {
    renderJournalSkin();
    renderClockSkin();
    renderClockDisplay();
    renderNoticeSettings();
    renderWechatSettings();
    $("boss-visible").checked = Pond.bossVisible();
    $("friend-visible").checked = Pond.friendVisible();
    $("performance-mode").value = Pond.getPerformanceMode();
    document.querySelectorAll('input[name="boss-outfit"]').forEach((el) => { el.checked = el.value === Pond.bossOutfit(); });
    document.querySelectorAll('input[name="friend-outfit"]').forEach((el) => { el.checked = el.value === Pond.friendOutfit(); });
    const beautySelected = Pond.friendOutfit() === "beauty";
    $("beauty-style-setting").hidden = !beautySelected;
    document.querySelectorAll('input[name="beauty-style"]').forEach((el) => {
      el.disabled = !beautySelected;
      el.checked = el.value === Pond.friendBeautyStyle();
    });
    $("outfit-status").textContent = "";
    $("friend-outfit-status").textContent = "";
    $("beauty-style-status").textContent = "";
    const counts = Pond.getFishCounts();
    showFishSize(Pond.getFishSize());
    const box = $("fish-counts");
    box.textContent = "";
    PondFish.species.forEach((item) => {
      const row = document.createElement("div"); row.className = "fish-row";
      const portrait = document.createElement("div"); portrait.className = "fish-portrait";
      const img = document.createElement("img"); img.alt = ""; img.src = Pond.fishThumbnail(item.id);
      portrait.appendChild(img);
      const description = document.createElement("div");
      const name = document.createElement("div"); name.className = "fish-name"; name.textContent = item.name;
      const detail = document.createElement("div"); detail.className = "fish-detail"; detail.textContent = item.detail;
      description.append(name, detail);
      const stepper = document.createElement("div"); stepper.className = "fish-stepper";
      const minus = document.createElement("button"); minus.type = "button"; minus.textContent = "−"; minus.setAttribute("aria-label", "减少" + item.name);
      const input = document.createElement("input"); input.type = "number"; input.id = "fish-count-" + item.id;
      input.min = "0"; input.max = String(PondFish.maxPerSpecies); input.step = "1"; input.value = String(counts[item.id]);
      input.setAttribute("aria-label", item.name + "数量"); input.setAttribute("inputmode", "numeric");
      const plus = document.createElement("button"); plus.type = "button"; plus.textContent = "+"; plus.setAttribute("aria-label", "增加" + item.name);
      minus.addEventListener("click", () => { input.value = String(Math.max(0, (Number(input.value) || 0) - 1)); refreshFishCountStatus(); });
      plus.addEventListener("click", () => { input.value = String(Math.min(PondFish.maxPerSpecies, (Number(input.value) || 0) + 1)); refreshFishCountStatus(); });
      input.addEventListener("input", refreshFishCountStatus);
      stepper.append(minus, input, plus);
      row.append(portrait, description, stepper); box.appendChild(row);
    });
    refreshFishCountStatus();
    const upstreamEl = $("version-upstream"), localEl = $("version-local");
    if (upstreamEl && localEl) {
      upstreamEl.textContent = "—";
      localEl.textContent = "—";
      Promise.resolve(window.appVersions?.get?.()).then((v) => {
        if (!v) return;
        upstreamEl.textContent = "v" + (v.upstream || "—");
        localEl.textContent = "v" + (v.local || "—");
      }).catch(() => {});
    }
  }

  function openFishSettings() {
    renderFishSettings();
    openOverlay("overlay-fish");
    $("fish-counts").closest(".fish-settings-body").scrollTop = 0;
  }

  function renderRank() {
    const data = Pond.getRanking();
    const list = $("rank-list");
    list.textContent = "";
    data.list.forEach((fish, index) => {
      const li = document.createElement("li");
      const who = document.createElement("div");
      who.className = "who";
      const no = document.createElement("span");
      no.className = "no";
      no.textContent = String(index + 1).padStart(2, "0");
      const mini = document.createElement("i");
      mini.className = "mini";
      mini.style.background = fish.color;
      const text = document.createElement("div");
      const name = document.createElement("div");
      name.className = "name";
      name.textContent = fish.name;
      const id = document.createElement("div");
      id.className = "id";
      id.textContent = (fish.custom ? "自绘" : "") + PondFish.nameFor(fish.species) + " #" + String(fish.num).padStart(3, "0");
      text.appendChild(name);
      text.appendChild(id);
      who.appendChild(no);
      who.appendChild(mini);
      who.appendChild(text);
      const count = document.createElement("div");
      count.className = "count";
      count.textContent = fish.eaten + " 粒";
      li.appendChild(who);
      li.appendChild(count);
      list.appendChild(li);
    });
    $("rank-foot").textContent = data.guests + " 位小食客 · 共吃到 " + data.total + " 粒鱼粮";
  }

  function composite() {
    const g = view.getContext("2d");
    g.clearRect(0, 0, view.width, view.height);
    g.save();
    if (flipped) {
      g.translate(view.width, 0);
      g.scale(-1, 1);
    }
    const ready = Pond.drawCustomFishPreview(g, view, pattern, speciesPicker.value);
    g.restore();
    return ready;
  }

  async function showFishDraft() {
    const species = speciesPicker.value;
    const status = $("custom-fish-art-status");
    const releaseButton = $("btn-release");
    drawing = false;
    pattern = draftFor(species);
    releaseButton.disabled = !composite();
    status.hidden = !releaseButton.disabled;
    if (!releaseButton.disabled) return;
    status.textContent = "正在加载鱼形…";
    await Pond.whenCustomFishArtReady(species);
    if (species !== speciesPicker.value) return;
    releaseButton.disabled = !composite();
    status.hidden = !releaseButton.disabled;
    status.textContent = releaseButton.disabled ? "鱼形加载失败，请选择其他品种" : "";
  }

  function openCustomFish() {
    renderGallery();
    openOverlay("overlay-koi");
    showFishDraft();
  }

  function syncSizeLabel() {
    const label = $("size-label");
    if (label) label.textContent = "鱼的大小 " + $("body-scale").value + "%";
  }

  function localPoint(ev) {
    const rect = view.getBoundingClientRect();
    let x = ((ev.clientX - rect.left) / rect.width) * view.width;
    const y = ((ev.clientY - rect.top) / rect.height) * view.height;
    if (flipped) x = view.width - x;
    return { x, y };
  }

  function paintTo(pt) {
    const g = pattern.getContext("2d");
    g.save();
    if (speciesPicker.value === "koi") g.clip(Pond.koiClipPath(view.width, view.height));
    g.lineCap = "round";
    g.lineJoin = "round";
    g.lineWidth = Number($("brush-size").value);
    if (tool === "eraser") {
      g.globalCompositeOperation = "destination-out";
      g.strokeStyle = "rgba(0,0,0,1)";
      g.fillStyle = "rgba(0,0,0,1)";
    } else {
      g.globalCompositeOperation = "source-over";
      g.strokeStyle = color;
      g.fillStyle = color;
    }
    g.beginPath();
    if (Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y) < 0.8) {
      g.arc(pt.x, pt.y, Math.max(1, g.lineWidth / 2), 0, Math.PI * 2);
      g.fill();
    } else {
      g.moveTo(lastPt.x, lastPt.y);
      g.lineTo(pt.x, pt.y);
      g.stroke();
    }
    g.restore();
    lastPt = pt;
    composite();
  }

  let giftBusy = false;
  async function openGift(num, paste = false) {
    if (giftBusy || !window.fishGifts) return;
    giftBusy = true;
    const returnToEditor = !$("overlay-koi").classList.contains("hidden");
    let located = false;
    try {
      const picking = num == null;
      const fish = picking ? await (paste ? fishGifts.paste() : fishGifts.pick()) : Pond.customPaint(num);
      if (!fish) return;
      if (fish.error) throw new Error(fish.error);
      const { name, species, scale, gift } = fish;
      const mode = picking ? (Pond.hasGift(gift.id) ? "duplicate" : "receive") : gift ? "review" : "send";
      const layer = document.createElement("canvas");
      layer.width = 378; layer.height = 168;
      const g = layer.getContext("2d");
      if (picking) {
        g.putImageData(new ImageData(new Uint8ClampedArray(fish.pixels), layer.width, layer.height), 0, 0);
      } else {
        const image = new Image();
        image.src = fish.src;
        await image.decode();
        g.drawImage(image, 0, 0, layer.width, layer.height);
      }
      await Pond.whenCustomFishArtReady(species);
      const preview = document.createElement("canvas");
      preview.width = 756; preview.height = 336;
      const sprite = Pond.drawCustomFishPreview(preview.getContext("2d"), preview, layer, species);
      if (!sprite) throw new Error("鱼形加载失败，请稍后重试");
      closeOverlay("overlay-koi");
      // A new wrapping can be played even if the same fish already lives here.
      // Pasting the same wrapping again keeps the shortcut to locate the fish.
      const rewrapped = mode === "duplicate" && !Pond.hasGift(gift.id, gift.shape || "egg");
      if (mode !== "duplicate" || rewrapped || paste !== "accept") {
        const pixels = mode === "send" ? new Uint8Array(g.getImageData(0, 0, layer.width, layer.height).data.buffer) : undefined;
        const result = await fishGifts.preview({ mode, name, species, scale, gift, pixels,
          openEgg: (mode === "receive" || rewrapped) && paste !== "preview",
          sprite: sprite.toDataURL(), portrait: preview.toDataURL() });
        if (result?.error) throw new Error(result.error);
        if (result !== true || !gift) return;
      }
      // Another display may have changed the roster while the card was open.
      Pond.syncCustoms(JSON.parse(localStorage.getItem("bitan.customs") || "[]"));
      const newFish = !Pond.hasGift(gift.id);
      if (newFish && mode !== "receive") throw new Error("这条鱼已移除，可以重新打开送鱼文件");
      if (newFish && !Pond.addCustom({ name, species, scale, gift, v: 3, src: layer.toDataURL() })) {
        throw new Error("保存失败，请检查本地储存空间后重新收鱼");
      }
      located = Pond.locateGift(gift.id, newFish);
      toast(newFish ? name + " 游进了你的池塘" : (mode === "duplicate" ? "已经收过啦，" : "") + name + " 在涟漪中央");
    } catch (error) {
      toast(error.message || "鱼卡打开失败，请重试", 4200);
    } finally {
      giftBusy = false;
      if (returnToEditor && !located) { renderGallery(); openOverlay("overlay-koi"); }
    }
  }

  function renderGallery() {
    const box = $("gallery");
    const received = $("gift-gallery-list");
    box.textContent = "";
    received.textContent = "";
    const rows = Pond.getCustoms();
    $("received-fish").hidden = !rows.some(f => f.gift);
    if (!rows.some(f => !f.gift)) {
      const empty = document.createElement("div");
      empty.className = "empty-note";
      empty.textContent = "还没有放养自绘鱼。";
      box.appendChild(empty);
    }
    rows.forEach((fish) => {
      const card = document.createElement("div");
      card.className = "g-card";
      const img = document.createElement("img");
      img.alt = fish.name;
      img.src = fish.src;
      const name = document.createElement("div");
      name.className = "g-name";
      name.textContent = fish.name;
      const species = document.createElement("div");
      species.className = "g-species";
      species.textContent = PondFish.nameFor(fish.species);
      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "删除";
      del.addEventListener("click", () => {
        const cancel = document.createElement("button");
        const confirm = document.createElement("button");
        confirm.type = cancel.type = "button";
        confirm.textContent = "确认删除";
        cancel.textContent = "取消";
        cancel.onclick = renderGallery;
        confirm.onclick = () => {
          toast(Pond.removeCustom(fish.num) ? fish.name + " 游走了" : "删除失败，请重试");
        };
        card.replaceChildren(img, name, species, confirm, cancel);
      });
      card.append(img, name, species);
      if (window.fishGifts) {
        const action = document.createElement("button");
        action.type = "button";
        action.className = "gift-action";
        action.textContent = fish.gift ? "查看鱼卡" : "送给朋友";
        action.addEventListener("click", () => openGift(fish.num));
        card.append(action);
      }
      card.append(del);
      (fish.gift ? received : box).appendChild(card);
    });
  }

  function release() {
    if ($("btn-release").disabled) return;
    const name = cleanName($("koi-name").value) || randomName();
    const fish = Pond.addCustom({
      name,
      species: speciesPicker.value,
      scale: Number($("body-scale").value) / 100,
      src: Pond.exportPaint(pattern),
      v: 3,
    });
    if (!fish) {
      toast("放养失败，画稿已保留");
      return;
    }
    pattern.getContext("2d").clearRect(0, 0, pattern.width, pattern.height);
    $("koi-name").value = "";
    $("body-scale").value = "100";
    syncSizeLabel();
    composite();
    toast(name + " 已经游进池塘");
  }

  function buildMenu(x, y) {
    const menu = $("menu");
    menu.textContent = "";
    const items = [
      ["在这里投喂", () => Pond.feed(x, y)],
      ["排行榜", () => { renderRank(); openOverlay("overlay-rank"); }],
      ["自绘鱼", openCustomFish],
      ["池塘设置", openFishSettings],
      [window.pondJournal.hidden() ? "显示池畔小记" : "隐藏池畔小记", window.pondJournal.toggleVisible],
      [Pond.bossVisible() ? "隐藏第一位好兄弟" : "显示第一位好兄弟", () => Pond.setBossVisible(!Pond.bossVisible())],
      [Pond.friendVisible() ? "隐藏第二位好兄弟" : "显示第二位好兄弟", () => Pond.setFriendVisible(!Pond.friendVisible())],
      [Pond.bossSound() ? "关闭鞭子音效" : "开启鞭子音效", () => Pond.setBossSound(!Pond.bossSound())],
      ["设置城市", () => openOverlay("overlay-city")],
      [window.wallpaper ? (wallpaperOn ? "恢复窗口" : "铺到桌面") : (document.fullscreenElement ? "退出全屏" : "全屏"), toggleFull],
    ];
    if (window.appUpdates) items.splice(items.length - 1, 0, ["检查更新", () => window.appUpdates.check().catch(() => {})]);
    if (window.desktopTools) items.splice(items.length - 1, 0,
      ["Dock 设置", () => window.desktopTools.open("dock")],
      ["全盘搜索", () => window.desktopTools.open("search")]);
    // 全屏/铺桌面时图标位于最上层，提供右键一键整齐排列与恢复原位。
    if (wallpaperOn || document.fullscreenElement) items.splice(items.length - 1, 0,
      ["排列桌面图标", () => Promise.resolve(window.desktopTools?.arrangeIcons?.()).catch(() => {})],
      ["恢复桌面图标位置", () => Promise.resolve(window.desktopTools?.restoreIconPositions?.()).catch(() => {})]);
    items.forEach(([label, fn]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        menu.classList.add("hidden");
        fn();
      });
      menu.appendChild(btn);
    });
    menu.classList.remove("hidden");
    const bounds = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(x, window.innerWidth - bounds.width - 8)) + "px";
    menu.style.top = Math.max(8, Math.min(y, window.innerHeight - bounds.height - 8)) + "px";
  }

  function toggleFull() {
    if (window.wallpaper) {
      window.wallpaper.toggle().then((state) => setWallpaperMode(state && state.on)).catch(() => toast("切换桌面模式失败，请从塘里托盘菜单重试。", 6500));
      return;
    }
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen().catch(() => {});
  }

  function bootCities() {
    const box = $("city-chips");
    CITIES.forEach(([name, lat, lon]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = name;
      btn.dataset.name = name;
      btn.addEventListener("click", () => usePlace({ name, lat, lon }));
      box.appendChild(btn);
    });
  }

  function applyPreview(key, value) {
    if (key === "weather") { demo = value; applyAtmosphere(); }
    else if (key === "season") Pond.setSeasonMode(value);
    else if (key === "time") Pond.setTimeMode(value);
    else if (key === "moon") Pond.setMoonMode(value);
    else if (key === "music") { musicOverride = value; applyMusicShow(); }
    else if (key === "interaction") { interactionOverride = value; applyMusicShow(); }
    document.querySelectorAll('[data-preview-key="' + key + '"]').forEach((button) => {
      button.classList.toggle("on", button.dataset.previewValue === value);
    });
  }

  function selectPreview(key, value) {
    applyPreview(key, value);
    if (window.scenePreview) window.scenePreview.set(key, value);
  }

  function bootDemo() {
    const menu = $("demo-menu");
    const cap = document.createElement("div");
    cap.className = "cap";
    cap.textContent = "天气演示";
    menu.appendChild(cap);
    const weatherGrid = document.createElement("div");
    weatherGrid.className = "grid";
    menu.appendChild(weatherGrid);
    DEMO.forEach(([id, label]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.dataset.mode = id;
      btn.dataset.previewKey = "weather";
      btn.dataset.previewValue = id;
      if (id === "auto") btn.classList.add("on");
      btn.addEventListener("click", () => {
        menu.classList.add("hidden");
        selectPreview("weather", id);
      });
      weatherGrid.appendChild(btn);
    });
    demoGroup(menu, "季节演示", SEASONS, "season");
    demoGroup(menu, "时间演示", TIMES, "time");
    demoGroup(menu, "月相演示", MOONS, "moon");
    demoGroup(menu, "音乐表演", [["auto", "跟随系统"], ["show", "循环预览"], ["ring", "圆圈"],
      ["lotus", "荷花"], ["heart", "爱心"], ["double", "双环"], ["spiral", "漩涡"]],
    "music");
    demoGroup(menu, "互动设置", [["auto", "跟随系统"], ["show", "循环预览"],
      ...PondBossDance.duetMoves.map((name) => [name, name])], "interaction");
  }

  function demoGroup(menu, title, items, key) {
    const cap = document.createElement("div");
    cap.className = "cap";
    cap.textContent = title;
    menu.appendChild(cap);
    const grid = document.createElement("div");
    grid.className = "grid";
    const btns = [];
    items.forEach(([id, label]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.dataset.previewKey = key;
      btn.dataset.previewValue = id;
      if (id === "auto") btn.classList.add("on");
      btn.addEventListener("click", () => {
        btns.forEach((el) => el.classList.toggle("on", el === btn));
        menu.classList.add("hidden");
        if (window.Pond) selectPreview(key, id);
      });
      btns.push(btn);
      grid.appendChild(btn);
    });
    menu.appendChild(grid);
  }

  function bootSwatches() {
    const box = $("swatches");
    COLORS.forEach((hex, index) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.style.background = hex;
      btn.title = hex;
      if (index === 0) btn.classList.add("on");
      btn.addEventListener("click", () => {
        color = hex;
        tool = "brush";
        document.querySelectorAll(".tools button").forEach((el) => el.classList.toggle("on", el.dataset.tool === "brush"));
        box.querySelectorAll("button").forEach((el) => el.classList.toggle("on", el === btn));
      });
      box.appendChild(btn);
    });
  }

  function bind() {
    $("btn-city").addEventListener("click", () => openOverlay("overlay-city"));
    $("btn-rank").addEventListener("click", () => { renderRank(); openOverlay("overlay-rank"); });
    $("btn-koi").addEventListener("click", openCustomFish);
    if (window.fishGifts) {
      $("gift-pick").closest(".gift-entry").hidden = false;
      $("gift-paste").addEventListener("click", () => openGift(null, "accept"));
      $("gift-preview").addEventListener("click", () => openGift(null, "preview"));
      $("gift-pick").addEventListener("click", () => openGift());
      $("gift-gallery").addEventListener("click", () => $("gallery").parentElement.scrollIntoView({ block: "start" }));
    }
    for (const { id, name } of PondFish.species) speciesPicker.add(new Option(name, id));
    speciesPicker.addEventListener("change", showFishDraft);
    $("btn-fish").addEventListener("click", openFishSettings);
    for (const tab of document.querySelectorAll("[data-fish-tab]")) {
      tab.addEventListener("click", () => {
        const key = tab.dataset.fishTab;
        for (const t of document.querySelectorAll("[data-fish-tab]")) {
          const on = t === tab;
          t.classList.toggle("active", on);
          t.setAttribute("aria-selected", on ? "true" : "false");
        }
        for (const pane of document.querySelectorAll("[data-fish-pane]")) {
          const on = pane.dataset.fishPane === key;
          pane.classList.toggle("active", on);
          pane.hidden = !on;
          if (on) pane.scrollTop = 0;
        }
      });
    }
    $("boss-visible").addEventListener("change", () => Pond.setBossVisible($("boss-visible").checked));
    $("friend-visible").addEventListener("change", () => Pond.setFriendVisible($("friend-visible").checked));
    $("fish-info").addEventListener("change", (event) => {
      const enabled = event.target.checked;
      Pond.setFishInfoVisible(enabled);
      try { localStorage.setItem(fishInfoKey, enabled ? "1" : "0"); } catch (_) { /* The setting is optional. */ }
    });
    $("music-rhythm").addEventListener("change", (event) => {
      const enabled = event.target.checked;
      try { localStorage.setItem(rhythmKey, enabled ? "1" : "0"); } catch (_) { /* The setting is optional. */ }
      setRhythmEnabled(enabled);
    });
    $("festival-enabled").addEventListener("change", (event) => {
      const enabled = event.target.checked;
      try { localStorage.setItem(festivalKey, enabled ? "1" : "0"); } catch (_) { /* The setting is optional. */ }
      window.SolarTermTip?.hide();
    });
    $("festival-optional").addEventListener("change", (event) => {
      const enabled = event.target.checked;
      try { localStorage.setItem(festivalOptionalKey, enabled ? "1" : "0"); } catch (_) { /* The setting is optional. */ }
      window.SolarTermTip?.hide();
    });
    $("festival-terms").addEventListener("change", (event) => {
      const enabled = event.target.checked;
      try { localStorage.setItem(festivalTermsKey, enabled ? "1" : "0"); } catch (_) { /* The setting is optional. */ }
      window.SolarTermTip?.hide();
      window.FestivalPanel?.refresh();
    });
    $("festival-panel-enabled").addEventListener("change", (event) => {
      const enabled = event.target.checked;
      try { localStorage.setItem(festivalPanelKey, enabled ? "1" : "0"); } catch (_) { /* The setting is optional. */ }
      window.FestivalPanel?.refresh();
    });
    $("festival-panel-opacity").addEventListener("input", (event) => {
      const value = Math.min(100, Math.max(20, Math.round(event.target.valueAsNumber || festivalPanelDefaultOpacity)));
      $("festival-panel-opacity-value").textContent = value + "%";
      try { localStorage.setItem(festivalPanelOpacityKey, String(value)); } catch (_) { /* The setting is optional. */ }
      window.FestivalPanel?.refresh();
    });
    $("festival-panel-edge").addEventListener("input", (event) => {
      const raw = event.target.valueAsNumber;
      const value = Number.isFinite(raw) ? Math.min(100, Math.max(0, Math.round(raw))) : festivalPanelDefaultEdge;
      $("festival-panel-edge-value").textContent = value + "%";
      try { localStorage.setItem(festivalPanelEdgeKey, String(value)); } catch (_) { /* The setting is optional. */ }
      window.FestivalPanel?.refresh();
    });
    $("festival-panel-vertical").addEventListener("change", (event) => {
      try { localStorage.setItem(festivalPanelVerticalKey, event.target.checked ? "1" : "0"); }
      catch (_) { /* The setting is optional. */ }
      window.FestivalPanel?.refresh();
    });
    $("festival-panel-term-icon").addEventListener("change", (event) => {
      const style = festivalPanelTermIconStyles.includes(event.target.value) ? event.target.value : "seal";
      try { localStorage.setItem(festivalPanelTermIconKey, style); }
      catch (_) { /* The setting is optional. */ }
      window.FestivalPanel?.refresh();
    });
    $("festival-panel-term-name").addEventListener("change", (event) => {
      const style = festivalPanelTermNameStyles.includes(event.target.value) ? event.target.value : "calligraphy";
      try { localStorage.setItem(festivalPanelTermNameKey, style); }
      catch (_) { /* The setting is optional. */ }
      window.FestivalPanel?.refresh();
    });
    if (window.noticeSettings) {
      const saveNotice = () => {
        const cfg = collectNoticeSettings();
        Promise.resolve(window.noticeSettings.set(cfg)).then((saved) => {
          if (!saved) return;
          for (const input of document.querySelectorAll("[data-notice-source]")) input.disabled = !saved.enabled;
          $("notice-status").textContent = saved.enabled ? "已保存" : "已关闭提醒";
        }).catch(() => { $("notice-status").textContent = "保存失败"; });
      };
      $("notice-enabled").addEventListener("change", saveNotice);
      for (const input of document.querySelectorAll("[data-notice-source]")) input.addEventListener("change", saveNotice);
      $("notice-speed").addEventListener("change", saveNotice);
      $("notice-repeats").addEventListener("input", syncNoticeOutputs);
      $("notice-repeats").addEventListener("change", saveNotice);
      for (const [id] of NOTICE_LAYOUT_CONTROLS) {
        $(id)?.addEventListener("input", syncNoticeOutputs);
        $(id)?.addEventListener("change", saveNotice);
      }
      $("notice-countdown")?.addEventListener("input", syncNoticeOutputs);
      $("notice-countdown")?.addEventListener("change", saveNotice);
      $("notice-preview").addEventListener("click", () => {
        Promise.resolve(window.noticeSettings.preview()).then((ok) => {
          $("notice-status").textContent = ok ? "已试播定位" : "试播失败";
        }).catch(() => { $("notice-status").textContent = "试播失败"; });
      });
      window.wallpaper?.onNoticeSettings?.((cfg) => applyNoticeSettingsUI(cfg));
      window.wallpaper?.onOpenNoticeSettings?.(() => {
        openFishSettings();
        const tab = document.querySelector('[data-fish-tab="notice"]');
        if (tab) tab.click();
      });
    }
    if (window.wechatSettings) {
      const saveWechat = () => {
        const cfg = { enabled: $("wechat-enabled").checked, detail: $("wechat-detail").checked };
        Promise.resolve(window.wechatSettings.set(cfg)).then((saved) => {
          if (!saved) return;
          $("wechat-detail").disabled = !saved.enabled;
          $("wechat-status").textContent = saved.enabled ? "已保存" : "已关闭微信提醒";
        }).catch(() => { $("wechat-status").textContent = "保存失败"; });
      };
      $("wechat-enabled").addEventListener("change", saveWechat);
      $("wechat-detail").addEventListener("change", saveWechat);
      $("wechat-preview").addEventListener("click", () => {
        Promise.resolve(window.wechatSettings.preview()).then((ok) => {
          $("wechat-status").textContent = ok ? "已试播" : "试播失败";
        }).catch(() => { $("wechat-status").textContent = "试播失败"; });
      });
      window.wechatSettings.onChange?.((cfg) => {
        if (!cfg) return;
        $("wechat-enabled").checked = cfg.enabled !== false;
        $("wechat-detail").checked = cfg.detail === true;
        $("wechat-detail").disabled = !cfg.enabled;
      });
    }
    $("about-check-updates")?.addEventListener("click", () => {
      const status = $("about-update-status");
      if (status) status.textContent = "正在检查…";
      Promise.resolve(window.appUpdates?.check?.()).then(() => {
        if (status) status.textContent = "已检查";
      }).catch(() => { if (status) status.textContent = "检查失败"; });
    });
    $("about-open-update-center")?.addEventListener("click", () => {
      Promise.resolve(window.appUpdates?.openCenter?.()).catch(() => {});
    });
    $("settings-export")?.addEventListener("click", () => {
      const status = $("settings-portability-status");
      if (status) status.textContent = "正在导出…";
      Promise.resolve(window.appSettings?.export?.()).then((result) => {
        if (status) status.textContent = result?.ok ? `已导出 ${(result.files || []).length} 项设置` :
          (result?.canceled ? "已取消" : (result?.error || "导出失败"));
      }).catch(() => { if (status) status.textContent = "导出失败"; });
    });
    $("settings-import")?.addEventListener("click", () => {
      const status = $("settings-portability-status");
      if (status) status.textContent = "正在导入…";
      Promise.resolve(window.appSettings?.import?.()).then((result) => {
        if (status) status.textContent = result?.ok ? `已导入 ${(result.files || []).length} 项设置，旧配置已备份` :
          (result?.canceled ? "已取消" : (result?.error || "导入失败"));
        if (result?.ok) renderNoticeSettings();
      }).catch(() => { if (status) status.textContent = "导入失败"; });
    });
    $("diag-open")?.addEventListener("click", () => window.diagnostics?.open?.());
    $("performance-mode").addEventListener("change", () => Pond.setPerformanceMode($("performance-mode").value));
    const skinApi = skin();
    if (skinApi) {
      $("journal-skin-color").addEventListener("input", (event) => {
        skinApi.write(event.target.value, $("journal-skin-opacity").valueAsNumber);
        skinApi.apply();
        renderJournalSkin();
        $("journal-skin-status").textContent = "已应用";
      });
      $("journal-skin-opacity").addEventListener("input", (event) => {
        const value = event.target.valueAsNumber;
        $("journal-skin-opacity-value").textContent = value + "%";
        skinApi.write($("journal-skin-color").value, value);
        skinApi.apply();
      });
      $("journal-skin-opacity").addEventListener("change", () => {
        $("journal-skin-status").textContent = "已应用";
      });
      $("journal-skin-reset").addEventListener("click", () => {
        skinApi.reset();
        skinApi.apply();
        renderJournalSkin();
        $("journal-skin-status").textContent = "已恢复默认";
      });
    }
    const clockApi = clockSkin();
    if (clockApi && clockApi.writeSkin) {
      $("clock-skin-color").addEventListener("input", (event) => {
        clockApi.writeSkin(event.target.value, $("clock-skin-opacity").valueAsNumber);
        renderClockSkin();
        $("clock-skin-status").textContent = "已应用";
      });
      $("clock-skin-opacity").addEventListener("input", (event) => {
        const value = event.target.valueAsNumber;
        $("clock-skin-opacity-value").textContent = value + "%";
        clockApi.writeSkin($("clock-skin-color").value, value);
      });
      $("clock-skin-opacity").addEventListener("change", () => {
        $("clock-skin-status").textContent = "已应用";
      });
      if (clockApi.writeStyle) {
        $("clock-skin-size").addEventListener("input", (event) => {
          const value = event.target.valueAsNumber;
          $("clock-skin-size-value").textContent = value + "%";
          clockApi.writeStyle(value, $("clock-skin-font").value);
        });
        $("clock-skin-size").addEventListener("change", () => {
          $("clock-skin-status").textContent = "已应用";
        });
        $("clock-skin-font").addEventListener("change", (event) => {
          clockApi.writeStyle($("clock-skin-size").valueAsNumber, event.target.value);
          $("clock-skin-status").textContent = "已应用";
        });
      }
      $("clock-skin-reset").addEventListener("click", () => {
        clockApi.resetSkin();
        renderClockSkin();
        $("clock-skin-status").textContent = "已恢复默认";
      });
    }
    const displayApi = clockSkin();
    if (displayApi && displayApi.writeDisplay) {
      for (const key of ["date", "time", "lunar"]) {
        const toggle = $("clock-" + key + "-enabled");
        const select = $("clock-" + key + "-format");
        toggle.addEventListener("change", () => {
          displayApi.writeDisplay({ [key + "Enabled"]: toggle.checked });
          renderClockDisplay();
          $("clock-display-status").textContent = "已应用";
        });
        select.addEventListener("change", () => {
          displayApi.writeDisplay({ [key + "Format"]: select.value });
          $("clock-display-status").textContent = "已应用";
        });
      }
      $("clock-display-reset").addEventListener("click", () => {
        displayApi.resetDisplay();
        renderClockDisplay();
        $("clock-display-status").textContent = "已恢复默认";
      });
    }

    function bindOutfit(name, statusId, read, apply) {
      const selector = `input[name="${name}"]`;
      document.querySelectorAll(selector).forEach((el) => el.addEventListener("change", async () => {
        if (!el.checked) return;
        $(statusId).textContent = "正在准备形象…";
        const ok = await apply(el.value);
        if (document.querySelector(selector + ":checked") !== el) return;
        $(statusId).textContent = ok ? "" : "形象加载失败，请重试";
        if (!ok) document.querySelectorAll(selector).forEach((input) => { input.checked = input.value === read(); });
      }));
    }
    bindOutfit("boss-outfit", "outfit-status", () => Pond.bossOutfit(), (value) => Pond.setBossOutfit(value));
    bindOutfit("friend-outfit", "friend-outfit-status", () => Pond.friendOutfit(), async (value) => {
      const ok = await Pond.setFriendOutfit(value);
      $("beauty-style-setting").hidden = value !== "beauty";
      document.querySelectorAll('input[name="beauty-style"]').forEach((el) => { el.disabled = value !== "beauty"; });
      return ok;
    });
    document.querySelectorAll('input[name="beauty-style"]').forEach((el) => el.addEventListener("change", async () => {
      if (!el.checked) return;
      $("beauty-style-status").textContent = "正在准备外观…";
      const ok = await Pond.setFriendBeautyStyle(el.value);
      if (document.querySelector('input[name="beauty-style"]:checked') !== el) return;
      $("beauty-style-status").textContent = ok ? "" : "外观加载失败，请重试";
      if (!ok) document.querySelectorAll('input[name="beauty-style"]').forEach((input) => {
        input.checked = input.value === Pond.friendBeautyStyle();
      });
    }));
    const fishSize = $("fish-size");
    fishSize.min = String(PondFish.size.min);
    fishSize.max = String(PondFish.size.max);
    fishSize.addEventListener("input", () => showFishSize(fishSize.valueAsNumber));
    $("fish-size-down").addEventListener("click", () => showFishSize(Math.max(PondFish.size.min, fishSize.valueAsNumber - 5)));
    $("fish-size-up").addEventListener("click", () => showFishSize(Math.min(PondFish.size.max, fishSize.valueAsNumber + 5)));
    $("fish-defaults").addEventListener("click", () => {
      const defaults = PondFish.defaults();
      PondFish.species.forEach((item) => { $("fish-count-" + item.id).value = String(defaults[item.id]); });
      showFishSize(PondFish.size.normal);
      refreshFishCountStatus();
    });
    $("fish-save").addEventListener("click", () => {
      const result = Pond.setFishCounts(fishCountInput(), fishSize.valueAsNumber);
      if (!result.ok) {
        $("fish-count-status").textContent = result.error;
        $("fish-count-status").classList.add("error");
        return;
      }
      closeOverlay("overlay-fish");
      toast("鱼群设置已保存");
    });
    $("btn-demo").addEventListener("click", (e) => {
      e.stopPropagation();
      $("demo-menu").classList.toggle("hidden");
    });
    $("city-search").addEventListener("click", searchCity);
    $("city-input").addEventListener("keydown", (e) => { if (e.key === "Enter") searchCity(); });
    $("use-geo").addEventListener("change", () => { if ($("use-geo").checked) useHere(); });
    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeOverlay(btn.dataset.close));
    });
    document.querySelectorAll(".overlay").forEach((overlay) => {
      overlay.addEventListener("pointerdown", (e) => {
        if (e.target === overlay) overlay.classList.add("hidden");
      });
    });
    $("btn-random-name").addEventListener("click", () => { $("koi-name").value = randomName(); });
    $("btn-release").addEventListener("click", release);
    $("btn-clear").addEventListener("click", () => {
      pattern.getContext("2d").clearRect(0, 0, pattern.width, pattern.height);
      composite();
    });
    $("btn-flip").addEventListener("click", () => { flipped = !flipped; composite(); });
    $("body-scale").addEventListener("input", syncSizeLabel);
    document.querySelectorAll(".tools button[data-tool]").forEach((btn) => {
      btn.addEventListener("click", () => {
        tool = btn.dataset.tool;
        document.querySelectorAll(".tools button[data-tool]").forEach((el) => el.classList.toggle("on", el === btn));
      });
    });
    view.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || $("btn-release").disabled) return;
      drawing = true;
      try { view.setPointerCapture(e.pointerId); } catch (err) { /* 桌面模式下的点击不是系统指针，捕获会失败 */ }
      lastPt = localPoint(e);
      paintTo(lastPt);
    });
    window.addEventListener("pointermove", (e) => { if (drawing) paintTo(localPoint(e)); });
    window.addEventListener("pointerup", (e) => { if (e.button === 0) drawing = false; });
    window.addEventListener("pointercancel", () => { drawing = false; });

    $("pond").addEventListener("contextmenu", (e) => {
      e.preventDefault();
      buildMenu(e.clientX, e.clientY);
    });
    $("journal").addEventListener("contextmenu", (e) => {
      if (e.target.closest("input")) return;
      e.preventDefault();
      buildMenu(e.clientX, e.clientY);
    });
    document.addEventListener("pointerdown", (e) => {
      const menu = $("menu");
      if (!menu.classList.contains("hidden") && !menu.contains(e.target)) menu.classList.add("hidden");
      const demoMenu = $("demo-menu");
      if (!demoMenu.classList.contains("hidden") && !demoMenu.contains(e.target) && e.target !== $("btn-demo") && !$("btn-demo").contains(e.target)) {
        demoMenu.classList.add("hidden");
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".overlay").forEach((el) => el.classList.add("hidden"));
        $("menu").classList.add("hidden");
        $("demo-menu").classList.add("hidden");
        window.desktopControls?.closePopup?.();
      }
      if ((e.key === "F11" || e.code === "F11") && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        e.preventDefault();
        if (!e.repeat) toggleFull();
      }
    });
    setTimeout(() => $("hint").classList.add("fade"), 9000);
  }

  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem("bitan.place") || "null");
      if (saved && saved.name && saved.lat && saved.lon) place = saved;
      const cached = JSON.parse(localStorage.getItem("bitan.weather") || "null");
      if (cached && cached.report && (!place || !cached.place ||
          (Number(place.lat) === Number(cached.place.lat) && Number(place.lon) === Number(cached.place.lon)))) report = cached.report;
    } catch (err) { /* ignore */ }
  }

  Pond.init($("pond"));
  skin()?.apply();
  try { $("fish-info").checked = localStorage.getItem(fishInfoKey) !== "0"; }
  catch (_) { $("fish-info").checked = true; }
  Pond.setFishInfoVisible($("fish-info").checked);
  try { $("festival-enabled").checked = localStorage.getItem(festivalKey) !== "0"; }
  catch (_) { $("festival-enabled").checked = true; }
  try { $("festival-optional").checked = localStorage.getItem(festivalOptionalKey) === "1"; }
  catch (_) { $("festival-optional").checked = false; }
  try { $("festival-terms").checked = localStorage.getItem(festivalTermsKey) !== "0"; }
  catch (_) { $("festival-terms").checked = true; }
  try { $("festival-panel-enabled").checked = localStorage.getItem(festivalPanelKey) !== "0"; }
  catch (_) { $("festival-panel-enabled").checked = true; }
  try {
    const saved = localStorage.getItem(festivalPanelOpacityKey);
    const raw = saved === null || saved === "" ? NaN : Number(saved);
    const value = Number.isFinite(raw) ? Math.min(100, Math.max(20, Math.round(raw))) : festivalPanelDefaultOpacity;
    $("festival-panel-opacity").value = String(value);
    $("festival-panel-opacity-value").textContent = value + "%";
  } catch (_) {
    $("festival-panel-opacity").value = String(festivalPanelDefaultOpacity);
    $("festival-panel-opacity-value").textContent = festivalPanelDefaultOpacity + "%";
  }
  try {
    const saved = localStorage.getItem(festivalPanelEdgeKey);
    const raw = saved === null || saved === "" ? NaN : Number(saved);
    const value = Number.isFinite(raw) ? Math.min(100, Math.max(0, Math.round(raw))) : festivalPanelDefaultEdge;
    $("festival-panel-edge").value = String(value);
    $("festival-panel-edge-value").textContent = value + "%";
  } catch (_) {
    $("festival-panel-edge").value = String(festivalPanelDefaultEdge);
    $("festival-panel-edge-value").textContent = festivalPanelDefaultEdge + "%";
  }
  try { $("festival-panel-vertical").checked = localStorage.getItem(festivalPanelVerticalKey) !== "0"; }
  catch (_) { $("festival-panel-vertical").checked = true; }
  try {
    const style = localStorage.getItem(festivalPanelTermIconKey) || "seal";
    $("festival-panel-term-icon").value = festivalPanelTermIconStyles.includes(style) ? style : "seal";
  } catch (_) { $("festival-panel-term-icon").value = "seal"; }
  try {
    const style = localStorage.getItem(festivalPanelTermNameKey) || "calligraphy";
    $("festival-panel-term-name").value = festivalPanelTermNameStyles.includes(style) ? style : "calligraphy";
  } catch (_) { $("festival-panel-term-name").value = "calligraphy"; }
  setRhythmEnabled(rhythmEnabled);
  if (window.systemMusic) {
    const receiveMusicState = (state) => { systemMusicPlaying = !!(state && state.playing); applyMusicShow(); };
    window.systemMusic.onChange(receiveMusicState);
    if (window.systemMusic.onBeat) window.systemMusic.onBeat((event) => Pond.noteMusicBeat(event));
    window.systemMusic.state().then(receiveMusicState).catch(() => {});
  }
  Pond.onEat = () => {
    if (!$("overlay-rank").classList.contains("hidden")) renderRank();
  };
  Pond.onRoster = () => {
    if (!$("overlay-koi").classList.contains("hidden")) renderGallery();
    if (!$("overlay-rank").classList.contains("hidden")) renderRank();
  };
  bootCities();
  bootDemo();
  bootSwatches();
  bind();
  if (window.scenePreview) {
    const changed = new Set();
    window.scenePreview.onChange(({ key, value }) => { changed.add(key); applyPreview(key, value); });
    window.scenePreview.state().then((state) => {
      Object.entries(state || {}).forEach(([key, value]) => { if (!changed.has(key)) applyPreview(key, value); });
    }).catch(() => {});
  }
  window.addEventListener("storage", (event) => {
    try {
      switch (event.key) {
        case "bitan.fish-counts.v1":
          Pond.syncFishSettings();
          break;
        case fishInfoKey:
          $("fish-info").checked = event.newValue !== "0";
          Pond.setFishInfoVisible($("fish-info").checked);
          break;
        case "bitan.customs": Pond.syncCustoms(JSON.parse(event.newValue || "[]")); break;
        case "bitan.boss.visible":
          if (Pond.bossVisible() !== (event.newValue !== "0")) Pond.setBossVisible(event.newValue !== "0");
          $("boss-visible").checked = Pond.bossVisible();
          break;
        case "bitan.friend.visible":
          if (Pond.friendVisible() !== (event.newValue !== "0")) Pond.setFriendVisible(event.newValue !== "0");
          $("friend-visible").checked = Pond.friendVisible();
          break;
        case "bitan.boss.outfit":
          if (event.newValue && Pond.bossOutfit() !== event.newValue) Pond.setBossOutfit(event.newValue);
          break;
        case "bitan.friend.outfit":
          if (event.newValue && Pond.friendOutfit() !== event.newValue) Pond.setFriendOutfit(event.newValue);
          break;
        case "bitan.boss.sound":
          if (Pond.bossSound() !== (event.newValue === "1")) Pond.setBossSound(event.newValue === "1");
          break;
        case rhythmKey: {
          const enabled = localStorage.getItem(rhythmKey) !== "0";
          if (enabled !== rhythmEnabled) setRhythmEnabled(enabled);
          break;
        }
        case festivalKey:
          $("festival-enabled").checked = event.newValue !== "0";
          window.SolarTermTip?.hide();
          break;
        case festivalOptionalKey:
          $("festival-optional").checked = event.newValue === "1";
          window.SolarTermTip?.hide();
          break;
        case festivalTermsKey:
          $("festival-terms").checked = event.newValue !== "0";
          window.SolarTermTip?.hide();
          window.FestivalPanel?.refresh();
          break;
        case festivalPanelKey:
          $("festival-panel-enabled").checked = event.newValue !== "0";
          window.FestivalPanel?.refresh();
          break;
        case festivalPanelOpacityKey: {
          const raw = event.newValue === null || event.newValue === undefined || event.newValue === ""
            ? NaN : Number(event.newValue);
          const value = Number.isFinite(raw) ? Math.min(100, Math.max(20, Math.round(raw))) : festivalPanelDefaultOpacity;
          $("festival-panel-opacity").value = String(value);
          $("festival-panel-opacity-value").textContent = value + "%";
          window.FestivalPanel?.refresh();
          break;
        }
        case festivalPanelEdgeKey: {
          const raw = event.newValue === null || event.newValue === undefined || event.newValue === ""
            ? NaN : Number(event.newValue);
          const value = Number.isFinite(raw) ? Math.min(100, Math.max(0, Math.round(raw))) : festivalPanelDefaultEdge;
          $("festival-panel-edge").value = String(value);
          $("festival-panel-edge-value").textContent = value + "%";
          window.FestivalPanel?.refresh();
          break;
        }
        case festivalPanelVerticalKey:
          $("festival-panel-vertical").checked = event.newValue !== "0";
          window.FestivalPanel?.refresh();
          break;
        case festivalPanelTermIconKey: {
          const style = festivalPanelTermIconStyles.includes(event.newValue) ? event.newValue : "seal";
          $("festival-panel-term-icon").value = style;
          window.FestivalPanel?.refresh();
          break;
        }
        case festivalPanelTermNameKey: {
          const style = festivalPanelTermNameStyles.includes(event.newValue) ? event.newValue : "calligraphy";
          $("festival-panel-term-name").value = style;
          window.FestivalPanel?.refresh();
          break;
        }
        case "bitan.performance.mode":
          if (Pond.getPerformanceMode() !== (event.newValue || "auto")) Pond.setPerformanceMode(event.newValue || "auto");
          $("performance-mode").value = Pond.getPerformanceMode();
          break;
        case "bitan.journal.skin.color":
        case "bitan.journal.skin.opacity":
          skin()?.apply();
          renderJournalSkin();
          break;
        case "bitan.clock.color":
        case "bitan.clock.opacity":
        case "bitan.clock.size":
        case "bitan.clock.font":
          renderClockSkin();
          break;
        case "bitan.clock.display":
          renderClockDisplay();
          break;
        case "bitan.place":
          if (event.newValue) { placeRevision++; place = JSON.parse(event.newValue); applyAtmosphere(); clockTick(); markChips(); }
          break;
        case "bitan.weather": {
          const cached = JSON.parse(event.newValue || "null");
          const selected = JSON.parse(localStorage.getItem("bitan.place") || "null");
          const samePlace = !selected || !cached || !cached.place ||
            (Number(selected.lat) === Number(cached.place.lat) && Number(selected.lon) === Number(cached.place.lon));
          if (cached && cached.report && samePlace) { place = cached.place || place; report = cached.report; renderWeather(); clockTick(); }
          break;
        }
      }
    } catch (_) { /* Ignore malformed data from an older version. */ }
  });
  if (window.wallpaper) {
    window.wallpaper.onNotice?.((message) => toast(message, 6500));
    let stateVersion = 0;
    window.wallpaper.onChange((on) => { stateVersion++; setWallpaperMode(on); });
    window.wallpaper.state().then((state) => { if (!stateVersion) setWallpaperMode(state && state.on); }).catch(() => {});
  } else document.addEventListener("fullscreenchange", () => setWallpaperMode(!!document.fullscreenElement));
  syncSizeLabel();
  restore();
  applyAtmosphere();
  clockTick();
  setInterval(clockTick, 1000);
  if (place) {
    renderWeather();
    loadWeather();
  } else if (report) {
    renderWeather();
    useHere();
  } else {
    useHere();
  }
  setInterval(() => { if (place) loadWeather(); }, 30 * 60 * 1000);
})();
