(function () {
  "use strict";

  var STORAGE_KEY = "bradbury-challenge-prototype-v1";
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
    days: [],
    day: 1,
    read: {},
    notes: [],
    themeId: "paper",
    fontStep: DEFAULT_FONT,
    orderMode: "sequential",
    deck: [],
    deckIndex: 0,
    langView: {},
    noteTarget: "day",
    persistOk: true
  };

  var $ = function (id) { return document.getElementById(id); };

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) { if (attrs[k] === undefined) delete attrs[k]; });
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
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

  function readKey(day, kind) { return day + "-" + kind; }
  function isDayComplete(day) {
    return WORK_KINDS.every(function (k) { return state.read[readKey(day, k)] === true; });
  }
  function dayNumbers() { return state.days.map(function (d) { return d.day; }); }
  function currentEntry() {
    for (var i = 0; i < state.days.length; i++) if (state.days[i].day === state.day) return state.days[i];
    return state.days[0];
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

  function validDeck(deck) {
    if (!Array.isArray(deck)) return [];
    var ids = dayNumbers().sort(function (a, b) { return a - b; });
    var sorted = deck.slice().sort(function (a, b) { return a - b; });
    if (sorted.length !== ids.length) return [];
    for (var i = 0; i < ids.length; i++) if (sorted[i] !== ids[i]) return [];
    return deck;
  }

  function load() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var s = JSON.parse(raw) || {};
      state.read = s.read || {};
      state.notes = Array.isArray(s.reflections) ? s.reflections : [];
      if (THEMES.some(function (t) { return t.id === s.themeId; })) state.themeId = s.themeId;
      if (typeof s.fontStep === "number" && s.fontStep >= 0 && s.fontStep < FONT_STEPS.length) state.fontStep = s.fontStep;
      if (s.orderMode === "random" || s.orderMode === "sequential") state.orderMode = s.orderMode;
      state.deck = validDeck(s.deck);
      if (state.deck.length) {
        var idx = typeof s.deckIndex === "number" ? s.deckIndex : 0;
        state.deckIndex = Math.min(Math.max(idx, 0), state.deck.length - 1);
      }
      state.langView = s.langView || {};
      if (typeof s.day === "number" && dayNumbers().indexOf(s.day) >= 0) state.day = s.day;
    } catch (e) { /* 無法讀取時使用預設值 */ }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        read: state.read, reflections: state.notes, themeId: state.themeId, fontStep: state.fontStep,
        orderMode: state.orderMode, deck: state.deck, deckIndex: state.deckIndex,
        langView: state.langView, day: state.day
      }));
      state.persistOk = true;
    } catch (e) { state.persistOk = false; }
    $("persistMsg").textContent = state.persistOk
      ? "心得會儲存在這個瀏覽器裡。"
      : "目前環境無法儲存，重新整理後心得會消失。";
  }

  function scrollToId(id) {
    window.setTimeout(function () {
      var el = $(id);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  }

  /* ---------- 渲染 ---------- */
  function renderSettings() {
    var app = $("app");
    app.setAttribute("data-theme", state.themeId);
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
        text: (on ? "✓ " : "") + t.label,
        onclick: function () { state.themeId = t.id; save(); renderSettings(); }
      }));
    });

    $("fontLabel").textContent = "字級：" + FONT_STEPS[state.fontStep] + "px";
    $("fontDown").disabled = state.fontStep === 0;
    $("fontUp").disabled = state.fontStep === FONT_STEPS.length - 1;
    var rnd = state.orderMode === "random" && state.deck.length > 0;
    $("orderLabel").textContent = "每日順序：" + (rnd ? "隨機順序 · 第 " + (state.deckIndex + 1) + " / " + state.deck.length + " 篇" : "依序");
    $("orderSeq").className = "btn" + (state.orderMode === "sequential" ? " on" : "");
    $("orderRand").className = "btn" + (state.orderMode === "random" ? " on" : "");
    updateNav();
  }

  function updateNav() {
    var rnd = state.orderMode === "random" && state.deck.length > 0;
    var first = state.days.length ? state.days[0].day : 1;
    var last = state.days.length ? state.days[state.days.length - 1].day : 1;
    $("prev").disabled = rnd ? state.deckIndex === 0 : state.day <= first;
    $("next").disabled = rnd ? false : state.day >= last;
  }

  function renderMetrics() {
    var today = WORK_KINDS.filter(function (k) { return state.read[readKey(state.day, k)] === true; }).length;
    var completed = state.days.filter(function (d) { return isDayComplete(d.day); }).length;
    var streak = 0;
    for (var i = 0; i < state.days.length; i++) {
      if (isDayComplete(state.days[i].day)) streak++; else break;
    }
    var items = [
      ["今日已讀", today + " / 3"],
      ["連續完成", streak + " 天"],
      ["完成天數", completed + " / " + state.days.length],
      ["我的心得", state.notes.length + " 則"]
    ];
    var box = $("metrics");
    box.textContent = "";
    items.forEach(function (m) {
      box.appendChild(h("div", { class: "panel metric" }, [
        h("div", { class: "m-l", text: m[0] }), h("div", { class: "m-v", text: m[1] })
      ]));
    });
  }

  function renderWork(work, kind) {
    var key = readKey(state.day, kind);
    var hasZh = !!work.textZh;
    var view = hasZh ? (state.langView[key] || "zh") : "orig";
    var shown = hasZh && view === "zh" ? work.textZh : work.text;
    var props = [["作者", work.author], ["國別", work.country], ["年份", work.year], ["語文", work.language], ["出處", work.source]];
    if (work.textZh) props.push(["譯文", work.zhLabel || "本站譯文"]);
    if (work.note) props.push(["說明", work.note]);
    var isRead = state.read[key] === true;

    var sec = h("section", { id: ANCHORS[kind] }, [
      h("div", { class: "work-head" }, [
        h("div", { class: "kind", text: KIND_LABEL[kind] }),
        h("h2", { text: work.title })
      ]),
      h("div", { class: "props" }, props.map(function (p) {
        return h("div", { class: "prop" }, [h("b", { text: p[0] }), h("span", { text: p[1] })]);
      }))
    ]);
    if (hasZh) {
      sec.appendChild(h("div", { class: "row langrow" }, [
        h("button", { type: "button", class: "btn" + (view === "zh" ? " on" : ""), text: "中譯",
          onclick: function () { state.langView[key] = "zh"; save(); renderWorks(); } }),
        h("button", { type: "button", class: "btn" + (view === "orig" ? " on" : ""), text: work.origLabel || "原文",
          onclick: function () { state.langView[key] = "orig"; save(); renderWorks(); } })
      ]));
    }
    sec.appendChild(h("div", { class: "panel reading" + (kind === "poem" ? " poem" : ""), lang: view === "zh" ? "zh-Hant" : undefined, text: shown }));
    if (work.baihua) {
      sec.appendChild(h("div", { class: "panel baihua" }, [h("strong", { text: "白話：" }), work.baihua]));
    }
    sec.appendChild(h("button", {
      type: "button", class: "btn readbtn" + (isRead ? " on" : ""), "aria-pressed": isRead ? "true" : "false",
      text: isRead ? "☑ 已讀完這篇（再按取消）" : "☐ 標記為已讀",
      onclick: function () { state.read[key] = !isRead; save(); renderWorks(); renderMetrics(); }
    }));
    return sec;
  }

  function renderWorks() {
    var entry = currentEntry();
    var box = $("works");
    box.textContent = "";
    WORK_KINDS.forEach(function (kind, i) { box.appendChild(renderWork(entry.works[i], kind)); });
  }

  function renderDayHeader() {
    $("dayHeading").textContent = "第 " + state.day + " 天";
    var sel = $("daySelect");
    if (sel.options.length !== state.days.length) {
      sel.textContent = "";
      state.days.forEach(function (d) {
        sel.appendChild(h("option", { value: String(d.day), text: "第 " + d.day + " 天　" + d.works[0].title }));
      });
    }
    sel.value = String(state.day);
    $("notesHeading").textContent = "第 " + state.day + " 天的心得（" + state.notes.filter(function (n) { return n.day === state.day; }).length + "）";
    $("eyebrow").textContent = "模擬版 · 樣篇 " + state.days.length + " 天";
    $("libLine").textContent = "正式版需要 1000 組、共 3000 篇不重複的作品。目前這個模擬版只放 " + state.days.length + " 天、" + state.days.length * 3 + " 篇。";
    document.title = "第 " + state.day + " 天｜The Bradbury Challenge";
  }

  function renderNotes() {
    var box = $("noteTargets");
    box.textContent = "";
    ["day", "story", "poem", "essay"].forEach(function (k) {
      box.appendChild(h("button", { type: "button", class: "btn" + (state.noteTarget === k ? " on" : ""), text: KIND_LABEL[k],
        onclick: function () { state.noteTarget = k; renderNotes(); } }));
    });
    var list = $("notesList");
    list.textContent = "";
    var mine = state.notes.filter(function (n) { return n.day === state.day; });
    if (!mine.length) {
      list.appendChild(h("p", { class: "small", text: "還沒有心得，讀完就寫幾句吧。" }));
      return;
    }
    mine.forEach(function (n) {
      list.appendChild(h("div", { class: "panel note" }, [
        h("div", { class: "n-h", text: KIND_LABEL[n.work] + " · " + n.at }),
        h("div", { class: "n-b", text: n.text }),
        h("button", { type: "button", class: "btn", text: "刪除", onclick: function () {
          state.notes = state.notes.filter(function (x) { return x.id !== n.id; });
          save(); renderNotes(); renderMetrics(); renderDayHeader();
        } })
      ]));
    });
  }

  function renderAll() {
    renderSettings(); renderDayHeader(); renderMetrics(); renderWorks(); renderNotes();
  }

  /* ---------- 行為 ---------- */
  function showDay(n) {
    state.day = n; save(); renderAll(); scrollToId("works-top");
  }
  function jumpToDay(n) {
    if (state.orderMode === "random" && state.deck.length) {
      var f = state.deck.indexOf(n);
      if (f >= 0) state.deckIndex = f;
    }
    showDay(n);
  }
  function rnd() { return state.orderMode === "random" && state.deck.length > 0; }
  function goPrev() {
    if (rnd()) {
      if (state.deckIndex > 0) { state.deckIndex--; showDay(state.deck[state.deckIndex]); }
      return;
    }
    var i = dayNumbers().indexOf(state.day);
    if (i > 0) showDay(state.days[i - 1].day);
  }
  function goNext() {
    if (rnd()) {
      if (state.deckIndex < state.deck.length - 1) { state.deckIndex++; showDay(state.deck[state.deckIndex]); return; }
      state.deck = shuffle(dayNumbers(), state.day); state.deckIndex = 0; showDay(state.deck[0]);
      return;
    }
    var i = dayNumbers().indexOf(state.day);
    if (i < state.days.length - 1) showDay(state.days[i + 1].day);
  }
  function pickRandom() {
    if (!rnd() || state.deckIndex >= state.deck.length - 1) {
      state.orderMode = "random";
      state.deck = shuffle(dayNumbers(), state.day);
      state.deckIndex = 0;
      showDay(state.deck[0]);
      return;
    }
    state.deckIndex++;
    showDay(state.deck[state.deckIndex]);
  }
  function chooseOrder(mode) {
    state.orderMode = mode;
    if (mode === "random" && state.deck.length === 0) {
      var rest = shuffle(dayNumbers()).filter(function (n) { return n !== state.day; });
      state.deck = [state.day].concat(rest);
      state.deckIndex = 0;
    }
    save(); renderSettings();
  }
  function saveNote() {
    var box = $("noteBox");
    var text = box.value.trim();
    if (!text) return;
    state.notes.unshift({ id: String(Date.now()), day: state.day, work: state.noteTarget, text: text, at: formatTaipei(new Date()) });
    box.value = "";
    save(); renderNotes(); renderMetrics(); renderDayHeader();
  }

  function bind() {
    $("fontDown").addEventListener("click", function () { state.fontStep = Math.max(0, state.fontStep - 1); save(); renderSettings(); });
    $("fontUp").addEventListener("click", function () { state.fontStep = Math.min(FONT_STEPS.length - 1, state.fontStep + 1); save(); renderSettings(); });
    $("fontReset").addEventListener("click", function () { state.fontStep = DEFAULT_FONT; save(); renderSettings(); });
    $("orderSeq").addEventListener("click", function () { chooseOrder("sequential"); });
    $("orderRand").addEventListener("click", function () { chooseOrder("random"); });
    $("randomOne").addEventListener("click", pickRandom);
    $("daySelect").addEventListener("change", function (e) { jumpToDay(Number(e.target.value)); });
    $("prev").addEventListener("click", goPrev);
    $("next").addEventListener("click", goNext);
    $("saveNote").addEventListener("click", saveNote);
    Array.prototype.forEach.call(document.querySelectorAll("[data-jump]"), function (b) {
      b.addEventListener("click", function () { scrollToId(b.getAttribute("data-jump")); });
    });
  }

  function start(data) {
    state.days = (data.days || []).slice().sort(function (a, b) { return a.day - b.day; });
    if (!state.days.length) throw new Error("no days");
    state.day = state.days[0].day;
    load();
    bind();
    renderAll();
    save();
  }

  fetch("data/works.json")
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(start)
    .catch(function () {
      var w = $("works");
      w.textContent = "";
      w.appendChild(h("p", { class: "panel", text: "無法載入作品資料（data/works.json）。請透過網址開啟，不要直接開啟檔案。" }));
    });
})();
