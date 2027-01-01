/* =========================================================
   الإشعارات داخل المنصة
   ---------------------------------------------------------
   الشريط العلوي فيه جرس بعدّاد، والضغط عليه بيفتح قايمة الإشعارات.

   الإشعارات نفسها بتتولّد في قاعدة البيانات (مشغّلات + دالة
   الاشتراك اللي قرب يخلص)، والملف ده بيعرضها بس. الصلاحيات في
   RLS: كل واحد بيشوف إشعاراته هو.

   EDU_NOTIFY.bellHtml()   ← زر الجرس (بيتحط في الشريط العلوي)
   EDU_NOTIFY.bind(opts)   ← بيربط الزر ويبدأ المتابعة
   EDU_NOTIFY.openPanel()  ← فتح القايمة برمجيًا
   ========================================================= */
(function () {
  "use strict";
  var E = window.EDU, API = E.API, esc = E.esc, icon = E.icon, toast = E.toast;

  var POLL_MS = 45000;
  var KINDS = {
    lesson:   { ic: "book",  cls: "k-lesson" },
    material: { ic: "book",  cls: "k-lesson" },
    quiz:     { ic: "quiz",  cls: "k-quiz" },
    chat:     { ic: "chat",  cls: "k-chat" },
    room:     { ic: "chat",  cls: "k-chat" },
    expiry:   { ic: "clock", cls: "k-expiry" },
    question: { ic: "cap",   cls: "k-question" },
    request:  { ic: "inbox", cls: "k-request" }
  };

  var S = {
    rows: [],
    unread: 0,
    open: false,
    started: false,
    asTeacher: false,
    loading: false,
    error: "",
    timer: null,
    subscribed: false,
    pushBusy: false,
    lastPoll: 0,
    meKey: null
  };

  /* ---------------- أدوات ---------------- */
  function relTime(iso) {
    if (!iso) return "";
    var t = new Date(iso).getTime();
    if (!isFinite(t)) return "";
    var d = Math.max(0, (Date.now() - t) / 1000);
    if (d < 90) return "الآن";
    if (d < 3600) return "من " + Math.round(d / 60) + " دقيقة";
    if (d < 86400) return "من " + Math.round(d / 3600) + " ساعة";
    if (d < 172800) return "امبارح";
    if (d < 604800) return "من " + Math.round(d / 86400) + " يوم";
    try {
      return new Date(iso).toLocaleDateString("ar-EG", { day: "numeric", month: "long" });
    } catch (e) { return String(iso).slice(0, 10); }
  }
  function kindOf(k) { return KINDS[k] || { ic: "bell", cls: "k-other" }; }
  function isUnread(n) { return !n.read_at; }

  /* ---------------- الجرس ---------------- */
  function bellHtml() {
    return '<button class="icon-btn bell-btn" id="notifBell" type="button" ' +
      'aria-label="الإشعارات" title="الإشعارات">' + icon("bell", 19) +
      '<span class="notif-dot" id="notifBadge" hidden></span></button>';
  }

  function paintBadge() {
    var b = document.getElementById("notifBadge");
    var bell = document.getElementById("notifBell");
    var n = Number(S.unread) || 0;
    if (b) {
      b.textContent = n > 99 ? "99+" : String(n);
      b.hidden = n <= 0;
    }
    if (bell) {
      bell.classList.toggle("has-new", n > 0);
      bell.setAttribute("aria-label", n > 0 ? "الإشعارات — " + n + " غير مقروء" : "الإشعارات");
    }
  }

  function setUnread(n) {
    S.unread = Number(n) || 0;
    paintBadge();
    paintSub();
  }

  /* ---------------- القايمة ---------------- */
  function panelHtml() {
    return '<div class="notif-back" id="notifBack" hidden>' +
      '<div class="notif-sheet" role="dialog" aria-modal="true" aria-label="الإشعارات">' +
        '<div class="notif-head">' +
          '<div class="nh-t"><b>الإشعارات</b><span id="notifSub"></span></div>' +
          '<button class="notif-all" id="notifAll" type="button">تعليم الكل كمقروء</button>' +
          '<button class="icon-btn plain notif-x" id="notifClose" type="button" aria-label="إغلاق">' +
            icon("close", 18) + "</button>" +
        "</div>" +
        '<div class="notif-list" id="notifList"></div>' +
        '<div class="notif-push" id="notifPush"></div>' +
      "</div></div>";
  }

  function ensurePanel() {
    if (document.getElementById("notifBack")) return;
    var d = document.createElement("div");
    d.innerHTML = panelHtml();
    var back = d.firstChild;
    document.body.appendChild(back);
    back.addEventListener("click", function (e) { if (e.target === back) closePanel(); });
    document.getElementById("notifClose").onclick = closePanel;
    document.getElementById("notifAll").onclick = markAll;
  }

  function paintSub() {
    var s = document.getElementById("notifSub");
    if (!s) return;
    s.textContent = S.unread > 0 ? S.unread + " غير مقروء" : "كله مقروء";
  }

  function rowHtml(n) {
    var k = kindOf(n.kind);
    return '<div class="notif-row' + (isUnread(n) ? " unread" : "") + '" data-nid="' + esc(n.id) + '"' +
      (n.link ? ' data-link="' + esc(n.link) + '"' : "") + ' role="button" tabindex="0">' +
      '<span class="nr-ico ' + k.cls + '">' + icon(k.ic, 17) + "</span>" +
      '<div class="nr-b"><b>' + esc(n.title) + "</b>" +
        (n.body ? "<span>" + esc(n.body) + "</span>" : "") +
        "<em>" + esc(relTime(n.created_at)) + "</em></div>" +
      (isUnread(n) ? '<span class="nr-dot"></span>' : "") +
      "</div>";
  }

  function paintList() {
    var box = document.getElementById("notifList");
    if (!box) return;
    if (S.error) {
      box.innerHTML = '<div class="notif-empty bad">' + esc(S.error) + "</div>";
      return;
    }
    if (S.loading && !S.rows.length) {
      box.innerHTML = '<div class="notif-empty"><div class="spinner"></div>جاري التحميل…</div>';
      return;
    }
    if (!S.rows.length) {
      box.innerHTML = '<div class="notif-empty">' + icon("bell", 26) +
        "<b>مفيش إشعارات لسه</b><span>أول ما يحصل جديد هتلاقيه هنا.</span></div>";
      return;
    }
    box.innerHTML = S.rows.map(rowHtml).join("");
    paintSub();
  }

  function loadList() {
    S.loading = true;
    paintList();
    return API.notifList(40, S.asTeacher).then(function (rows) {
      S.rows = rows || [];
      S.error = "";
      S.loading = false;
      paintList();
    }).catch(function (e) {
      S.loading = false;
      var m = String((e && e.message) || "");
      S.error = /relation|does not exist|42P01|function|PGRST202|404/i.test(m)
        ? "الإشعارات لسه مش مفعّلة على السيرفر — شغّل ملف upgrade-notifications.sql في Supabase ثم حدّث الصفحة."
        : "مش قادر أحمّل الإشعارات: " + (m || "جرّب تحديث الصفحة");
      paintList();
    });
  }

  /* ---------------- إشعارات الموبايل (Web Push) ---------------- */
  function pushSupported() {
    return ("serviceWorker" in navigator) && ("PushManager" in window) && ("Notification" in window);
  }
  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }
  function isStandalone() {
    try {
      return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
        navigator.standalone === true;
    } catch (e) { return false; }
  }
  function b64ToU8(base64) {
    var pad = "====".slice(0, (4 - (base64.length % 4)) % 4);
    var s = (base64 + pad).replace(/-/g, "+").replace(/_/g, "/");
    var raw = atob(s);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function renderPush() {
    var box = document.getElementById("notifPush");
    if (!box) return;
    if (!E.LIVE) {
      box.innerHTML = '<span>' + icon("bell", 14) + " إشعارات الموبايل بتشتغل بعد ربط Supabase.</span>";
      return;
    }
    if (isIOS() && !isStandalone()) {
      box.innerHTML = '<span>' + icon("bell", 14) +
        " على الآيفون: ضيف المنصة على الشاشة الرئيسية (مشاركة ← إضافة إلى الشاشة الرئيسية)، وبعدها افتحها من الأيقونة وفعّل الإشعارات من هنا.</span>";
      return;
    }
    if (!pushSupported()) {
      box.innerHTML = '<span>المتصفح ده مش بيدعم إشعارات الموبايل.</span>';
      return;
    }
    if (Notification.permission === "denied") {
      box.innerHTML = '<span>' + icon("bell", 14) +
        " الإشعارات مقفولة من إعدادات المتصفح — افتح إعدادات الموقع وفعّلها، وبعدها ارجع هنا.</span>";
      return;
    }
    if (S.subscribed) {
      box.innerHTML = '<span class="np-on">' + icon("check", 14) + " إشعارات الموبايل شغالة على الجهاز ده</span>" +
        (S.asTeacher ? '<button class="notif-all" id="npTest" type="button">إشعار تجريبي</button>' : "") +
        '<button class="notif-all" id="npOff" type="button">إيقاف</button>';
      var t = document.getElementById("npTest");
      if (t) t.onclick = testPush;
      document.getElementById("npOff").onclick = disablePush;
      return;
    }
    box.innerHTML = '<span>' + icon("bell", 14) +
      " خلي الإشعارات توصلك على الموبايل حتى لو المنصة مقفولة.</span>" +
      '<button class="notif-all" id="npOn" type="button">' + (S.pushBusy ? "جاري التشغيل…" : "تشغيل إشعارات الموبايل") + "</button>";
    var on = document.getElementById("npOn");
    if (on) on.onclick = enablePush;
  }

  function checkPush() {
    if (!E.LIVE || !pushSupported() || !navigator.serviceWorker.getRegistration) { renderPush(); return; }
    navigator.serviceWorker.getRegistration().then(function (reg) {
      if (!reg) { S.subscribed = false; renderPush(); return; }
      return reg.pushManager.getSubscription().then(function (sub) {
        S.subscribed = !!sub;
        renderPush();
      });
    }).catch(function () { renderPush(); });
  }

  function enablePush() {
    if (S.pushBusy) return;
    S.pushBusy = true;
    renderPush();
    var reg = null;
    Notification.requestPermission().then(function (perm) {
      if (perm !== "granted") {
        S.pushBusy = false;
        renderPush();
        if (perm === "denied") toast("الإشعارات اتقفلت — فعّلها من إعدادات المتصفح");
        return;
      }
      return navigator.serviceWorker.register("sw.js").then(function () {
        return navigator.serviceWorker.ready;
      }).then(function (r) {
        reg = r;
        return API.pushKey();
      }).then(function (key) {
        /* المدرس: لو المفاتيح لسه مش متولدة، بنولّدها من دالة الحافة */
        if (!key && S.asTeacher) {
          return API.pushEdge("keys").then(function (r) { return (r && r.public_key) || null; });
        }
        return key;
      }).then(function (key) {
        if (!key) throw new Error("إشعارات الموبايل لسه مش متجهزة على السيرفر — كلّم المدرس");
        return reg.pushManager.getSubscription().then(function (old) {
          if (old) return old;
          return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(key) });
        });
      }).then(function (sub) {
        return API.pushSubscribe(sub.toJSON ? sub.toJSON() : sub);
      }).then(function (r) {
        S.pushBusy = false;
        if (r && r.ok === false) throw new Error(r.error || "مش قادر أسجل الجهاز");
        S.subscribed = true;
        renderPush();
        toast("إشعارات الموبايل اتشغلت ✓");
      });
    }).catch(function (e) {
      S.pushBusy = false;
      renderPush();
      toast("مشكلة: " + ((e && e.message) || "جرّب تاني"));
    });
  }

  function disablePush() {
    if (!pushSupported()) return;
    navigator.serviceWorker.getRegistration().then(function (reg) {
      if (!reg) return null;
      return reg.pushManager.getSubscription().then(function (sub) {
        if (!sub) return null;
        var ep = sub.endpoint;
        return sub.unsubscribe().then(function () {
          return API.pushUnsubscribe(ep);
        });
      });
    }).then(function () {
      S.subscribed = false;
      renderPush();
      toast("اتوقفت على الجهاز ده");
    }).catch(function (e) {
      toast("مشكلة: " + ((e && e.message) || "جرّب تاني"));
    });
  }

  function testPush() {
    API.pushEdge("test").then(function (r) {
      if (r && r.ok) toast("بعتناه — بص على الموبايل");
      else toast((r && r.error) || "مفيش جهاز مشترك");
    }).catch(function (e) {
      toast("مشكلة: " + ((e && e.message) || "جرّب تاني"));
    });
  }

  /* ---------------- الأفعال ---------------- */
  function openPanel() {
    ensurePanel();
    S.open = true;
    var back = document.getElementById("notifBack");
    if (back) back.hidden = false;
    document.documentElement.style.overflow = "hidden";
    paintSub();
    renderPush();
    checkPush();
    poll();
    loadList();
    var n = document.getElementById("notifBell");
    if (n) n.setAttribute("aria-expanded", "true");
  }

  function closePanel() {
    S.open = false;
    var back = document.getElementById("notifBack");
    if (back) back.hidden = true;
    document.documentElement.style.overflow = "";
    var n = document.getElementById("notifBell");
    if (n) n.setAttribute("aria-expanded", "false");
  }

  function markAll() {
    API.notifMarkAll(S.asTeacher).then(function () {
      setUnread(0);
      S.rows.forEach(function (n) { n.read_at = n.read_at || new Date().toISOString(); });
      paintList();
      toast("تم تعليم الكل كمقروء");
    }).catch(function (e) {
      toast("مشكلة: " + ((e && e.message) || "جرّب تاني"));
    });
  }

  function openRow(id, link) {
    var row = null;
    S.rows.forEach(function (n) { if (n.id === id) row = n; });
    var wasUnread = row && isUnread(row);
    if (wasUnread) {
      if (row) row.read_at = new Date().toISOString();
      setUnread(Math.max(0, S.unread - 1));
      paintList();
      API.notifMarkRead(id, S.asTeacher).then(function (n) {
        if (typeof n === "number") setUnread(n);
      }).catch(function () {});
    }
    if (link) {
      closePanel();
      if (location.hash === link) window.dispatchEvent(new HashChangeEvent("hashchange"));
      else location.hash = link;
    }
  }

  function onListClick(e) {
    var el = e.target.closest ? e.target.closest("[data-nid]") : null;
    if (!el) return;
    openRow(el.getAttribute("data-nid"), el.getAttribute("data-link"));
  }
  function onListKey(e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var el = e.target.closest ? e.target.closest("[data-nid]") : null;
    if (!el) return;
    e.preventDefault();
    openRow(el.getAttribute("data-nid"), el.getAttribute("data-link"));
  }

  /* ---------------- المتابعة ---------------- */
  function poll() {
    S.lastPoll = Date.now();
    API.notifUnread(S.asTeacher).then(function (n) {
      setUnread(n);
      if (S.open) loadList();
    }).catch(function () {});
  }

  function start() {
    if (S.started) return;
    S.started = true;
    S.lastPoll = Date.now();
    /* إشعار الاشتراك اللي قرب يخلص بيتولّد هنا (مرة كل فتح صفحة) */
    API.notifRefresh(S.asTeacher).then(function (n) { setUnread(n); }).catch(function () {});
    S.timer = setInterval(poll, POLL_MS);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) poll();
    });
    window.addEventListener("hashchange", function () { if (S.open) closePanel(); });
  }

  /* ---------------- الربط بالشريط العلوي ---------------- */
  function bind(opts) {
    opts = opts || {};
    S.asTeacher = !!opts.teacher;
    ensurePanel();
    var bell = document.getElementById("notifBell");
    if (bell) {
      bell.onclick = function () { S.open ? closePanel() : openPanel(); };
      bell.setAttribute("aria-expanded", S.open ? "true" : "false");
    }
    var list = document.getElementById("notifList");
    if (list && !list.dataset.bound) {
      list.dataset.bound = "1";
      list.addEventListener("click", onListClick);
      list.addEventListener("keydown", onListKey);
    }
    paintBadge();
    if (!S.started) start();
    /* الشريط بيتعاد رسمه في كل صفحة — ولو المستخدم دخل أو خرج
       بعد بدء المتابعة، لازم العدّاد يتحدّث على طول مش بعد 45 ثانية */
    var key = opts.me != null ? String(opts.me) : (opts.teacher ? "teacher" : "anon");
    if (S.meKey !== null && S.meKey !== key) poll();
    S.meKey = key;
  }

  window.EDU_NOTIFY = {
    bellHtml: bellHtml,
    bind: bind,
    openPanel: openPanel,
    closePanel: closePanel,
    refresh: poll,
    relTime: relTime
  };
})();
