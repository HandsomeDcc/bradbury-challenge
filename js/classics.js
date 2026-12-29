/* 名著區（classics/）：書目、目錄、逐回閱讀。
   - 沿用首頁的 localStorage（bradbury-challenge-prototype-v1）裡的配色 themeId、字級 fontStep、用字 script，
     在這裡調整也會寫回同一份設定，首頁同步跟著變。
   - 每一回是獨立的 JSON（classics/<book>/ch/<id>.json），開到哪一回才載入哪一回。
   - 上次讀到的回數存在 localStorage 的 bradbury-classics-progress-v1。 */
(function () {
  "use strict";

  var SETTINGS_KEY = "bradbury-challenge-prototype-v1";
  var PROGRESS_KEY = "bradbury-classics-progress-v1";
  var THEMES = [
    { id: "paper", label: "白底黑字", bg: "#ffffff", fg: "#111111", border: "#6f6a62" },
    { id: "night", label: "黑底白字", bg: "#121212", fg: "#f4f4f4", border: "#9a9a9a" },
    { id: "blue", label: "淺藍底深藍字", bg: "#e8f2fb", fg: "#0a2540", border: "#4f7aa3" },
    { id: "cream", label: "米黃底咖啡字", bg: "#f7edd3", fg: "#3a2210", border: "#8a6b45" },
    { id: "green", label: "淺綠底深綠字", bg: "#e7f4e4", fg: "#0d3320", border: "#4f8566" }
  ];
  var FONT_STEPS = [16, 17, 19, 21, 23, 26, 30];
  var DEFAULT_FONT = 2;

  var app = document.getElementById("app");
  var page = app.getAttribute("data-page");
  var root = page === "books" ? "../" : "../../";   // 網站根目錄（相對本頁）
  var prefs = { themeId: "paper", fontStep: DEFAULT_FONT, script: "hant" };

  function readJSON(key) {
    try { return JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch (e) { return {}; }
  }
  function loadPrefs() {
    var s = readJSON(SETTINGS_KEY);
    if (THEMES.some(function (t) { return t.id === s.themeId; })) prefs.themeId = s.themeId;
    if (typeof s.fontStep === "number" && s.fontStep >= 0 && s.fontStep < FONT_STEPS.length) prefs.fontStep = s.fontStep;
    if (s.script === "hans" || s.script === "hant") prefs.script = s.script;
  }
  function savePref(name, value) {
    prefs[name] = value;
    try {
      var s = readJSON(SETTINGS_KEY);
      s[name] = value;
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    } catch (e) {}
  }
  function loadProgress() { return readJSON(PROGRESS_KEY); }
  function saveProgress(book, id) {
    try {
      var p = loadProgress();
      p[book] = { id: id, at: Date.now() };
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
    } catch (e) {}
  }

  /* ---------- 繁／簡 ---------- */
  var converter = null, uiConverter = null, converterLoading = null;
  function ensureConverter() {
    if (converter) return Promise.resolve();
    if (converterLoading) return converterLoading;
    converterLoading = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = root + "js/opencc-t2cn.js";
      s.async = true;
      s.onload = function () {
        try {
          converter = window.OpenCC.Converter({ from: "tw", to: "cn" });
          uiConverter = window.OpenCC.ConverterFactory(window.OpenCC.Locale.from.twp, window.OpenCC.Locale.to.cn, []);
          resolve();
        } catch (e) { converterLoading = null; reject(e); }
      };
      s.onerror = function () { converterLoading = null; reject(new Error("opencc")); };
      document.head.appendChild(s);
    });
    return converterLoading;
  }
  function hans() { return prefs.script === "hans" && !!converter; }
  function tr(s) { return s == null || !hans() ? s : uiConverter(String(s)); }
  function trw(s) { return s == null || !hans() ? s : converter(String(s)); }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function zh(e, text) {   // 介面文字：記下原文，切換用字時重轉
    e.setAttribute("data-zh-src", text);
    e.textContent = tr(text);
    return e;
  }
  function applyChrome() {
    var isHans = prefs.script === "hans";
    document.documentElement.lang = isHans ? "zh-Hans" : "zh-Hant-TW";
    app.setAttribute("data-script", isHans ? "hans" : "hant");
    app.setAttribute("data-theme", prefs.themeId);
    document.documentElement.style.setProperty("--fs", FONT_STEPS[prefs.fontStep] + "px");
    var t = THEMES.filter(function (x) { return x.id === prefs.themeId; })[0] || THEMES[0];
    document.body.style.background = t.bg;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", t.bg);
    document.querySelectorAll("[data-zh]").forEach(function (n) {
      if (!n.hasAttribute("data-zh-src")) n.setAttribute("data-zh-src", n.getAttribute("data-zh") || n.textContent);
      n.textContent = tr(n.getAttribute("data-zh-src"));
    });
    document.title = tr(document.documentElement.getAttribute("data-title-src") || document.title);
  }

  /* ---------- 閱讀設定（配色、字級、用字） ---------- */
  var rerender = function () {};
  function settingsBox() {
    var d = el("details", "settings");
    d.appendChild(zh(el("summary"), "閱讀設定（配色、字級、用字）"));
    d.appendChild(zh(el("div", "label"), "配色"));
    var row = el("div", "row");
    THEMES.forEach(function (t) {
      var b = zh(el("button", "btn theme" + (prefs.themeId === t.id ? " on" : "")), t.label);
      b.type = "button";
      b.style.setProperty("--tbg", t.bg); b.style.setProperty("--tfg", t.fg); b.style.setProperty("--tborder", t.border);
      b.setAttribute("aria-pressed", prefs.themeId === t.id ? "true" : "false");
      b.addEventListener("click", function () { savePref("themeId", t.id); refresh(); });
      row.appendChild(b);
    });
    d.appendChild(row);
    d.appendChild(zh(el("div", "label"), "字級"));
    var frow = el("div", "row");
    [["A－ 縮小", -1], ["A＋ 放大", 1], ["還原", 0]].forEach(function (x) {
      var b = zh(el("button", "btn"), x[0]);
      b.type = "button";
      b.addEventListener("click", function () {
        var n = x[1] === 0 ? DEFAULT_FONT : Math.min(FONT_STEPS.length - 1, Math.max(0, prefs.fontStep + x[1]));
        savePref("fontStep", n); refresh();
      });
      frow.appendChild(b);
    });
    d.appendChild(frow);
    d.appendChild(zh(el("div", "label"), "用字"));
    var srow = el("div", "row");
    [["繁體", "hant"], ["簡體", "hans"]].forEach(function (x) {
      var b = el("button", "btn" + (prefs.script === x[1] ? " on" : ""), x[1] === "hans" && prefs.script === "hans" ? tr("簡體") : x[0]);
      b.type = "button";
      b.setAttribute("aria-pressed", prefs.script === x[1] ? "true" : "false");
      b.addEventListener("click", function () {
        if (x[1] === "hans") {
          b.disabled = true;
          ensureConverter().then(function () { savePref("script", "hans"); refresh(); })
            .catch(function () { b.disabled = false; });
        } else { savePref("script", "hant"); refresh(); }
      });
      srow.appendChild(b);
    });
    d.appendChild(srow);
    d.open = settingsOpen;
    d.addEventListener("toggle", function () { settingsOpen = d.open; });
    return d;
  }
  var settingsOpen = false;
  function refresh() { applyChrome(); rerender(); }

  function getJSON(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    });
  }

  function chapterLabel(c) { return c.title; }

  /* ---------- 名著書目 ---------- */
  function booksPage() {
    var box = document.getElementById("bookList");
    var data = null;
    rerender = function () {
      if (!data) return;
      box.textContent = "";
      var prog = loadProgress();
      data.books.forEach(function (b) {
        var card = el("section", "panel book");
        card.appendChild(el("h2", "", trw(b.title)));
        card.appendChild(el("p", "meta", trw(b.author + "．" + b.edition)));
        card.appendChild(el("p", "meta", tr("共 " + b.chapters + " 回" + (b.extra ? "（" + b.extra + "）" : ""))));
        var last = prog[b.id] && prog[b.id].id;
        if (last && b.titles && b.titles[last]) {
          var cont = el("a", "btn primary wide continue", tr("繼續閱讀：") + trw(b.titles[last].replace(/\u3000+/g, " ")));
          cont.href = b.path + "?c=" + encodeURIComponent(last);
          card.appendChild(cont);
        }
        var toc = zh(el("a", "btn wide"), "目錄");
        toc.href = b.path;
        card.appendChild(toc);
        box.appendChild(card);
      });
      var old = document.getElementById("settings");
      old.textContent = "";
      old.appendChild(settingsBox());
    };
    getJSON("books.json").then(function (d) {
      data = d;
      return Promise.all(d.books.map(function (b) {
        return getJSON(b.path + "toc.json").then(function (t) {
          b.titles = {};
          t.chapters.forEach(function (c) { b.titles[c.id] = c.title; });
        }).catch(function () {});
      }));
    }).then(function () { rerender(); }).catch(function () {
      box.textContent = "";
      box.appendChild(zh(el("p", "panel"), "載入失敗，請檢查網路後重新整理。"));
    });
  }

  /* ---------- 一本書：目錄或某一回 ---------- */
  function bookPage() {
    var book = app.getAttribute("data-book");
    var view = document.getElementById("view");
    var nav = document.getElementById("chapterNav");
    var toc = null;
    var chapter = null;       // 目前這一回的資料
    var chapterError = false;
    var currentId = null;
    var cache = {};

    function findIndex(id) {
      for (var i = 0; i < toc.chapters.length; i++) if (toc.chapters[i].id === id) return i;
      return -1;
    }
    function hrefOf(id) { return "?c=" + encodeURIComponent(id); }

    function renderToc() {
      nav.hidden = true;
      view.textContent = "";
      var back = el("p", "small toplink");
      var a = zh(el("a", "", ""), "‹ 名著");
      a.href = "../";
      back.appendChild(a);
      view.appendChild(back);
      view.appendChild(el("h1", "", trw(toc.title)));
      view.appendChild(el("p", "lead", trw(toc.author + "．" + toc.edition)));
      var last = (loadProgress()[book] || {}).id;
      var li = last ? findIndex(last) : -1;
      if (li >= 0) {
        var cont = el("a", "btn primary wide continue", tr("繼續閱讀：") + trw(toc.chapters[li].title.replace(/\u3000+/g, " ")));
        cont.href = hrefOf(last);
        view.appendChild(cont);
      } else {
        var start = zh(el("a", "btn primary wide continue"), "從頭開始讀");
        start.href = hrefOf(toc.chapters[0].id);
        view.appendChild(start);
      }
      view.appendChild(zh(el("h2", "sect"), "目錄"));
      var ol = el("ol", "toc");
      toc.chapters.forEach(function (c) {
        var item = el("li");
        var link = el("a", c.id === last ? "current" : "");
        var parts = c.title.split(/　+/);
        if (parts.length > 1 && /^第.+回$/.test(parts[0])) {
          link.appendChild(el("span", "n", trw(parts[0])));
          link.appendChild(el("span", "tt", trw(parts.slice(1).join("　"))));
        } else {
          link.textContent = trw(c.title);
        }
        link.href = hrefOf(c.id);
        item.appendChild(link);
        ol.appendChild(item);
      });
      view.appendChild(ol);
      var src = el("p", "small srcnote");
      src.appendChild(zh(el("span"), "來源："));
      var sa = el("a", "", tr(toc.sourceName) + tr("《") + trw(toc.title) + tr("（120回本）"));
      sa.href = toc.source; sa.target = "_blank"; sa.rel = "noopener noreferrer";
      src.appendChild(sa);
      src.appendChild(zh(el("span"), "。原文為公有領域，本站只去除維基標記，未加註解。"));
      view.appendChild(src);
      var st = el("div"); st.id = "settings"; st.appendChild(settingsBox());
      view.appendChild(st);
      document.documentElement.setAttribute("data-title-src", toc.title + "｜名著｜The Bradbury Challenge");
    }

    function navButtons(i) {
      var prev = document.getElementById("prevCh"), next = document.getElementById("nextCh");
      if (i > 0) { prev.href = hrefOf(toc.chapters[i - 1].id); prev.removeAttribute("aria-disabled"); prev.hidden = false; }
      else { prev.hidden = true; }
      if (i < toc.chapters.length - 1) { next.href = hrefOf(toc.chapters[i + 1].id); next.hidden = false; }
      else { next.hidden = true; }
      document.getElementById("tocCh").href = "./";
    }

    function renderChapter() {
      var i = findIndex(currentId);
      nav.hidden = false;
      navButtons(i);
      view.textContent = "";
      var back = el("p", "small toplink");
      var a1 = zh(el("a"), "‹ 名著"); a1.href = "../";
      var a2 = zh(el("a"), "目錄"); a2.href = "./";
      back.appendChild(a1); back.appendChild(document.createTextNode("　")); back.appendChild(a2);
      view.appendChild(back);
      view.appendChild(el("p", "eyebrow", trw(toc.title)));
      var info = toc.chapters[i];
      view.appendChild(el("h1", "chapter-title", trw(info.title.replace(/\u3000+/g, " "))));
      document.documentElement.setAttribute("data-title-src", info.title + "｜" + toc.title);
      if (chapterError) {
        view.appendChild(zh(el("p", "panel"), "這一回載入失敗，請檢查網路後重新整理。"));
      } else if (!chapter) {
        view.appendChild(zh(el("p", "panel"), "載入中……"));
      } else {
        var text = el("div", "text");
        chapter.blocks.forEach(function (b) {
          if (b.t === "v") {
            var v = el("div", "verse");
            b.lines.forEach(function (ln) { v.appendChild(el("div", "", trw(ln))); });
            text.appendChild(v);
          } else if (b.t === "h") {
            text.appendChild(el("h3", "", trw(b.s)));
          } else {
            text.appendChild(el("p", "", trw(b.s)));
          }
        });
        view.appendChild(text);
      }
      var end = el("div", "chapter-end");
      var row = el("div", "row");
      if (i > 0) { var p = zh(el("a", "btn"), "‹ 上一回"); p.href = hrefOf(toc.chapters[i - 1].id); row.appendChild(p); }
      var t = zh(el("a", "btn"), "目錄"); t.href = "./"; row.appendChild(t);
      if (i < toc.chapters.length - 1) { var n = zh(el("a", "btn primary"), "下一回 ›"); n.href = hrefOf(toc.chapters[i + 1].id); row.appendChild(n); }
      end.appendChild(row);
      view.appendChild(end);
      if (chapter) {
        var src = el("p", "small srcnote");
        src.appendChild(zh(el("span"), "來源："));
        var sa = el("a", "", tr(toc.sourceName) + "．" + trw(toc.edition));
        sa.href = chapter.source || toc.source; sa.target = "_blank"; sa.rel = "noopener noreferrer";
        src.appendChild(sa);
        view.appendChild(src);
      }
      var st = el("div"); st.id = "settings"; st.appendChild(settingsBox());
      view.appendChild(st);
    }

    function route(scroll) {
      var id = new URLSearchParams(location.search).get("c");
      chapter = null; chapterError = false;
      if (!id || findIndex(id) < 0) {
        currentId = null;
        rerender = renderToc;
        renderToc();
        if (scroll) window.scrollTo(0, 0);
        return;
      }
      currentId = id;
      saveProgress(book, id);
      rerender = renderChapter;
      renderChapter();
      if (scroll) window.scrollTo(0, 0);
      var load = cache[id] ? Promise.resolve(cache[id]) : getJSON("ch/" + encodeURIComponent(id) + ".json");
      load.then(function (d) {
        cache[id] = d;
        if (currentId !== id) return;
        chapter = d;
        renderChapter();
        // 預先載入下一回，翻頁更快
        var i = findIndex(id);
        if (i < toc.chapters.length - 1) {
          var nid = toc.chapters[i + 1].id;
          if (!cache[nid]) getJSON("ch/" + nid + ".json").then(function (n) { cache[nid] = n; }).catch(function () {});
        }
      }).catch(function () {
        if (currentId !== id) return;
        chapterError = true;
        renderChapter();
      });
    }

    document.addEventListener("click", function (e) {
      var a = e.target.closest && e.target.closest("a[href^='?c='], a[href='./']");
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey || a.target === "_blank") return;
      e.preventDefault();
      history.pushState(null, "", a.getAttribute("href"));
      route(true);
    });
    window.addEventListener("popstate", function () { route(true); });

    getJSON("toc.json").then(function (t) {
      toc = t;
      route(false);
    }).catch(function () {
      view.textContent = "";
      view.appendChild(zh(el("p", "panel"), "載入失敗，請檢查網路後重新整理。"));
    });
  }

  loadPrefs();
  document.documentElement.setAttribute("data-title-src", document.title);
  var start = prefs.script === "hans" ? ensureConverter().catch(function () {}) : Promise.resolve();
  start.then(function () {
    applyChrome();
    if (page === "books") booksPage(); else bookPage();
  });
})();
