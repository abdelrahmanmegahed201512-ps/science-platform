/* =========================================================
   غرف المحادثة — غرفة لكل صف
   ---------------------------------------------------------
   الملف ده بيستخدمه الطالب والمدرس مع بعض:
     EDU_CHAT.mount(view, opts)      ← غرفة واحدة
     EDU_CHAT.mountRooms(view, opts) ← قايمة الغرف (المدرس)

   الصلاحيات مش هنا: السيرفر (RLS + post_grade_message) هو اللي
   بيحدد مين يقرا ومين يكتب. اللي هنا شكل بس.
   ========================================================= */
(function () {
  "use strict";
  var E = window.EDU, API = E.API, esc = E.esc, icon = E.icon, toast = E.toast;
  var MAX_LEN = 800;

  /* ---------------- أدوات عرض ---------------- */
  function d(iso) { return iso ? new Date(iso) : null; }
  function fmtTime(iso) {
    var x = d(iso);
    if (!x || isNaN(x)) return "";
    try {
      return x.toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" });
    } catch (e) {
      return String(x.getHours()) + ":" + (x.getMinutes() < 10 ? "0" : "") + x.getMinutes();
    }
  }
  function dayKey(iso) {
    var x = d(iso);
    if (!x || isNaN(x)) return "";
    return x.getFullYear() + "-" + x.getMonth() + "-" + x.getDate();
  }
  function fmtDay(iso) {
    var x = d(iso);
    if (!x || isNaN(x)) return "";
    var today = new Date();
    var y = new Date(today.getTime() - 864e5);
    if (dayKey(iso) === dayKey(today.toISOString())) return "النهاردة";
    if (dayKey(iso) === dayKey(y.toISOString())) return "امبارح";
    try {
      return x.toLocaleDateString("ar-EG", { day: "numeric", month: "long" });
    } catch (e) { return String(iso).slice(0, 10); }
  }
  function isToday(iso) { return dayKey(iso) === dayKey(new Date().toISOString()); }
  function initials(name) {
    var p = String(name || "").trim().split(/\s+/);
    return (p[0] || "؟").charAt(0) + (p[1] ? p[1].charAt(0) : "");
  }
  function atBottom(el) { return el.scrollHeight - el.scrollTop - el.clientHeight < 90; }
  function scrollBottom(el) { try { el.scrollTop = el.scrollHeight; } catch (e) {} }

  /* ---------------- التحديث اللحظي (Realtime) ----------------
     WebSocket مباشر على Supabase Realtime من غير مكتبة خارجية.
     لو الاتصال قطع، بنعيد المحاولة، وفي كل الحالات فيه تحديث
     دوري احتياطي عشان الرسايل توصل حتى لو الـWebSocket اتمنع. */
  function wsUrl() {
    var base = String((E.CFG && E.CFG.SUPABASE_URL) || "").replace(/\/+$/, "");
    if (!base) return "";
    return base.replace(/^http/i, "ws") + "/realtime/v1/websocket?apikey=" +
      encodeURIComponent(E.CFG.SUPABASE_ANON_KEY || "") + "&vsn=1.0.0";
  }

  function subscribe(onChange) {
    var stop = function () {};
    /* نسخة المعاينة: تاب تاني كتب ← storage event */
    if (!E.LIVE) {
      return API.chatDemoWatch(onChange);
    }
    var url = wsUrl();
    if (!url || typeof WebSocket === "undefined") return stop;

    var closed = false, ws = null, ref = 0, hb = null, retry = 0, timer = null;

    function join(sock, token) {
      var r = String(++ref);
      var payload = {
        config: {
          broadcast: { self: false },
          presence: { key: "" },
          postgres_changes: [{ event: "INSERT", schema: "public", table: "grade_messages" }]
        },
        access_token: token
      };
      try {
        sock.send(JSON.stringify({
          topic: "realtime:public:grade_messages",
          event: "phx_join", payload: payload, ref: r, join_ref: r
        }));
      } catch (e) {}
    }

    function connect() {
      if (closed) return;
      API.chatToken().then(function (token) {
        if (closed) return;
        var sock;
        try { sock = new WebSocket(url); } catch (e) { return; }
        ws = sock;
        sock.onopen = function () {
          retry = 0;
          join(sock, token);
          clearInterval(hb);
          hb = setInterval(function () {
            try {
              sock.send(JSON.stringify({ topic: "phoenix", event: "heartbeat", payload: {}, ref: String(++ref) }));
            } catch (e) {}
          }, 25000);
        };
        sock.onmessage = function (ev) {
          var m = null;
          try { m = JSON.parse(ev.data); } catch (e) { return; }
          if (m && m.event === "postgres_changes") onChange(m.payload || {});
        };
        sock.onerror = function () { try { sock.close(); } catch (e) {} };
        sock.onclose = function () {
          clearInterval(hb);
          if (closed) return;
          retry = Math.min(retry + 1, 6);
          var wait = [2000, 4000, 8000, 15000, 30000, 45000][retry - 1] || 45000;
          clearTimeout(timer);
          timer = setTimeout(connect, wait);
        };
      }).catch(function () {
        if (closed) return;
        retry = Math.min(retry + 1, 6);
        timer = setTimeout(connect, 15000);
      });
    }

    connect();
    return function () {
      closed = true;
      clearTimeout(timer);
      clearInterval(hb);
      try { if (ws) ws.close(); } catch (e) {}
    };
  }

  /* ---------------- رسالة واحدة ---------------- */
  function msgHtml(m, opts) {
    var mine = opts.mode === "student"
      ? (m.author_id && opts.me && m.author_id === opts.me.student_id)
      : (m.author_kind === "teacher");
    var cls = "msg" + (mine ? " mine" : "") + (m.author_kind === "teacher" ? " teacher" : "") +
      (m.deleted_at ? " gone" : "");
    var head = "";
    if (m.author_kind === "teacher") {
      head = '<div class="mh"><b>' + esc(m.author_name || "المدرس") + '</b><span class="tag">المدرس</span></div>';
    } else if (!mine) {
      head = '<div class="mh"><b>' + esc(m.author_name || "طالب") + '</b></div>';
    }
    var del = "";
    if (opts.mode === "teacher") {
      del = m.deleted_at
        ? '<button class="mdel" data-restore="' + esc(m.id) + '" title="رجّع الرسالة">' + icon("refresh", 14) + "</button>"
        : '<button class="mdel" data-del="' + esc(m.id) + '" title="حذف الرسالة">' + icon("trash", 14) + "</button>";
    }
    var body = m.deleted_at
      ? '<div class="mb gone-t">اتشالت' + (opts.mode === "teacher" ? " — " + esc(m.body) : "") + "</div>"
      : '<div class="mb">' + esc(m.body) + "</div>";
    return '<div class="' + cls + '" data-id="' + esc(m.id) + '">' + head + body +
      '<div class="mf"><span>' + esc(fmtTime(m.created_at)) + "</span>" + del + "</div></div>";
  }

  /* ---------------- الغرفة ---------------- */
  function mount(view, opts) {
    var mode = opts.mode === "teacher" ? "teacher" : "student";
    var gradeId = opts.gradeId;
    var me = opts.me || {};
    var state = { rows: [], limit: null, closed: false, sending: false, error: "" };

    var head = mode === "teacher"
      ? '<div class="chat-head"><span class="ch-ico">' + icon("chat", 18) + "</span>" +
        '<div class="ch-t"><b id="chName">' + esc(opts.gradeName || "غرفة الصف") + "</b>" +
        "<span>" + esc(opts.gradeSub || "المدرس — كل رسايل الصف هنا") + "</span></div>" +
        '<span class="ch-pill" id="chCount"></span></div>'
      : "";

    view.innerHTML = '<div class="chat-wrap' + (mode === "teacher" ? " has-head" : "") + '">' + head +
      '<div class="chat-list" id="chList"><div class="loading"><div class="spinner"></div>جاري التحميل…</div></div>' +
      '<div class="chat-form">' +
        '<div class="cf-row">' +
          '<textarea id="chInput" rows="1" maxlength="' + MAX_LEN + '" placeholder="اكتب رسالتك هنا…"></textarea>' +
          '<button class="chat-send" id="chSend" aria-label="إرسال">' + icon("send", 19) + "</button>" +
        "</div>" +
        '<div class="chat-note" id="chNote"></div>' +
      "</div></div>";

    var list = document.getElementById("chList");
    var input = document.getElementById("chInput");
    var send = document.getElementById("chSend");
    var note = document.getElementById("chNote");

    function draw() {
      var keep = atBottom(list);
      if (!state.rows.length) {
        list.innerHTML = '<div class="chat-empty">' + icon("chat", 30) +
          "<b>لسه مفيش رسايل في الغرفة</b><span>" +
          (mode === "teacher" ? "اكتب أول رسالة لطلبة الصف." : "ابدأ انت — اسأل في أي حاجة في الدرس.") +
          "</span></div>";
      } else {
        var html = "", lastDay = "";
        state.rows.forEach(function (m) {
          var k = dayKey(m.created_at);
          if (k !== lastDay) {
            html += '<div class="chat-day"><span>' + esc(fmtDay(m.created_at)) + "</span></div>";
            lastDay = k;
          }
          html += msgHtml(m, { mode: mode, me: me });
        });
        list.innerHTML = html;
      }
      var c = document.getElementById("chCount");
      if (c) c.textContent = state.rows.filter(function (m) { return !m.deleted_at; }).length + " رسالة";
      if (keep) scrollBottom(list);
      paint();
    }

    function usedToday() {
      if (mode === "teacher" || !me.student_id) return 0;
      return state.rows.filter(function (m) {
        return m.author_id === me.student_id && isToday(m.created_at);
      }).length;
    }

    function paint() {
      var left = null;
      if (mode === "student" && state.limit) {
        left = Math.max(0, state.limit - usedToday());
      }
      var blocked = state.closed || (left !== null && left <= 0);
      input.disabled = blocked;
      send.disabled = blocked || state.sending;
      if (state.error) {
        note.innerHTML = '<span class="bad">' + esc(state.error) + "</span>";
      } else if (state.closed) {
        note.innerHTML = '<span class="bad">الغرف مقفولة حاليًا — كلّم المدرس.</span>';
      } else if (mode === "teacher") {
        note.innerHTML = '<span>انت بتكتب كمدرس — مفيش حد يومي عليك.</span>';
      } else if (left !== null) {
        note.innerHTML = left > 0
          ? "<span>متبقي <b>" + left + "</b> من " + state.limit + " رسالة النهاردة</span>"
          : '<span class="bad">وصلت لحد الرسايل اليومي — كمّل بكرة.</span>';
      } else {
        note.innerHTML = "";
      }
    }

    function load() {
      return API.chatList(gradeId, mode === "teacher").then(function (rows) {
        state.rows = rows || [];
        state.error = "";
        draw();
        API.chatMarkRead(gradeId, mode === "teacher");
      }).catch(function (e) {
        state.error = (e && /relation|does not exist|42P01/i.test(e.message || ""))
          ? "الغرف لسه مش مفعّلة على السيرفر — شغّل ملف upgrade-chat.sql في Supabase."
          : "مش قادر أحمّل الرسايل: " + ((e && e.message) || "جرّب تحديث الصفحة");
        list.innerHTML = '<div class="chat-empty"><b>مشكلة</b><span>' + esc(state.error) + "</span></div>";
        paint();
      });
    }

    function doSend() {
      var text = String(input.value || "").trim();
      if (!text || state.sending) return;
      if (text.length > MAX_LEN) text = text.slice(0, MAX_LEN);
      state.sending = true;
      state.error = "";
      paint();
      API.chatSend(gradeId, text, mode === "teacher").then(function (r) {
        state.sending = false;
        if (!r || r.ok === false) {
          state.error = (r && r.error) || "الرسالة مبعتتش";
          if (r && r.remaining === 0) state.limit = state.limit || 0;
          paint();
          return;
        }
        input.value = "";
        input.style.height = "auto";
        scrollBottom(list);
        load();
      }).catch(function (e) {
        state.sending = false;
        state.error = (e && e.message) || "الرسالة مبعتتش — جرّب تاني";
        paint();
      });
    }

    send.onclick = doSend;
    input.onkeydown = function (e) {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); doSend(); }
    };
    input.oninput = function () {
      input.style.height = "auto";
      input.style.height = Math.min(120, input.scrollHeight) + "px";
    };

    list.onclick = function (e) {
      var del = e.target.closest ? e.target.closest("[data-del]") : null;
      var res = e.target.closest ? e.target.closest("[data-restore]") : null;
      if (del) {
        if (!confirm("تحذف الرسالة دي؟ الطالب مش هيشوفها، وانت هتفضل شايفها.")) return;
        API.chatDelete(del.getAttribute("data-del")).then(function () {
          toast("اتشالت"); load();
        }).catch(function (er) { toast("مشكلة: " + ((er && er.message) || "جرّب تاني")); });
      } else if (res) {
        API.chatRestore(res.getAttribute("data-restore")).then(function () {
          toast("رجعت"); load();
        }).catch(function (er) { toast("مشكلة: " + ((er && er.message) || "جرّب تاني")); });
      }
    };

    /* الإعدادات: الحد اليومي + هل الغرف مفتوحة */
    API.getSettings().then(function (s) {
      state.limit = Number(s && s.chat_daily_limit) > 0 ? Number(s.chat_daily_limit) : 40;
      state.closed = !!(s && s.chat_enabled === false);
      paint();
    }).catch(function () {});

    /* التحديث اللحظي + شبكة أمان دورية */
    var stopLive = subscribe(function () { load(); });
    /* شبكة أمان: تحديث دوري بسيط (استعلام واحد) عشان الحذف والتعديل
       يوصلوا حتى لو الـWebSocket اتمنع أو التاب كان في الخلفية. */
    var poll = setInterval(load, 10000);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) load();
    });

    var cleanup = function () {
      stopLive();
      clearInterval(poll);
    };
    window.addEventListener("hashchange", cleanup, { once: true });

    load();
    setTimeout(function () { try { input.focus(); } catch (e) {} }, 200);
    return cleanup;
  }

  /* ---------------- قايمة الغرف (المدرس) ---------------- */
  function mountRooms(view, opts) {
    opts = opts || {};
    view.innerHTML = '<div class="rooms-wrap">' +
      '<div class="rooms-head"><div><b>غرف الصفوف</b><span>غرفة مستقلة لكل صف — الطالب بيشوف صفه بس</span></div>' +
      '<span class="rooms-pill" id="rmSum"></span></div>' +
      '<div id="rmList"><div class="loading"><div class="spinner"></div>جاري التحميل…</div></div></div>';

    var box = document.getElementById("rmList");
    var sum = document.getElementById("rmSum");
    var rows = [];

    function draw() {
      if (!rows.length) {
        box.innerHTML = '<div class="empty"><span class="e-ico">' + icon("chat", 26) + "</span>" +
          "لسه مفيش صفوف. ضيف صفوف من «إدارة المحتوى» الأول.</div>";
        sum.textContent = "";
        return;
      }
      var unread = rows.reduce(function (a, r) { return a + (Number(r.unread_count) || 0); }, 0);
      sum.innerHTML = unread ? '<span class="badge-new">' + unread + " جديد</span>" : '<span class="badge-ok">كله مقروء</span>';
      var html = "", lastStage = "";
      rows.forEach(function (r) {
        if (r.stage_name && r.stage_name !== lastStage) {
          html += '<div class="rooms-stage">' + esc(r.stage_name) + "</div>";
          lastStage = r.stage_name;
        }
        var n = Number(r.unread_count) || 0;
        html += '<div class="room-row" data-g="' + esc(r.grade_id) + '" tabindex="0">' +
          '<div class="rr-top"><b>' + esc(r.grade_name) + "</b>" +
          '<span class="rr-time">' + esc(r.last_at ? fmtTime(r.last_at) : "") + "</span></div>" +
          '<div class="rr-last">' +
          (r.last_body
            ? '<span class="rr-who">' + esc(r.last_author || "") + ":</span> " + esc(String(r.last_body).slice(0, 90))
            : '<span class="muted">لسه مفيش رسايل — ابدأ انت</span>') +
          "</div>" +
          (r.last_body || n
            ? '<div class="rr-meta"><span>' + (Number(r.total_count) || 0) + " رسالة</span>" +
              (n ? '<span class="rr-badge">' + n + " جديد</span>" : "") + "</div>"
            : "") +
          "</div>";
      });
      box.innerHTML = html;
    }

    function load() {
      return API.chatRooms().then(function (list) {
        rows = list || [];
        draw();
      }).catch(function (e) {
        box.innerHTML = '<div class="error-box">' +
          (/relation|does not exist|42P01/i.test((e && e.message) || "")
            ? "الغرف لسه مش مفعّلة — شغّل ملف upgrade-chat.sql في Supabase ثم حدّث الصفحة."
            : "مش قادر أحمّل الغرف: " + ((e && e.message) || "جرّب تاني")) + "</div>";
      });
    }

    function open(el) {
      var g = el.getAttribute("data-g");
      if (g && opts.onOpen) opts.onOpen(g);
    }
    box.onclick = function (e) {
      var el = e.target.closest ? e.target.closest("[data-g]") : null;
      if (el) open(el);
    };
    box.onkeydown = function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      var el = e.target.closest ? e.target.closest("[data-g]") : null;
      if (el) { e.preventDefault(); open(el); }
    };

    var stopLive = subscribe(function () { load(); });
    var poll = setInterval(load, 15000);
    var cleanup = function () { stopLive(); clearInterval(poll); };
    window.addEventListener("hashchange", cleanup, { once: true });

    load();
    return cleanup;
  }

  window.EDU_CHAT = {
    mount: mount,
    mountRooms: mountRooms,
    fmtDay: fmtDay,
    fmtTime: fmtTime,
    initials: initials
  };
})();
