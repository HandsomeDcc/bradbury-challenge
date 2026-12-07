/* 帳號與跨裝置同步（只在需要時才載入）。
   依賴 app.js 提供的 window.BC；Supabase 客戶端是自帶的 js/vendor/supabase-js-*.js。 */
(function () {
  "use strict";
  var BC = window.BC;
  var h = BC.h, tr = BC.tr, $ = BC.$;
  var POLL_MS = 60000, PULL_OVERLAP_MS = 10000, PUSH_BATCH = 100;

  var sb = null, user = null;
  var ui = { mode: "login", open: false, email: "", pass: "", show: false, busy: false, flash: "", flashKind: "", expired: false, loggingOut: false, builtHans: null };
  var sync = { state: "idle", at: null, running: false, again: false, timer: null, poll: null, skipped: 0 };
  var panel = $("account");
  var btn = $("accountBtn");
  var statusEl = $("syncStatus");

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      if (window.BC_ASSET_V && src.indexOf("v=") < 0) {
        src = src + (src.indexOf("?") >= 0 ? "&" : "?") + "v=" + encodeURIComponent(window.BC_ASSET_V);
      }
      s.src = src; s.async = true;
      s.onload = resolve; s.onerror = function () { reject(new Error("load " + src)); };
      document.head.appendChild(s);
    });
  }

  /* ---------- 文字：錯誤訊息一律翻成中文（再經繁／簡轉換） ---------- */
  function errMsg(e) {
    var code = (e && (e.code || e.error_code)) || "";
    var status = e && e.status;
    var msg = String((e && e.message) || "");
    if (/fetch|network|load failed|NetworkError/i.test(msg) || e && e.name === "AuthRetryableFetchError" || status === 0) return "無法連線，請檢查網路後再試。";
    switch (code) {
      case "invalid_credentials": return "電子郵件或密碼不正確。";
      case "user_already_exists": case "email_exists": return "這個電子郵件已經註冊過了，請改用「登入」。";
      case "weak_password": return "密碼太弱：至少 8 個字元，且不要用太常見的密碼。";
      case "validation_failed": case "email_address_invalid": return "電子郵件格式不正確。";
      case "same_password": return "新密碼不能和舊密碼相同。";
      case "email_not_confirmed": return "這個電子郵件還沒完成驗證。";
      case "signup_disabled": return "目前暫停註冊。";
      case "over_request_rate_limit": case "over_email_send_rate_limit": case "over_sms_send_rate_limit":
        return "操作太頻繁，請稍後再試。（重設密碼信每小時有寄送上限）";
      case "otp_expired": return "連結已失效或過期，請重新寄送。";
      case "session_not_found": case "refresh_token_not_found": return "登入已過期，請重新登入。";
    }
    if (status === 429) return "操作太頻繁，請稍後再試。";
    if (/password/i.test(msg) && /characters|least/i.test(msg)) return "密碼至少需要 8 個字元。";
    return "發生錯誤，請稍後再試。（" + (code || status || "unknown") + "）";
  }

  /* ---------- 同步狀態列 ---------- */
  function taipeiTime(d) {
    return new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  }
  function statusText() {
    if (!user) return ui.expired ? "登入已過期，請重新登入（這個瀏覽器上的資料仍保留）" : "未登入．資料只存在這個瀏覽器";
    var n = BC.dirtyIds().length;
    var s;
    switch (sync.state) {
      case "syncing": s = "同步中…"; break;
      case "ok": s = "已同步（" + taipeiTime(sync.at) + "）"; break;
      case "offline": s = "離線中" + (n ? "，" + n + " 項變更會在恢復連線後自動同步" : ""); break;
      case "expired": s = "登入已過期，請重新登入"; break;
      case "error": s = "同步失敗，稍後會自動重試" + (n ? "（" + n + " 項待同步）" : ""); break;
      default: s = n ? n + " 項待同步" : "準備同步…";
    }
    if (sync.skipped) s += "；有 " + sync.skipped + " 項太大，無法同步";
    return "已登入：" + user.email + "．" + s;
  }
  function renderStatus() {
    statusEl.textContent = tr(statusText());
    btn.textContent = tr(user ? "帳號" : "登入／註冊");
    btn.setAttribute("aria-expanded", ui.open ? "true" : "false");
  }
  function setSync(state, extra) { sync.state = state; if (state === "ok") sync.at = new Date(); renderStatus(); }

  /* ---------- 同步核心：每個項目各自「最後修改者勝」 ---------- */
  function canon(v) {
    if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
    if (v && typeof v === "object") return "{" + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(v[k]); }).join(",") + "}";
    return JSON.stringify(v);
  }
  function toRow(it) {
    return { user_id: user.id, kind: it.kind, key: it.key, value: it.value, deleted: !!it.deleted, updated_at: new Date(it.ts).toISOString() };
  }
  function fromRow(r) { return { kind: r.kind, key: r.key, value: r.value, deleted: !!r.deleted, ts: Date.parse(r.updated_at) || 0 }; }
  function isNetErr(e) { return !!e && (/fetch|network|load failed|NetworkError/i.test(String(e.message || "")) || e.status === 0); }
  function isAuthErr(e) { return !!e && (e.status === 401 || e.code === "PGRST301" || e.code === "PGRST303" || /jwt/i.test(String(e.message || ""))); }

  async function upsertRows(items) {
    var r = await sb.from("sync_items").upsert(items.map(toRow), { onConflict: "user_id,kind,key" });
    return r.error;
  }
  async function pushItems(items) {
    for (var i = 0; i < items.length; i += PUSH_BATCH) {
      var batch = items.slice(i, i + PUSH_BATCH);
      var err = await upsertRows(batch);
      if (!err) { batch.forEach(BC.clean); continue; }
      if (isNetErr(err) || isAuthErr(err)) throw err;
      // 其中有項目被資料庫拒絕（例如太大）：逐筆處理，壞掉的跳過，不要卡住其他項目
      for (var j = 0; j < batch.length; j++) {
        var e2 = await upsertRows([batch[j]]);
        if (!e2) BC.clean(batch[j]);
        else if (isNetErr(e2) || isAuthErr(e2)) throw e2;
        else { BC.dropDirty(batch[j]); sync.skipped++; }
      }
    }
  }
  async function pullRows(since) {
    var rows = [], from = 0, size = 1000;
    for (;;) {
      var q = sb.from("sync_items").select("kind,key,value,deleted,updated_at,synced_at")
        .order("synced_at", { ascending: true }).order("kind").order("key").range(from, from + size - 1);
      if (since) q = q.gt("synced_at", since);
      var r = await q;
      if (r.error) throw r.error;
      rows = rows.concat(r.data);
      if (r.data.length < size) break;
      from += size;
    }
    return rows;
  }
  function merge(rows, full) {
    var local = {};
    BC.items().forEach(function (it) { local[BC.itemId(it)] = it; });
    var seen = {}, apply = [], push = [];
    rows.forEach(function (r) {
      var it = fromRow(r), id = BC.itemId(it), l = local[id];
      seen[id] = true;
      if (!l) { apply.push(it); return; }
      if (it.ts > l.ts) apply.push(it);
      else if (it.ts < l.ts) push.push(l);
      else if (it.deleted !== l.deleted || canon(it.value) !== canon(l.value)) apply.push(it);   // 同時間：以雲端為準
    });
    if (full) Object.keys(local).forEach(function (id) { if (!seen[id] && !local[id].deleted) push.push(local[id]); });
    return { apply: apply, push: push };
  }

  async function runSync(full) {
    if (!user || !sb) return;
    if (sync.running) { sync.again = true; sync.againFull = sync.againFull || !!full; return; }
    if (navigator.onLine === false) { setSync("offline"); return; }
    sync.running = true;
    setSync("syncing");
    try {
      if (!full) { var d = BC.dirtyItems(); if (d.length) await pushItems(d); }
      var meta = BC.meta();
      var since = (!full && meta.lastPull) ? new Date(Date.parse(meta.lastPull) - PULL_OVERLAP_MS).toISOString() : null;
      var rows = await pullRows(since);
      var m = merge(rows, !since);
      if (m.apply.length) await BC.apply(m.apply);
      // 抽選種子：雲端已有就採用雲端的；沒有就上傳本機的（舊帳號有舊資料時，到今天為止維持舊順序）
      var seedNew = !since && !rows.some(function (r) { return r.kind === "pref" && r.key === "pick"; });
      if (seedNew) {
        BC.adoptLegacy(rows);
        m.push = m.push.filter(function (it) { return !(it.kind === "pref" && it.key === "pick"); });
        BC.items().forEach(function (it) { if (it.kind === "pref" && it.key === "pick") m.push.push(it); });
      }
      if (m.push.length) await pushItems(m.push);
      if (seedNew) {   // 兩台裝置同時第一次登入時，先寫入雲端的那個種子為準
        var chk = await sb.from("sync_items").select("kind,key,value,deleted,updated_at,synced_at").eq("kind", "pref").eq("key", "pick").maybeSingle();
        if (chk.data) {
          var cloudIt = fromRow(chk.data);
          var mine = BC.items().filter(function (it) { return it.kind === "pref" && it.key === "pick"; })[0];
          if (!mine || canon(mine.value) !== canon(cloudIt.value)) await BC.apply([cloudIt]);
        }
      }
      var newest = rows.reduce(function (a, r) { return !a || r.synced_at > a ? r.synced_at : a; }, "");
      if (newest && (!meta.lastPull || newest > meta.lastPull)) BC.meta().lastPull = newest;
      BC.saveMeta();
      setSync("ok");
    } catch (e) {
      if (isNetErr(e) || navigator.onLine === false) setSync("offline");
      else if (isAuthErr(e)) {
        var rr = await sb.auth.refreshSession().catch(function () { return { error: true }; });
        if (rr && rr.error) setSync("expired"); else setSync("error");
      } else { setSync("error"); if (window.console) console.warn("sync", e); }
    } finally {
      sync.running = false;
      if (sync.again) { var f = sync.againFull; sync.again = false; sync.againFull = false; request(500, f); }
    }
  }
  function request(delay, full) {
    if (!user) return;
    window.clearTimeout(sync.timer);
    sync.timer = window.setTimeout(function () { runSync(!!full); }, delay);
  }
  function startTimers() {
    if (sync.poll) return;
    sync.poll = window.setInterval(function () { if (!document.hidden && user) request(0); }, POLL_MS);
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden && user) request(200); });
  window.addEventListener("online", function () { if (user) request(500); });
  window.addEventListener("offline", function () { if (user) setSync("offline"); });

  /* ---------- 登入狀態 ---------- */
  function signedIn(u) {
    var first = !user || user.id !== u.id;
    user = u;
    ui.expired = false;
    if (first) {
      if (BC.meta().owner && BC.meta().owner !== u.id) BC.wipe();   // 同一個瀏覽器換了別的帳號：不要把前一個人的資料混進來
      BC.meta().owner = u.id; BC.saveMeta();
      BC.onChange(function () { request(1500); });
      startTimers();
      ui.mode = "login"; ui.pass = ""; ui.noRead = true;
      buildPanel(); renderStatus();
      runSync(true);
    } else { renderStatus(); request(300); }
  }
  function signedOutState(expired) {
    user = null; ui.expired = !!expired;
    BC.onChange(null);
    window.clearTimeout(sync.timer);
    if (sync.poll) { window.clearInterval(sync.poll); sync.poll = null; }
    sync.state = "idle"; sync.skipped = 0;
    buildPanel(); renderStatus();
  }
  function onAuth(event, session) {
    if (event === "PASSWORD_RECOVERY") {
      if (session && session.user) { user = null; signedIn(session.user); }
      ui.mode = "recovery"; ui.open = true; buildPanel(); showPanel(true);
      return;
    }
    if (event === "SIGNED_OUT") { if (!ui.loggingOut && user) signedOutState(true); return; }
    if (session && session.user && (event === "INITIAL_SESSION" || event === "SIGNED_IN")) {
      if (ui.mode === "recovery" && user && user.id === session.user.id) return;
      signedIn(session.user);
    }
  }

  /* ---------- 介面 ---------- */
  function setMsg(text, kind) {
    var el = $("authMsg");
    if (!el) { ui.flash = text; ui.flashKind = kind || ""; return; }
    el.textContent = text ? tr(text) : "";
    el.className = "msg" + (kind ? " " + kind : "");
    el.setAttribute("data-src", text || "");
  }
  function readInputs() {
    var e = $("authEmail"), p = $("authPass");
    if (e) ui.email = e.value.trim();
    if (p) ui.pass = p.value;
  }
  function busy(on, label) {
    ui.busy = on;
    var b = $("authSubmit");
    if (b) { b.disabled = on; b.textContent = tr(on ? "處理中…" : label); }
  }
  function field(id, label, type, extra) {
    var attrs = { id: id, type: type, class: "field", autocomplete: extra.autocomplete, value: extra.value || "" };
    if (type === "email") { attrs.inputmode = "email"; attrs.autocapitalize = "none"; attrs.autocorrect = "off"; attrs.spellcheck = "false"; }
    return [h("label", { class: "label", for: id, text: tr(label) }), h("input", attrs)];
  }
  function showToggle() {
    return h("label", { class: "checkrow" }, [
      h("input", { type: "checkbox", id: "authShow", onchange: function (e) {
        ui.show = e.target.checked; var p = $("authPass"); if (p) p.type = ui.show ? "text" : "password";
      } }),
      h("span", { text: tr("顯示密碼") })
    ]);
  }
  function tabs() {
    return h("div", { class: "row tabs", role: "group", "aria-label": tr("登入或註冊") }, [
      h("button", { type: "button", class: "btn" + (ui.mode === "login" ? " on" : ""), "aria-pressed": ui.mode === "login" ? "true" : "false", text: tr("登入"),
        onclick: function () { readInputs(); ui.mode = "login"; ui.flash = ""; buildPanel(); } }),
      h("button", { type: "button", class: "btn" + (ui.mode === "signup" ? " on" : ""), "aria-pressed": ui.mode === "signup" ? "true" : "false", text: tr("註冊"),
        onclick: function () { readInputs(); ui.mode = "signup"; ui.flash = ""; buildPanel(); } })
    ]);
  }

  function buildPanel() {
    ui.builtHans = BC.isHans();
    if (!ui.noRead && ($("authEmail") || $("authPass"))) readInputs();
    ui.noRead = false;
    panel.textContent = "";
    var kids = [];
    if (user && ui.mode !== "recovery") {
      kids.push(h("p", { class: "who", text: user.email }));
      kids.push(h("p", { class: "small", text: tr("心得、已讀進度、開始日期與閱讀設定（配色、字級、用字、順序）會自動同步到你登入的所有裝置。") }));
      kids.push(h("div", { class: "row" }, [
        h("button", { type: "button", class: "btn", id: "syncNow", text: tr("立即同步"), onclick: function () { request(0, true); } }),
        h("button", { type: "button", class: "btn", id: "pwChange", text: tr("更改密碼"), onclick: function () { ui.mode = "change"; ui.flash = ""; buildPanel(); } }),
        h("button", { type: "button", class: "btn", id: "logoutBtn", text: tr("登出"), onclick: logout })
      ]));
      kids.push(h("p", { class: "msg", id: "authMsg", role: "status", "aria-live": "polite" }));
    } else if (ui.mode === "recovery" || ui.mode === "change") {
      kids.push(h("h2", { text: tr(ui.mode === "recovery" ? "設定新密碼" : "更改密碼") }));
      var f = h("form", { id: "authForm", novalidate: "novalidate", onsubmit: submitPassword });
      field("authPass", "新密碼（至少 8 個字元）", "password", { autocomplete: "new-password" }).forEach(function (n) { f.appendChild(n); });
      f.appendChild(showToggle());
      f.appendChild(h("button", { type: "submit", class: "btn primary wide", id: "authSubmit", text: tr("更新密碼") }));
      if (ui.mode === "change") f.appendChild(h("button", { type: "button", class: "linkbtn", text: tr("取消"), onclick: function () { ui.mode = "login"; ui.flash = ""; buildPanel(); } }));
      f.appendChild(h("p", { class: "msg", id: "authMsg", role: "status", "aria-live": "polite" }));
      kids.push(f);
    } else if (ui.mode === "forgot") {
      kids.push(h("h2", { text: tr("忘記密碼") }));
      kids.push(h("p", { class: "small", text: tr("輸入註冊用的電子郵件，我們會寄一封重設密碼的連結給你。") }));
      var ff = h("form", { id: "authForm", novalidate: "novalidate", onsubmit: submitForgot });
      field("authEmail", "電子郵件", "email", { autocomplete: "email", value: ui.email }).forEach(function (n) { ff.appendChild(n); });
      ff.appendChild(h("button", { type: "submit", class: "btn primary wide", id: "authSubmit", text: tr("寄出重設連結") }));
      ff.appendChild(h("button", { type: "button", class: "linkbtn", text: tr("返回登入"), onclick: function () { readInputs(); ui.mode = "login"; ui.flash = ""; buildPanel(); } }));
      ff.appendChild(h("p", { class: "msg", id: "authMsg", role: "status", "aria-live": "polite" }));
      kids.push(ff);
    } else {
      var signup = ui.mode === "signup";
      kids.push(h("h2", { text: tr("登入或註冊") }));
      kids.push(h("p", { class: "small", text: tr("註冊後，心得、已讀進度與閱讀設定會同步到你所有的裝置（電腦、手機都能接著讀）。不登入也能照常使用。") }));
      kids.push(tabs());
      var form = h("form", { id: "authForm", novalidate: "novalidate", onsubmit: submitAuth });
      field("authEmail", "電子郵件", "email", { autocomplete: "email", value: ui.email }).forEach(function (n) { form.appendChild(n); });
      field("authPass", signup ? "密碼（至少 8 個字元）" : "密碼", "password", { autocomplete: signup ? "new-password" : "current-password", value: ui.pass }).forEach(function (n) { form.appendChild(n); });
      form.appendChild(showToggle());
      form.appendChild(h("button", { type: "submit", class: "btn primary wide", id: "authSubmit", text: tr(signup ? "註冊並登入" : "登入") }));
      if (!signup) form.appendChild(h("button", { type: "button", class: "linkbtn", id: "forgotBtn", text: tr("忘記密碼？"),
        onclick: function () { readInputs(); ui.mode = "forgot"; ui.flash = ""; buildPanel(); } }));
      form.appendChild(h("p", { class: "msg", id: "authMsg", role: "status", "aria-live": "polite" }));
      kids.push(form);
    }
    kids.forEach(function (k) { panel.appendChild(k); });
    var shown = $("authShow"); if (shown && ui.show) { shown.checked = true; var pp = $("authPass"); if (pp) pp.type = "text"; }
    if (ui.flash) { setMsg(ui.flash, ui.flashKind); ui.flash = ""; }
  }
  function showPanel(focus) {
    panel.hidden = !ui.open;
    renderStatus();
    if (ui.open && focus) {
      var f = $("authEmail") || $("authPass") || $("syncNow");
      if (f) { try { f.focus({ preventScroll: false }); } catch (e) { f.focus(); } }
    }
  }
  function validEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s); }

  async function submitAuth(ev) {
    ev.preventDefault();
    if (ui.busy) return;
    readInputs();
    var signup = ui.mode === "signup";
    if (!validEmail(ui.email)) { setMsg("請輸入正確的電子郵件。", "err"); $("authEmail").focus(); return; }
    if (!ui.pass) { setMsg("請輸入密碼。", "err"); $("authPass").focus(); return; }
    if (signup && ui.pass.length < 8) { setMsg("密碼至少需要 8 個字元。", "err"); $("authPass").focus(); return; }
    var label = signup ? "註冊並登入" : "登入";
    busy(true, label); setMsg("", "");
    try {
      var r = signup ? await sb.auth.signUp({ email: ui.email, password: ui.pass }) : await sb.auth.signInWithPassword({ email: ui.email, password: ui.pass });
      if (r.error) { busy(false, label); setMsg(errMsg(r.error), "err"); return; }
      if (signup && r.data && r.data.user && (!r.data.user.identities || !r.data.user.identities.length)) {
        busy(false, label); setMsg("這個電子郵件已經註冊過了，請改用「登入」。", "err"); return;
      }
      if (!r.data.session) { busy(false, label); setMsg("已寄出驗證信，請到信箱點連結完成註冊後再登入。", "ok"); return; }
      ui.pass = "";
      ui.flash = signup ? "註冊成功，已登入。" : "登入成功。"; ui.flashKind = "ok";
      ui.busy = false;
      // onAuthStateChange 會接手（signedIn → 重建面板 → 同步）
    } catch (e) { busy(false, label); setMsg(errMsg(e), "err"); }
  }
  async function submitForgot(ev) {
    ev.preventDefault();
    if (ui.busy) return;
    readInputs();
    if (!validEmail(ui.email)) { setMsg("請輸入正確的電子郵件。", "err"); $("authEmail").focus(); return; }
    busy(true, "寄出重設連結"); setMsg("", "");
    try {
      var r = await sb.auth.resetPasswordForEmail(ui.email, { redirectTo: location.origin + location.pathname });
      busy(false, "寄出重設連結");
      if (r.error) setMsg(errMsg(r.error), "err");
      else setMsg("如果這個電子郵件已註冊，重設連結已寄出。信可能要幾分鐘才會到，也請看看垃圾信件匣。（寄信量有限，請不要連續重複寄送。）", "ok");
    } catch (e) { busy(false, "寄出重設連結"); setMsg(errMsg(e), "err"); }
  }
  async function submitPassword(ev) {
    ev.preventDefault();
    if (ui.busy) return;
    readInputs();
    if (ui.pass.length < 8) { setMsg("密碼至少需要 8 個字元。", "err"); $("authPass").focus(); return; }
    busy(true, "更新密碼"); setMsg("", "");
    try {
      var r = await sb.auth.updateUser({ password: ui.pass });
      if (r.error) { busy(false, "更新密碼"); setMsg(errMsg(r.error), "err"); return; }
      ui.pass = ""; ui.mode = "login"; ui.flash = "密碼已更新。"; ui.flashKind = "ok"; ui.busy = false;
      ui.noRead = true;
      if (!user && r.data && r.data.user) signedIn(r.data.user); else { buildPanel(); renderStatus(); }
    } catch (e) { busy(false, "更新密碼"); setMsg(errMsg(e), "err"); }
  }

  async function logout() {
    if (ui.busy) return;
    ui.busy = true;
    try {
      if (BC.dirtyIds().length) { await runSyncAndWait(); }
      var n = BC.dirtyIds().length;
      var warn = n ? "還有 " + n + " 項變更尚未同步到雲端，登出後會遺失。\n\n" : "";
      if (!window.confirm(tr(warn + "登出會清除這個瀏覽器上的心得與閱讀進度（雲端資料會保留，下次登入就會回來）。要登出嗎？"))) { ui.busy = false; return; }
      ui.loggingOut = true;
      await sb.auth.signOut({ scope: "local" });
      signedOutStateAfterLogout();
    } catch (e) { setMsg(errMsg(e), "err"); }
    ui.busy = false; ui.loggingOut = false;
  }
  function signedOutStateAfterLogout() {
    signedOutState(false);
    BC.wipe();
    ui.mode = "login"; ui.pass = ""; ui.noRead = true; ui.flash = "已登出。"; ui.flashKind = "ok";
    buildPanel();
  }
  function runSyncAndWait() {
    return new Promise(function (resolve) {
      var tries = 0;
      (function go() {
        if (sync.running && tries++ < 40) return window.setTimeout(go, 250);
        runSync(false).then(function () { resolve(); }, function () { resolve(); });
      })();
    });
  }

  /* ---------- 啟動 ---------- */
  var hashErr = (function () {
    var m = /error_code=([a-z_]+)/.exec(location.hash || "");
    return m ? m[1] : "";
  })();

  var initP;
  window.BCAccount = {
    toggle: function () {
      return initP.then(function () {
        ui.open = !ui.open;
        showPanel(true);
      });
    }
  };

  document.addEventListener("bc:render", function () {
    renderStatus();
    if (ui.builtHans !== BC.isHans() && !ui.busy) buildPanel();
  });

  initP = loadScript("js/config.js")
    .then(function () { return loadScript("js/vendor/supabase-js-2.120.0.js"); })
    .then(function () {
      var cfg = window.BC_CONFIG;
      sb = window.supabase.createClient(cfg.url, cfg.key, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit" }
      });
      BC.setActive(true);
      buildPanel(); renderStatus();
      if (hashErr) { ui.open = true; ui.mode = "forgot"; buildPanel(); showPanel(false); setMsg(hashErr === "otp_expired" ? "重設連結已失效或過期，請重新寄送。" : "連結無法使用，請重新操作。", "err"); }
      sb.auth.onAuthStateChange(function (event, session) { window.setTimeout(function () { onAuth(event, session); }, 0); });
    })
    .catch(function (e) { statusEl.textContent = tr("無法載入帳號功能，請檢查網路後再試。"); if (window.console) console.warn(e); throw e; });
  initP.catch(function () {});
})();
