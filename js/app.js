(function () {
  "use strict";

  var STORAGE_KEY = "bradbury-challenge-prototype-v1";
  var TOTAL_DAYS = 1000;
  var THEMES = [
    { id: "paper", label: "白底黑字", bg: "#ffffff", fg: "#111111", border: "#6f6a62" },
    { id: "night", label: "黑底白字", bg: "#121212", fg: "#f4f4f4", border: "#9a9a9a" },
    { id: "blue", label: "淺藍底深藍字", bg: "#e8f2fb", fg: "#0a2540", border: "#4f7aa3" },
    { id: "cream", label: "米黃底咖啡字", bg: "#f7edd3", fg: "#3a2210", border: "#8a6b45" },
    { id: "green", label: "淺綠底深綠字", bg: "#e7f4e4", fg: "#0d3320", border: "#4f8566" }
  ];
  var THEME_BAR = { paper: "#ffffff", night: "#121212", blue: "#e8f2fb", cream: "#f7edd3", green: "#e7f4e4" };
  var FONT_STEPS = [16, 17, 19, 21, 23, 26, 30];
  var DEFAULT_FONT = 2;
  var KIND_LABEL = { story: "短篇小說", poem: "詩", essay: "散文", day: "今日整體" };
  var WORK_KINDS = ["story", "poem", "essay"];
  var ANCHORS = { story: "w-story", poem: "w-poem", essay: "w-essay" };

  var state = {
    ready: 7,            // 已有完整內容的最後一天（data/progress.json）
    day: 1,              // 正在看的那一天
    startDate: "",       // 第 1 天的日期（台北時間 YYYY-MM-DD）
    read: {},
    notes: [],
    themeId: "paper",
    fontStep: DEFAULT_FONT,
    orderMode: "sequential",
    deck: [],
    deckIndex: 0,
    langView: {},
    noteTarget: "day",
    persistOk: true,
    script: "hant",       // hant 繁體（預設）| hans 簡體
    ts: {},               // 每個可同步項目的最後修改時間（毫秒）："n:<id>"、"r:<day>-<kind>"、"p:<設定名>"
    tomb: {},             // 已刪除的心得：id -> 刪除時間
    sync: { owner: "", dirty: {}, lastPull: "" },
    accountActive: false
  };
  var SYNC_PREFS = ["themeId", "fontStep", "script", "orderMode", "startDate"];
  var changeCb = null;
  var editingId = "";    // 正在編輯的心得 id（不寫入 localStorage）
  var editDraft = "";
  var dayCache = {};     // day -> {day, works} | "missing"
  var planCache = {};    // chunk -> {days:[...]}
  var renderToken = 0;

  var $ = function (id) { return document.getElementById(id); };
  var NOTE_WORKS = ["day", "story", "poem", "essay"];
  var ASSET_V = (function () {
    var el = document.querySelector('script[src*="js/app.js"]');
    var src = (el && (el.getAttribute("src") || el.src)) || "";
    var m = src.match(/[?&]v=([^&]+)/);
    return m ? decodeURIComponent(m[1]) : "";
  })();
  window.BC_ASSET_V = ASSET_V;
  function assetUrl(path) {
    if (!ASSET_V) return path;
    return path + (path.indexOf("?") >= 0 ? "&" : "?") + "v=" + encodeURIComponent(ASSET_V);
  }

  /* ---------- 繁／簡（顯示層轉換，不改寫資料或心得） ---------- */
  var converter = null;        // 作品內文用：只轉字（臺灣用字 → 簡體），不改詞
  var uiConverter = null;      // 介面用：連詞彙一起轉（軟體→软件、登入→登录…）
  var converterLoading = null;
  var scriptRequest = 0;

  function tr(s) {
    if (s == null || s === "") return s;
    if (state.script !== "hans" || !uiConverter) return s;
    return uiConverter(String(s));
  }
  function trw(s) {            // 作品內容（原文、譯文、白話、篇名、作者…）
    if (s == null || s === "") return s;
    if (state.script !== "hans" || !converter) return s;
    return converter(String(s));
  }
  function kindLabel(k) { return tr(KIND_LABEL[k] || k); }
  function isZhLang(lang) {
    return typeof lang === "string" && /中文|文言|白話|漢語|繁體|簡體|漢文/.test(lang);
  }
  function ensureConverter() {
    if (converter) return Promise.resolve();
    if (converterLoading) return converterLoading;
    converterLoading = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = assetUrl("js/opencc-t2cn.js");
      s.async = true;
      s.onload = function () {
        try {
          converter = window.OpenCC.Converter({ from: "tw", to: "cn" });
          uiConverter = window.OpenCC.ConverterFactory(window.OpenCC.Locale.from.twp, window.OpenCC.Locale.to.cn,
            [[["登入", "登录"], ["注销", "退出登录"], ["装置", "设备"], ["脱机", "离线"], ["资料", "数据"]]]);
          resolve();
        } catch (e) { converterLoading = null; reject(e); }
      };
      s.onerror = function () { converterLoading = null; reject(new Error("opencc")); };
      document.head.appendChild(s);
    });
    return converterLoading;
  }
  function applyStaticZh() {
    var hans = state.script === "hans";
    document.documentElement.lang = hans ? "zh-Hans" : "zh-Hant-TW";
    $("app").setAttribute("data-script", hans ? "hans" : "hant");
    document.querySelectorAll("[data-zh]").forEach(function (el) {
      if (!el.hasAttribute("data-zh-src")) {
        var src = el.getAttribute("data-zh");
        el.setAttribute("data-zh-src", src || el.textContent);
      }
      el.textContent = tr(el.getAttribute("data-zh-src"));
    });
    var nav = $("dayNav");
    if (nav) nav.setAttribute("aria-label", tr("前後天"));
    $("scriptHant").className = "btn" + (state.script === "hant" ? " on" : "");
    $("scriptHans").className = "btn" + (state.script === "hans" ? " on" : "");
    $("scriptHant").setAttribute("aria-pressed", state.script === "hant" ? "true" : "false");
    $("scriptHans").setAttribute("aria-pressed", state.script === "hans" ? "true" : "false");
    $("scriptHant").textContent = tr("繁體");
    $("scriptHans").textContent = tr("簡體");
    $("scriptLabel").textContent = tr("用字") + "：" + tr(state.script === "hans" ? "簡體" : "繁體");
  }
  function setScript(script) {
    if (script !== "hans" && script !== "hant") return;
    var req = ++scriptRequest;
    if (script === "hant") {
      setPref("script", "hant");
      save();
      applyStaticZh();
      renderAll();
      return;
    }
    $("scriptHans").disabled = true;
    $("scriptHans").textContent = "載入中…";
    ensureConverter().then(function () {
      if (req !== scriptRequest) return;
      $("scriptHans").disabled = false;
      setPref("script", "hans");
      save();
      applyStaticZh();
      renderAll();
    }).catch(function () {
      if (req !== scriptRequest) return;
      $("scriptHans").disabled = false;
      $("scriptHans").textContent = "簡體";
    });
  }

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === undefined) return;
        if (k === "class") el.className = v;
        else if (k === "text") el.textContent = v;
        else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
        else if (k === "style") el.setAttribute("style", v);
        else el.setAttribute(k, v);
      });
    }
    (kids || []).forEach(function (kid) {
      if (kid == null) return;
      el.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid);
    });
    return el;
  }

  function pad3(n) { return ("00" + n).slice(-3); }
  function readKey(day, kind) { return day + "-" + kind; }
  function isDayComplete(day) {
    return WORK_KINDS.every(function (k) { return state.read[readKey(day, k)] === true; });
  }
  function availableDays() { var xs = []; for (var i = 1; i <= state.ready; i++) xs.push(i); return xs; }

  /* ---------- 日期（一律以台北時間計算） ---------- */
  function taipeiToday() {
    var parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    var get = function (t) { return parts.filter(function (p) { return p.type === t; })[0].value; };
    return get("year") + "-" + get("month") + "-" + get("day");
  }
  function validDate(s) { return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + "T00:00:00Z")); }
  function daysBetween(a, b) { return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000); }
  function todayNumber() {
    var n = daysBetween(state.startDate, taipeiToday()) + 1;
    return Math.min(Math.max(n, 1), TOTAL_DAYS);
  }
  function dateOfDay(n) {
    var t = Date.parse(state.startDate + "T00:00:00Z") + (n - 1) * 86400000;
    var d = new Date(t);
    return d.getUTCFullYear() + "/" + (d.getUTCMonth() + 1) + "/" + d.getUTCDate();
  }
  function formatTaipei(date) {
    return new Intl.DateTimeFormat("zh-TW", {
      timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false
    }).format(date) + " GMT+8";
  }

  function shuffle(list, avoid) {
    var xs = list.slice();
    for (var i = xs.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = xs[i]; xs[i] = xs[j]; xs[j] = t;
    }
    if (avoid != null && xs.length > 1 && xs[0] === avoid) {
      var k = 1 + Math.floor(Math.random() * (xs.length - 1));
      var t2 = xs[0]; xs[0] = xs[k]; xs[k] = t2;
    }
    return xs;
  }

  // 隨機牌組只含已上線的天數；新內容上線時，把新天數洗進牌組後段。
  function syncDeck(deck) {
    if (!Array.isArray(deck)) return [];
    var seen = {};
    var kept = deck.filter(function (n) {
      var ok = typeof n === "number" && n >= 1 && n <= state.ready && !seen[n];
      seen[n] = true; return ok;
    });
    if (!kept.length) return [];
    var missing = availableDays().filter(function (n) { return !seen[n]; });
    return kept.concat(shuffle(missing));
  }


  function newNoteId() { return Date.now() + "-" + Math.random().toString(36).slice(2, 6); }

  function normalizeNotes(list) {
    var out = [], migrated = [], seen = {};
    if (!Array.isArray(list)) return { notes: out, migrated: migrated };
    list.forEach(function (n) {
      if (!n || typeof n !== "object") { migrated.push(null); return; }
      var text = typeof n.text === "string" ? n.text
        : typeof n.content === "string" ? n.content
        : typeof n.body === "string" ? n.body
        : "";
      var id = (n.id != null && String(n.id).trim() !== "") ? String(n.id) : newNoteId();
      if (seen[id]) id = newNoteId();
      seen[id] = true;
      var work = NOTE_WORKS.indexOf(n.work) >= 0 ? n.work : "day";
      var day = Number(n.day);
      if (!(day >= 1 && day <= TOTAL_DAYS)) day = 1;
      var at = n.at != null ? String(n.at) : "";
      var note = { id: id, day: day, work: work, text: text, at: at };
      if (typeof n.editedAt === "string" && n.editedAt) note.editedAt = n.editedAt;
      var changed = String(n.id) !== id || Number(n.day) !== day || n.work !== work || n.text !== text;
      if (changed) migrated.push(note);
      out.push(note);
    });
    return { notes: out, migrated: migrated.filter(Boolean) };
  }

  var confirmWait = null;
  function onConfirmKey(e) {
    if (e.key === "Escape") { e.preventDefault(); closeConfirm(false); return; }
    if (e.key !== "Tab") return;
    var btns = [$("confirmCancel"), $("confirmOk")].filter(Boolean);
    if (!btns.length) return;
    var i = btns.indexOf(document.activeElement);
    e.preventDefault();
    if (e.shiftKey) btns[(i <= 0 ? btns.length : i) - 1].focus();
    else btns[(i + 1) % btns.length].focus();
  }
  function closeConfirm(result) {
    var back = $("confirmBack");
    if (back) back.hidden = true;
    document.removeEventListener("keydown", onConfirmKey, true);
    try { document.body.style.overflow = ""; } catch (err) {}
    if (confirmWait) { var fn = confirmWait; confirmWait = null; fn(!!result); }
  }
  function askConfirm(opts) {
    if (confirmWait) closeConfirm(false);
    var back = $("confirmBack");
    if (!back) {
      back = h("div", { id: "confirmBack", class: "modal-back", hidden: "hidden", role: "presentation" }, [
        h("div", { class: "modal", id: "confirmBox", role: "dialog", "aria-modal": "true",
          "aria-labelledby": "confirmTitle" }, [
          h("p", { id: "confirmTitle", class: "modal-title" }),
          h("div", { class: "n-actions" }, [
            h("button", { type: "button", class: "btn", id: "confirmCancel" }),
            h("button", { type: "button", class: "btn primary", id: "confirmOk" })
          ])
        ])
      ]);
      back.addEventListener("click", function (e) { if (e.target === back) closeConfirm(false); });
      ($("app") || document.body).appendChild(back);
      $("confirmCancel").addEventListener("click", function () { closeConfirm(false); });
      $("confirmOk").addEventListener("click", function () { closeConfirm(true); });
    }
    $("confirmTitle").textContent = tr(opts.title);
    $("confirmCancel").textContent = tr(opts.cancel || "取消");
    $("confirmOk").textContent = tr(opts.ok || "確定");
    back.hidden = false;
    document.addEventListener("keydown", onConfirmKey, true);
    try { document.body.style.overflow = "hidden"; } catch (err) {}
    $("confirmCancel").focus();
    return new Promise(function (resolve) { confirmWait = resolve; });
  }
  function requestDelete(n) {
    askConfirm({ title: "確定要刪除這則心得嗎？", ok: "刪除", cancel: "取消" })
      .then(function (yes) { if (yes) deleteNote(n); });
  }

  function load() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") || {}; } catch (e) { s = {}; }
    state.read = s.read || {};
    state.ts = s.ts && typeof s.ts === "object" ? s.ts : {};
    state.tomb = s.tomb && typeof s.tomb === "object" ? s.tomb : {};
    var norm = normalizeNotes(Array.isArray(s.reflections) ? s.reflections : []);
    state.notes = norm.notes;
    if (THEMES.some(function (t) { return t.id === s.themeId; })) state.themeId = s.themeId;
    if (s.script === "hans" || s.script === "hant") state.script = s.script;
    if (typeof s.fontStep === "number" && s.fontStep >= 0 && s.fontStep < FONT_STEPS.length) state.fontStep = s.fontStep;
    if (s.orderMode === "random" || s.orderMode === "sequential") state.orderMode = s.orderMode;
    state.deck = syncDeck(s.deck);
    if (state.deck.length) {
      var idx = typeof s.deckIndex === "number" ? s.deckIndex : 0;
      state.deckIndex = Math.min(Math.max(idx, 0), state.deck.length - 1);
    }
    state.langView = s.langView || {};
    state.sync = s.sync && typeof s.sync === "object" ? s.sync : {};
    state.sync.owner = state.sync.owner || "";
    state.sync.dirty = state.sync.dirty && typeof state.sync.dirty === "object" ? state.sync.dirty : {};
    state.sync.lastPull = state.sync.lastPull || "";
    // 舊資料（還沒有修改時間）：心得用 id 當建立時間，已讀標記給最小的時間
    state.notes.forEach(function (n) { if (!state.ts["n:" + n.id]) state.ts["n:" + n.id] = parseInt(n.id, 10) || 1; });
    Object.keys(state.read).forEach(function (k) { if (!state.ts["r:" + k]) state.ts["r:" + k] = 1; });
    if (norm.migrated.length) {
      norm.migrated.forEach(function (n) {
        state.sync.dirty["n:" + n.id] = state.ts["n:" + n.id] || Date.now();
      });
    }
    state.startDate = validDate(s.startDate) ? s.startDate : taipeiToday();  // 預設：第一次打開的那天
    state.lastOpened = s.lastOpened || "";
    state.savedDay = typeof s.day === "number" ? s.day : null;
    if (norm.migrated.length) save();
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        read: state.read, reflections: state.notes, themeId: state.themeId, fontStep: state.fontStep,
        script: state.script, ts: state.ts, tomb: state.tomb, sync: state.sync,
        orderMode: state.orderMode, deck: state.deck, deckIndex: state.deckIndex,
        langView: state.langView, day: state.day, startDate: state.startDate, lastOpened: taipeiToday()
      }));
      state.persistOk = true;
    } catch (e) { state.persistOk = false; }
    $("persistMsg").textContent = state.persistOk
      ? tr("心得與進度會儲存在這個瀏覽器裡。")
      : tr("目前環境無法儲存，重新整理後心得會消失。");
  }

  /* ---------- 同步用的修改標記（只在登入帳號時才會真的送出） ---------- */
  function touch(k) {
    var now = Date.now();
    state.ts[k] = now;
    state.sync.dirty[k] = now;
    if (changeCb) window.setTimeout(changeCb, 0);
  }
  function setPref(name, val) {
    if (state[name] === val) return false;
    state[name] = val;
    touch("p:" + name);
    return true;
  }

  function scrollToId(id) {
    window.setTimeout(function () {
      var el = $(id);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }

  /* ---------- 資料載入（每天一個檔案，用到才抓） ---------- */
  function getJSON(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }
  function loadDay(n) {
    if (dayCache[n]) return Promise.resolve(dayCache[n]);
    if (n > state.ready) return Promise.resolve("missing");
    return getJSON("data/days/" + pad3(n) + ".json")
      .then(function (d) { dayCache[n] = d; return d; })
      .catch(function () { return "missing"; });
  }
  function loadPlan(n) {
    var c = Math.ceil(n / 100);
    if (planCache[c]) return Promise.resolve(planCache[c]);
    return getJSON("data/plan/" + ("0" + c).slice(-2) + ".json")
      .then(function (p) { planCache[c] = p; return p; })
      .catch(function () { return null; });
  }
  function planEntry(plan, n) {
    if (!plan || !plan.days) return null;
    for (var i = 0; i < plan.days.length; i++) if (plan.days[i].day === n) return plan.days[i];
    return null;
  }

  /* ---------- 渲染 ---------- */
  function renderSettings() {
    $("app").setAttribute("data-theme", state.themeId);
    document.documentElement.style.setProperty("--fs", FONT_STEPS[state.fontStep] + "px");
    document.body.style.background = THEME_BAR[state.themeId];
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", THEME_BAR[state.themeId]);

    var box = $("themes");
    box.textContent = "";
    THEMES.forEach(function (t) {
      var on = t.id === state.themeId;
      box.appendChild(h("button", {
        type: "button", class: "btn theme" + (on ? " on" : ""),
        style: "--tbg:" + t.bg + ";--tfg:" + t.fg + ";--tborder:" + t.border,
        "aria-pressed": on ? "true" : "false",
        text: (on ? "✓ " : "") + tr(t.label),
        onclick: function () { setPref("themeId", t.id); save(); renderSettings(); }
      }));
    });

    $("fontLabel").textContent = tr("字級") + "：" + FONT_STEPS[state.fontStep] + "px";
    $("fontDown").disabled = state.fontStep === 0;
    $("fontUp").disabled = state.fontStep === FONT_STEPS.length - 1;
    var rnd = isRandom();
    $("orderLabel").textContent = tr("每日順序：" + (rnd
      ? "隨機順序 · 第 " + (state.deckIndex + 1) + " / " + state.deck.length + " 篇（只在已上線的天數裡抽）"
      : "依序"));
    $("orderSeq").className = "btn" + (state.orderMode === "sequential" ? " on" : "");
    $("orderRand").className = "btn" + (state.orderMode === "random" ? " on" : "");
    $("startDate").value = state.startDate;
    $("startInfo").textContent = tr("第 1 天 = " + state.startDate.replace(/-/g, "/") + "。今天是第 " + todayNumber() + " 天（台北時間）。");
    applyStaticZh();
    renderAccountBar();
    updateNav();
  }

  function isRandom() { return state.orderMode === "random" && state.deck.length > 0; }

  function updateNav() {
    var rnd = isRandom();
    $("prev").disabled = rnd ? state.deckIndex === 0 : state.day <= 1;
    $("next").disabled = rnd ? false : state.day >= Math.min(state.ready, TOTAL_DAYS);
  }

  function renderMetrics() {
    var today = WORK_KINDS.filter(function (k) { return state.read[readKey(state.day, k)] === true; }).length;
    var completed = 0;
    for (var d = 1; d <= TOTAL_DAYS; d++) if (isDayComplete(d)) completed++;
    var streak = 0;
    for (var i = todayNumber(); i >= 1; i--) { if (isDayComplete(i)) streak++; else if (i !== todayNumber()) break; }
    var items = [
      [tr("這天已讀"), today + " / 3"],
      [tr("總進度"), completed + " / " + TOTAL_DAYS],
      [tr("連續完成"), streak + " " + tr("天")],
      [tr("我的心得"), state.notes.length + " " + tr("則")]
    ];
    var box = $("metrics");
    box.textContent = "";
    items.forEach(function (m) {
      box.appendChild(h("div", { class: "panel metric" }, [
        h("div", { class: "m-l", text: m[0] }), h("div", { class: "m-v", text: m[1] })
      ]));
    });
    var pct = Math.round(completed / TOTAL_DAYS * 1000) / 10;
    $("progressBar").style.width = Math.max(pct, completed ? 1 : 0) + "%";
    $("progressText").textContent = tr("1000 天挑戰：已完成 " + completed + " 天（" + pct + "%）· 目前已上線第 1–" + state.ready + " 天");
  }

  function renderWork(work, kind) {
    var key = readKey(state.day, kind);
    var hasZh = !!work.textZh;
    var view = hasZh ? (state.langView[key] || "zh") : "orig";
    var showingZh = (hasZh && view === "zh") || (!hasZh && isZhLang(work.language));
    var raw = hasZh && view === "zh" ? work.textZh : work.text;
    // 中譯、白話、文言／現代中文原文要轉寫；外文原文（英、日、俄…）原樣顯示
    var shown = showingZh || (view === "orig" && isZhLang(work.language)) ? trw(raw) : raw;
    var props = [
      ["作者", work.author], ["國別", work.country], ["年份", work.year],
      ["語文", work.language], ["出處", work.source]
    ];
    if (work.textZh) props.push(["譯文", work.zhLabel || "本站譯文"]);
    if (work.note) props.push(["說明", work.note]);
    var isRead = state.read[key] === true;
    var zhLang = state.script === "hans" ? "zh-Hans" : "zh-Hant";

    var head = [h("div", { class: "kind", text: kindLabel(kind) }), h("h2", { text: trw(work.title) })];
    if (work.titleZh && work.titleZh !== work.title) head.push(h("div", { class: "subtitle", text: trw(work.titleZh) }));
    var sec = h("section", { id: ANCHORS[kind] }, [
      h("div", { class: "work-head" }, head),
      h("div", { class: "props" }, props.map(function (p) {
        var isUrl = /^https?:\/\//.test(p[1] || "");
        var val = isUrl
          ? h("a", { href: p[1], target: "_blank", rel: "noopener noreferrer", text: p[1] })
          : h("span", { text: trw(p[1]) });
        return h("div", { class: "prop" }, [h("b", { text: tr(p[0]) }), val]);
      }))
    ]);
    if (hasZh) {
      sec.appendChild(h("div", { class: "row langrow" }, [
        h("button", { type: "button", class: "btn" + (view === "zh" ? " on" : ""), text: tr("中譯"),
          onclick: function () { state.langView[key] = "zh"; save(); renderWorks(); } }),
        h("button", { type: "button", class: "btn" + (view === "orig" ? " on" : ""), text: trw(work.origLabel || "原文"),
          onclick: function () { state.langView[key] = "orig"; save(); renderWorks(); } })
      ]));
    }
    var readingLang = (view === "zh" || isZhLang(work.language)) ? zhLang : undefined;
    sec.appendChild(h("div", { class: "panel reading" + (kind === "poem" ? " poem" : ""), lang: readingLang, text: shown }));
    if (work.baihua) {
      sec.appendChild(h("div", { class: "panel baihua", lang: zhLang }, [h("strong", { text: tr("白話：") }), trw(work.baihua)]));
    }
    sec.appendChild(h("button", {
      type: "button", class: "btn readbtn" + (isRead ? " on" : ""), "aria-pressed": isRead ? "true" : "false",
      text: tr(isRead ? "☑ 已讀完這篇（再按取消）" : "☐ 標記為已讀"),
      onclick: function () { state.read[key] = !isRead; touch("r:" + key); save(); renderWorks(); renderMetrics(); }
    }));
    return sec;
  }

  function renderNotReady(n) {
    var box = $("works");
    box.textContent = "";
    var panel = h("div", { class: "panel notready" }, [
      h("h2", { text: tr("第 " + n + " 天的內容還在準備中") }),
      h("p", { text: tr("目前已上線到第 " + state.ready + " 天，之後會分批新增。先回去讀前面的天數，或寫寫心得吧。") })
    ]);
    box.appendChild(panel);
    var back = h("button", { type: "button", class: "btn primary wide", text: tr("回到第 " + state.ready + " 天"),
      onclick: function () { showDay(Math.min(state.ready, n)); } });
    panel.appendChild(back);
    loadPlan(n).then(function (plan) {
      var e = planEntry(plan, n);
      if (!e || state.day !== n) return;
      panel.insertBefore(h("p", { class: "label", text: tr("預定篇目：") }), back);
      panel.insertBefore(h("ul", { class: "planned" }, e.works.map(function (w) {
        return h("li", { text: trw((KIND_LABEL[w.type] || w.type) + "｜" + (w.titleZh || w.title) + "　" + (w.authorZh || w.author) + "（" + w.country + "）") });
      })), back);
    });
  }

  function renderWorks() {
    var n = state.day;
    var token = ++renderToken;
    var entry = dayCache[n];
    if (entry && entry !== "missing") { draw(entry); return; }
    if (n > state.ready) { renderNotReady(n); return; }
    $("works").textContent = "";
    $("works").appendChild(h("p", { class: "panel", text: tr("載入第 " + n + " 天……") }));
    loadDay(n).then(function (d) {
      if (token !== renderToken) return;
      if (d === "missing") renderNotReady(n); else draw(d);
    });
    function draw(d) {
      var box = $("works");
      box.textContent = "";
      WORK_KINDS.forEach(function (kind, i) { box.appendChild(renderWork(d.works[i], kind)); });
      if (n + 1 <= state.ready) loadDay(n + 1);  // 預先載入下一天
    }
  }

  function renderDayHeader() {
    var tn = todayNumber();
    $("dayHeading").textContent = tr("第 " + state.day + " 天" + (state.day === tn ? "（今天）" : ""));
    $("dayDate").textContent = tr("對應日期：" + dateOfDay(state.day) + (state.day === tn ? "" : " · 今天是第 " + tn + " 天"));
    $("goToday").hidden = state.day === tn;
    $("goToday").textContent = tr("回到今天（第 " + tn + " 天）");
    var sel = $("daySelect");
    var want = Math.min(state.ready, TOTAL_DAYS);
    var extra = state.day > want ? state.day : 0;
    var selKey = want + ":" + extra + ":" + state.script;
    if (sel.getAttribute("data-n") !== selKey) {
      sel.textContent = "";
      for (var d = 1; d <= want; d++) {
        sel.appendChild(h("option", { value: String(d), text: tr("第 " + d + " 天" + (d === tn ? "（今天）" : "") + (isDayComplete(d) ? " ✓" : "")) }));
      }
      if (extra) sel.appendChild(h("option", { value: String(extra), text: tr("第 " + extra + " 天（準備中）") }));
      sel.setAttribute("data-n", selKey);
    }
    sel.value = String(state.day);
    $("notesHeading").textContent = tr("第 " + state.day + " 天的心得（" + state.notes.filter(function (n) { return Number(n.day) === state.day; }).length + "）");
    $("eyebrow").textContent = tr("今天是第 " + tn + " 天 · 共 1000 天");
    document.title = tr("第 " + state.day + " 天") + "｜The Bradbury Challenge";
  }

  function stashEditDraft() {
    var box = $("editNoteBox");
    if (box && editingId && box.getAttribute("data-note-id") === editingId) editDraft = box.value;
  }
  function closeEdit() { editingId = ""; editDraft = ""; }

  function startEdit(n) {
    stashEditDraft();
    editingId = n.id;
    editDraft = n.text;
    renderNotes();
    var ta = $("editNoteBox");
    if (ta) {
      ta.focus();
      var len = ta.value.length;
      try { ta.setSelectionRange(len, len); } catch (e) {}
    }
    var actions = document.querySelector(".note.editing .n-actions");
    var bar = $("dayNav");
    if (actions && bar) {
      var need = actions.getBoundingClientRect().bottom - bar.getBoundingClientRect().top + 12;
      if (need > 0) window.scrollBy(0, need);
    }
  }

  function saveEdit() {
    var box = $("editNoteBox");
    var text = (box ? box.value : editDraft || "").trim();
    if (!text) return;
    var n = null;
    state.notes.forEach(function (x) { if (x.id === editingId) n = x; });
    if (!n) { closeEdit(); renderNotes(); return; }
    if (text !== n.text) {
      n.text = text;
      n.editedAt = formatTaipei(new Date());
      touch("n:" + n.id);
      save();
    }
    closeEdit();
    renderNotes(); renderMetrics(); renderDayHeader();
  }

  function deleteNote(n) {
    if (editingId === n.id) closeEdit();
    state.notes = state.notes.filter(function (x) { return x.id !== n.id; });
    delete state.ts["n:" + n.id];
    state.tomb[n.id] = Date.now(); state.sync.dirty["n:" + n.id] = state.tomb[n.id];
    if (changeCb) window.setTimeout(changeCb, 0);
    save(); renderNotes(); renderMetrics(); renderDayHeader();
  }

  function renderNotes() {
    stashEditDraft();
    var box = $("noteTargets");
    box.textContent = "";
    ["day", "story", "poem", "essay"].forEach(function (k) {
      box.appendChild(h("button", { type: "button", class: "btn" + (state.noteTarget === k ? " on" : ""), text: kindLabel(k),
        onclick: function () { state.noteTarget = k; renderNotes(); } }));
    });
    var list = $("notesList");
    list.textContent = "";
    var mine = state.notes.filter(function (n) { return Number(n.day) === state.day; });
    if (!mine.length) {
      list.appendChild(h("p", { class: "small", text: tr("還沒有心得，讀完就寫幾句吧。") }));
      return;
    }
    mine.forEach(function (n) {
      var kids = [
        h("div", { class: "n-h", text: kindLabel(n.work) + " · " + n.at }),
        n.editedAt ? h("div", { class: "n-ed", text: tr("已編輯") + " · " + n.editedAt }) : null
      ];
      if (editingId === n.id) {
        kids.push(
          h("textarea", { id: "editNoteBox", class: "n-editbox", rows: "6", maxlength: "6000",
            "data-note-id": n.id, "aria-label": tr("編輯心得內容") }),
          h("div", { class: "n-actions" }, [
            h("button", { type: "button", class: "btn primary n-save", text: tr("儲存修改"), onclick: saveEdit }),
            h("button", { type: "button", class: "btn n-cancel", text: tr("取消"), onclick: function () { closeEdit(); renderNotes(); } })
          ])
        );
        list.appendChild(h("div", { class: "panel note editing" }, kids));
        var ta = $("editNoteBox");
        if (ta) ta.value = editDraft;
      } else {
        kids.push(
          h("div", { class: "n-b", text: n.text }),
          h("div", { class: "n-actions" }, [
            h("button", { type: "button", class: "btn n-edit", text: tr("編輯"), onclick: function () { startEdit(n); } }),
            h("button", { type: "button", class: "btn n-del", text: tr("刪除"), onclick: function () { requestDelete(n); } })
          ])
        );
        list.appendChild(h("div", { class: "panel note" }, kids));
      }
    });
  }

  function renderAll() {
    renderSettings(); renderDayHeader(); renderMetrics(); renderWorks(); renderNotes();
    document.dispatchEvent(new Event("bc:render"));
  }

  /* ---------- 帳號列（沒登入時的預設文字；登入後由 account.js 接手） ---------- */
  function renderAccountBar() {
    if (state.accountActive) return;
    $("syncStatus").textContent = tr("未登入．資料只存在這個瀏覽器");
    $("accountBtn").textContent = tr("登入／註冊");
  }

  /* ---------- 給 account.js 用的窄介面 ---------- */
  function syncItems() {
    var out = [];
    state.notes.forEach(function (n) {
      var val = { day: n.day, work: n.work, text: n.text, at: n.at };
      if (n.editedAt) val.editedAt = n.editedAt;
      out.push({ kind: "note", key: n.id, value: val, deleted: false, ts: state.ts["n:" + n.id] || 1 });
    });
    Object.keys(state.tomb).forEach(function (id) {
      out.push({ kind: "note", key: id, value: {}, deleted: true, ts: state.tomb[id] });
    });
    Object.keys(state.read).forEach(function (k) {
      out.push({ kind: "read", key: k, value: { v: !!state.read[k] }, deleted: false, ts: state.ts["r:" + k] || 1 });
    });
    SYNC_PREFS.forEach(function (name) {
      out.push({ kind: "pref", key: name, value: { v: state[name] }, deleted: false, ts: state.ts["p:" + name] || 0 });
    });
    return out;
  }
  function itemId(it) { return (it.kind === "note" ? "n:" : it.kind === "read" ? "r:" : "p:") + it.key; }

  function applyRemote(list) {
    var scriptChanged = false;
    var startChanged = false;
    list.forEach(function (it) {
      var id = itemId(it);
      var ts = it.ts || 0;
      if (it.kind === "note") {
        state.notes = state.notes.filter(function (n) { return n.id !== it.key; });
        if (it.deleted) {
          if (editingId === it.key) closeEdit();
          state.tomb[it.key] = ts; delete state.ts[id];
        } else {
          var v = it.value || {};
          if (typeof v.text !== "string" || WORK_KEYS.indexOf(v.work) < 0) return;
          delete state.tomb[it.key];
          var note = { id: it.key, day: Number(v.day) || 1, work: v.work, text: v.text, at: String(v.at || "") };
          if (typeof v.editedAt === "string" && v.editedAt) note.editedAt = v.editedAt;
          state.notes.push(note);
          state.ts[id] = ts;
        }
      } else if (it.kind === "read") {
        if (it.value && typeof it.value.v === "boolean") { state.read[it.key] = it.value.v; state.ts[id] = ts; }
      } else if (it.kind === "pref") {
        var val = it.value ? it.value.v : undefined;
        if (it.key === "themeId" && THEMES.some(function (x) { return x.id === val; })) state.themeId = val;
        else if (it.key === "fontStep" && typeof val === "number" && val >= 0 && val < FONT_STEPS.length) state.fontStep = val;
        else if (it.key === "orderMode" && (val === "random" || val === "sequential")) {
          state.orderMode = val;
          if (val === "random" && !state.deck.length) {
            var cur = state.day <= state.ready ? state.day : null;
            var rest = shuffle(availableDays()).filter(function (n) { return n !== cur; });
            state.deck = cur ? [cur].concat(rest) : rest; state.deckIndex = 0;
          }
        }
        else if (it.key === "script" && (val === "hans" || val === "hant")) { if (val !== state.script) scriptChanged = val; }
        else if (it.key === "startDate" && validDate(val)) {
          if (daysBetween(val, taipeiToday()) >= 0 && val !== state.startDate) { state.startDate = val; startChanged = true; }
        } else return;
        state.ts[id] = ts;
      }
      delete state.sync.dirty[id];
    });
    state.notes.sort(function (a, b) { return (parseInt(b.id, 10) || 0) - (parseInt(a.id, 10) || 0); });
    if (startChanged) state.day = todayNumber();
    var done = function () { save(); renderAll(); };
    if (scriptChanged === "hans") {   // 回傳 Promise：畫面真的更新完才算同步完成
      return ensureConverter().then(function () { state.script = "hans"; done(); }).catch(done);
    }
    if (scriptChanged === "hant") state.script = "hant";
    done();
    return Promise.resolve();
  }

  var WORK_KEYS = ["day", "story", "poem", "essay"];

  window.BC = {
    h: h, tr: tr, trw: trw, $: $,
    items: syncItems,
    itemId: itemId,
    apply: applyRemote,
    dirtyIds: function () { return Object.keys(state.sync.dirty); },
    dirtyItems: function () {
      var map = {}; syncItems().forEach(function (it) { map[itemId(it)] = it; });
      return Object.keys(state.sync.dirty).map(function (k) { return map[k]; }).filter(Boolean);
    },
    clean: function (it) {   // 送出成功後移除待同步標記（若期間又改過就保留）
      var id = itemId(it);
      if (state.sync.dirty[id] === it.ts) delete state.sync.dirty[id];
      else if (state.sync.dirty[id] && state.sync.dirty[id] <= it.ts) delete state.sync.dirty[id];
    },
    dropDirty: function (it) { delete state.sync.dirty[itemId(it)]; },
    meta: function () { return state.sync; },
    saveMeta: function () { save(); },
    wipe: function () {     // 登出／換帳號：清掉個人資料，保留閱讀設定
      closeConfirm(false); closeEdit();
      state.read = {}; state.notes = []; state.tomb = {}; state.ts = {};
      state.sync = { owner: "", dirty: {}, lastPull: "" };
      state.langView = {};
      save(); renderAll();
    },
    onChange: function (fn) { changeCb = fn; },
    setActive: function (on) { state.accountActive = !!on; if (!on) renderAccountBar(); },
    isHans: function () { return state.script === "hans"; },
    ready: function () { return state.ready > 0; }
  };

  /* ---------- 行為 ---------- */
  function showDay(n) {
    state.day = n; save(); renderAll(); scrollToId("works-top");
  }
  function jumpToDay(n) {
    if (isRandom()) {
      var f = state.deck.indexOf(n);
      if (f >= 0) state.deckIndex = f;
    }
    showDay(n);
  }
  function goPrev() {
    if (isRandom()) {
      if (state.deckIndex > 0) { state.deckIndex--; showDay(state.deck[state.deckIndex]); }
      return;
    }
    if (state.day > 1) showDay(Math.min(state.day - 1, state.ready));
  }
  function goNext() {
    if (isRandom()) {
      if (state.deckIndex < state.deck.length - 1) { state.deckIndex++; showDay(state.deck[state.deckIndex]); return; }
      state.deck = shuffle(availableDays(), state.day); state.deckIndex = 0; showDay(state.deck[0]);
      return;
    }
    if (state.day < state.ready) showDay(state.day + 1);
  }
  function pickRandom() {
    if (!isRandom() || state.deckIndex >= state.deck.length - 1) {
      setPref("orderMode", "random");
      state.deck = shuffle(availableDays(), state.day);
      state.deckIndex = 0;
      showDay(state.deck[0]);
      return;
    }
    state.deckIndex++;
    showDay(state.deck[state.deckIndex]);
  }
  function chooseOrder(mode) {
    setPref("orderMode", mode);
    if (mode === "random" && state.deck.length === 0) {
      var cur = state.day <= state.ready ? state.day : null;
      var rest = shuffle(availableDays()).filter(function (n) { return n !== cur; });
      state.deck = cur ? [cur].concat(rest) : rest;
      state.deckIndex = 0;
    }
    save(); renderSettings();
  }
  function setStartDate(v) {
    if (!validDate(v)) return;
    if (daysBetween(v, taipeiToday()) < 0) v = taipeiToday();   // 第 1 天不能在未來
    setPref("startDate", v);
    state.day = todayNumber();
    save(); renderAll();
  }
  function saveNote() {
    var box = $("noteBox");
    var text = box.value.trim();
    if (!text) return;
    var nid = Date.now() + "-" + Math.random().toString(36).slice(2, 6);
    state.notes.unshift({ id: nid, day: state.day, work: state.noteTarget, text: text, at: formatTaipei(new Date()) });
    touch("n:" + nid);
    box.value = "";
    save(); renderNotes(); renderMetrics(); renderDayHeader();
  }

  /* ---------- 帳號功能：用到才載入（登入過、或點「登入／註冊」、或從重設密碼信連回來） ---------- */
  var accountLoading = null;
  function loadAccount() {
    if (window.BCAccount) return Promise.resolve(window.BCAccount);
    if (accountLoading) return accountLoading;
    accountLoading = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = assetUrl("js/account.js");
      s.onload = function () { resolve(window.BCAccount); };
      s.onerror = function () { accountLoading = null; reject(new Error("account.js")); };
      document.head.appendChild(s);
    });
    return accountLoading;
  }
  function wantsAccount() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        if (/^sb-.+-auth-token$/.test(localStorage.key(i) || "")) return true;
      }
    } catch (e) {}
    return /(^|[#&?])(access_token|error_code|error_description|type=recovery)/.test(location.hash + "&" + location.search);
  }

  function bind() {
    $("accountBtn").addEventListener("click", function () {
      $("accountBtn").disabled = true;
      loadAccount().then(function (a) { a.toggle(); })
        .catch(function () { $("syncStatus").textContent = tr("無法載入帳號功能，請檢查網路後再試。"); })
        .then(function () { $("accountBtn").disabled = false; });
    });
    $("fontDown").addEventListener("click", function () { setPref("fontStep", Math.max(0, state.fontStep - 1)); save(); renderSettings(); });
    $("fontUp").addEventListener("click", function () { setPref("fontStep", Math.min(FONT_STEPS.length - 1, state.fontStep + 1)); save(); renderSettings(); });
    $("fontReset").addEventListener("click", function () { setPref("fontStep", DEFAULT_FONT); save(); renderSettings(); });
    $("scriptHant").addEventListener("click", function () { setScript("hant"); });
    $("scriptHans").addEventListener("click", function () { setScript("hans"); });
    $("orderSeq").addEventListener("click", function () { chooseOrder("sequential"); });
    $("orderRand").addEventListener("click", function () { chooseOrder("random"); });
    $("randomOne").addEventListener("click", pickRandom);
    $("daySelect").addEventListener("change", function (e) { jumpToDay(Number(e.target.value)); });
    $("startDate").addEventListener("change", function (e) { setStartDate(e.target.value); });
    $("startToday").addEventListener("click", function () { setStartDate(taipeiToday()); });
    $("goToday").addEventListener("click", function () { state.orderMode = "sequential"; jumpToDay(todayNumber()); });
    $("prev").addEventListener("click", goPrev);
    $("next").addEventListener("click", goNext);
    $("saveNote").addEventListener("click", saveNote);
    Array.prototype.forEach.call(document.querySelectorAll("[data-jump]"), function (b) {
      b.addEventListener("click", function () { scrollToId(b.getAttribute("data-jump")); });
    });
  }

  function start(progress) {
    var r = Number(progress && progress.readyThrough);
    state.ready = r >= 1 ? Math.min(r, TOTAL_DAYS) : 7;
    load();
    // 每天第一次打開時跳到「今天」；同一天內重新整理則停在上次看的那天
    var tn = todayNumber();
    var sameDay = state.lastOpened === taipeiToday();
    state.day = sameDay && state.savedDay && state.savedDay >= 1 && state.savedDay <= Math.max(state.ready, tn) ? state.savedDay : tn;
    bind();
    var go = function () { renderAll(); save(); if (wantsAccount()) loadAccount().catch(function () {}); };
    if (state.script === "hans") ensureConverter().then(go).catch(go);
    else go();
  }

  getJSON("data/progress.json")
    .then(start)
    .catch(function () { start({ readyThrough: 7 }); });
})();
