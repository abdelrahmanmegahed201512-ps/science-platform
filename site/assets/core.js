/* =========================================================
   المنصة التعليمية — النواة
   (الإعدادات + طبقة البيانات + الحسابات + أدوات مساعدة)
   ========================================================= */
(function () {
  "use strict";

  var CFG = window.EDU_CONFIG || {};
  var BASE = String(CFG.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  var ANON = String(CFG.SUPABASE_ANON_KEY || "").trim();
  var BUCKET = CFG.BUCKET || "media";
  var BUCKET_PUBLIC = CFG.BUCKET_PUBLIC || "public-assets";
  /* كتاب الأضواء في مخزن خاص لوحده: الطالب المسجّل بس هو اللي يقدر يفتحه،
     ومحدش يقدر يوصله برابط عام. */
  var BUCKET_BOOKS = CFG.BUCKET_BOOKS || "books";
  var LIVE = !!(BASE && ANON);
  /* لو الإعدادات فيها القيم الافتراضية اللي في الشرح، اعتبرها «معاينة»
     ومتحاولش أي اتصال بالشبكة — عشان ما يظهرش «Failed to fetch». */
  var PLACEHOLDER = /(your[-_]?project|yourproject|example\.|xyzcompany|placeholder|project\.supabase\.co|supabase\.co\.example|changeme|TODO)/i;
  if (PLACEHOLDER.test(BASE) || PLACEHOLDER.test(ANON)) LIVE = false;
  var DEMO_ONLY = false;
  var PRIVATE_FILES = CFG.PRIVATE_FILES !== false;
  var SESSION_KEY = "edu_session_v1";

  /* ---------------- أدوات عامة ---------------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function qs(o) {
    return Object.keys(o || {})
      .filter(function (k) { return o[k] !== undefined && o[k] !== null; })
      .map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(o[k]); })
      .join("&");
  }
  function fmtSize(b) {
    if (!b) return "";
    b = Number(b);
    if (b < 1024) return b + " بايت";
    if (b < 1024 * 1024) return Math.round(b / 1024) + " ك.ب";
    return (b / (1024 * 1024)).toFixed(1) + " م.ب";
  }
  function ytId(u) {
    if (!u) return "";
    u = String(u).trim();
    var m = u.match(/(?:youtu\.be\/|[?&]v=|embed\/|shorts\/|live\/|^)([A-Za-z0-9_-]{11})(?:[?&#\/]|$)/);
    if (m) return m[1];
    if (/^[A-Za-z0-9_-]{11}$/.test(u)) return u;
    return "";
  }
  function normCode(s) {
    return String(s == null ? "" : s).toUpperCase().replace(/[^A-Z0-9]/g, "");
  }
  function fmtCode(c) {
    c = normCode(c);
    if (c.length === 6) return c.slice(0, 3) + "-" + c.slice(3);
    if (c.length === 8) return c.slice(0, 2) + "-" + c.slice(2, 5) + "-" + c.slice(5);
    return c;
  }
  var toastTimer;
  function toast(msg) {
    var box = document.getElementById("toast");
    if (!box) { alert(msg); return; }
    box.innerHTML = "<span>" + esc(msg) + "</span>";
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.hidden = true; }, 2800);
  }
  function groupViews(views) {
    var map = {}, out = [];
    (views || []).forEach(function (v) {
      var g = map[v.lesson_id];
      if (!g) { g = map[v.lesson_id] = { lesson_id: v.lesson_id, last: v.viewed_at, count: 0 }; out.push(g); }
      g.count++;
      if (new Date(v.viewed_at) > new Date(g.last)) g.last = v.viewed_at;
    });
    return out;
  }
  function sortPos(a, b) {
    var p = (a.position || 0) - (b.position || 0);
    if (p) return p;
    return String(a.created_at || "").localeCompare(String(b.created_at || ""));
  }
  function uid() {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  /* ---------------- أيقونات (SVG) ---------------- */
  var ICONS = {
    flask: '<path d="M9 3h6M10 3v6l-5.5 9A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-3L14 9V3"/><path d="M7.5 15h9"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c2.6 2.8 2.6 15.2 0 18M12 3c-2.6 2.8-2.6 15.2 0 18"/>',
    logout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 8l-4 4 4 4M6 12h9"/>',
    gear: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
    book: '<path d="M12 6.4C10.4 5.1 8.4 4.4 6 4.4H3v13.7h3c2.4 0 4.4.7 6 2 1.6-1.3 3.6-2 6-2h3V4.4h-3c-2.4 0-4.4.7-6 2z"/><path d="M12 6.4v13.7"/>',
    cap: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11.5V17c0 1.7 2.7 3 6 3s6-1.3 6-3v-5.5"/>',
    refresh: '<path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1"/><path d="M21 3.5v6h-6"/>',
    quiz: '<rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M9 8.5h6M9 12.5h6M9 16.5h3"/>',
    play: '<path d="M8 5l11 7-11 7z" fill="currentColor" stroke="none"/>',
    upload: '<path d="M12 16V4M7.5 8.5L12 4l4.5 4.5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
    download: '<path d="M12 4v12M7.5 11.5L12 16l4.5-4.5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
    stamp: '<path d="M9.5 3.5h5l-.8 5.5h-3.4z"/><path d="M7.5 9h9l1.5 6.5h-12z"/><path d="M5 19.5h14"/>',
    image: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M4.5 18l5-5 4 4 3-3 3 3"/>',
    video: '<rect x="3" y="6" width="12" height="12" rx="2.5"/><path d="M15 10.5l6-3.5v10l-6-3.5z"/>',
    pen: '<path d="M4 20h4L20 8a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M14.5 5.5l4 4"/>',
    trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    inbox: '<path d="M4 13h4l1.5 2.5h5L16 13h4"/><path d="M5.5 4h13l2.5 9v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5z"/>',
    back: '<path d="M9 6l6 6-6 6"/>',
    next: '<path d="M15 6l-6 6 6 6"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 5.5a3.2 3.2 0 0 1 0 6.2M18 14.5c2 .8 3 2.6 3 5"/>',
    user: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c0-3.9 3.1-7 7-7s7 3.1 7 7"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 4l4 4M14 6l4 4"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    whatsapp: '<path d="M20.5 3.5A9.9 9.9 0 0 0 3.6 15.4L2 22l6.8-1.6A9.9 9.9 0 0 0 20.5 3.5z"/><path d="M8.4 8.2c.3-.6.5-.7.9-.7h.7c.2 0 .5 0 .7.6l.8 1.9c.1.3 0 .5-.1.7l-.5.6c-.2.2-.3.4-.1.7a7 7 0 0 0 3.2 2.8c.3.1.5.1.7-.1l.6-.7c.2-.2.4-.2.6-.1l1.9.9c.3.1.4.3.4.5 0 .3-.2 1.6-1.1 2.2-.7.5-1.5.7-2.4.5-1.4-.3-3.3-1.1-5-2.9-1.4-1.5-2.1-3-2.2-4.1 0-.8.1-1.6.7-2.2z"/>',
    palette: '<circle cx="12" cy="12" r="9"/><circle cx="9" cy="9.5" r="1.2"/><circle cx="15" cy="9.5" r="1.2"/><circle cx="9.6" cy="15" r="1.2"/><circle cx="14.6" cy="15" r="1.2"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5.5A1.5 1.5 0 0 0 13.5 4H5a1 1 0 0 0-1 1v8.5A1.5 1.5 0 0 0 5.5 15"/>',
    chat: '<path d="M21 11.5a7.5 7.5 0 0 1-7.5 7.5H8l-4 3v-4.4A7.5 7.5 0 0 1 9.5 4h4A7.5 7.5 0 0 1 21 11.5z"/>',
    bell: '<path d="M18 8.6a6 6 0 0 0-12 0c0 6.1-2.4 7.6-2.4 7.6h16.8S18 14.7 18 8.6z"/><path d="M10.2 20.4a2 2 0 0 0 3.6 0"/>',
    send: '<path d="M21 3L10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5z"/>'
  };
  function icon(name, size, cls) {
    var d = ICONS[name] || "";
    var n = size || 20;
    return '<svg class="ic' + (cls ? " " + cls : "") + '" width="' + n + '" height="' + n +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>";
  }

  /* ---------------- اتصال Supabase ---------------- */
  var session = null;
  try { session = JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch (e) { session = null; }

  function saveSession(s) {
    session = s;
    try {
      if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else localStorage.removeItem(SESSION_KEY);
    } catch (e) {}
  }

  function fetchJSON(url, opts, ms) {
    opts = opts || {};
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, ms || 25000);
    var init = Object.assign({ signal: ctrl.signal }, opts);
    return fetch(url, init).catch(function () {
      var err = new Error("network");
      err.offline = true;
      throw err;
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
        if (!res.ok) {
          var msg = (data && (data.message || data.error_description || data.msg || data.error || data.hint)) || ("خطأ " + res.status);
          var err = new Error(msg);
          err.status = res.status;
          err.data = data;
          throw err;
        }
        return data;
      });
    }).finally(function () { clearTimeout(timer); });
  }

  function applyAuth(r) {
    saveSession({
      access_token: r.access_token,
      refresh_token: r.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + (r.expires_in || 3600),
      email: (r.user && r.user.email) || "",
      user_id: (r.user && r.user.id) || "",
      anonymous: !!(r.user && r.user.is_anonymous)
    });
  }

  /* تجديد التوكن: طلب واحد بس في المرة.
     Supabase بيدوّر الـrefresh_token مع كل تجديد، فلو أكتر من نداء طلبوا
     التجديد في نفس اللحظة، واحد بس بيكسب والباقي بياخدوا توكن محروق —
     وكان الكود القديم بيمسح الجلسة عند أي فشل، فالطالب/المدرس بيتطرد. */
  var refreshP = null;
  function refreshToken() {
    if (refreshP) return refreshP;
    if (!session || !session.refresh_token) return Promise.resolve(null);
    var rt = session.refresh_token;
    refreshP = fetchJSON(BASE + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: { apikey: ANON, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: rt })
    }).then(function (r) { applyAuth(r); return r; })
      .catch(function (e) {
        /* رفض صريح من خدمة الدخول = التوكن نفسه خلص. أي حاجة تانية
           (شبكة، سيرفر وقع، مهلة) مش سبب لمسح جلسة حد. */
        var st = e && e.status;
        if (st === 400 || st === 401) {
          /* متمسحش جلسة أحدث ممكن تاب تاني يكون حفظها */
          if (session && session.refresh_token === rt) saveSession(null);
        }
        return null;
      })
      .finally(function () { refreshP = null; });
    return refreshP;
  }
  function ensureToken(force) {
    if (!session) return Promise.resolve(ANON);
    if (!force && session.expires_at && session.expires_at - 60 > Date.now() / 1000) {
      return Promise.resolve(session.access_token);
    }
    return refreshToken().then(function () {
      return (session && session.access_token) || ANON;
    });
  }

  function rest(path, opts) {
    opts = opts || {};
    function send(token) {
      var headers = Object.assign({
        apikey: ANON,
        Authorization: "Bearer " + token
      }, opts.headers || {});
      var body = opts.body;
      if (body !== undefined && !(body instanceof FormData)) {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify(body);
      }
      if (opts.prefer) headers.Prefer = opts.prefer;
      return fetchJSON(BASE + "/rest/v1" + path, {
        method: opts.method || "GET",
        headers: headers,
        body: body
      });
    }
    return ensureToken().then(function (token) {
      return send(token).catch(function (e) {
        /* 401 = التوكن مش مقبول. بنجرّب تجديد مرة واحدة وبعدين نعيد الطلب.
           403 = «مش مسموح» (RLS أو صلاحية جدول) — مش معناها إن الجلسة بايظة،
           وكان مسح الجلسة هنا هو اللي بيطرد المدرس من لوحة التحكم. */
        if (!e || e.status !== 401) throw e;
        return ensureToken(true).then(function (t2) {
          if (!t2 || t2 === ANON || t2 === token) throw e;
          return send(t2);
        });
      });
    });
  }

  function select(table, params) {
    return rest("/" + table + "?" + qs(Object.assign({ select: "*" }, params || {})));
  }
  function insert(table, row) {
    return rest("/" + table, { method: "POST", body: row, prefer: "return=representation" })
      .then(function (r) { return Array.isArray(r) ? r[0] : r; });
  }
  function patch(table, id, row) {
    return rest("/" + table + "?id=eq." + encodeURIComponent(id), {
      method: "PATCH", body: row, prefer: "return=representation"
    }).then(function (r) { return Array.isArray(r) ? r[0] : r; });
  }
  function del(table, id) {
    return rest("/" + table + "?id=eq." + encodeURIComponent(id), { method: "DELETE" });
  }
  function rpc(fn, args) {
    return rest("/rpc/" + fn, { method: "POST", body: args || {} });
  }

  function storagePath(path) {
    return String(path).split("/").map(encodeURIComponent).join("/");
  }

  /* اسم الملف في التخزين: Supabase Storage بيرفض أي مفتاح فيه حروف غير ASCII
     (بيرجع InvalidKey)، فبنحوّل الاسم لمفتاح لاتيني آمن + بصمة قصيرة من الاسم
     الأصلي عشان مايتعارضش. الاسم العربي بيفضل زي ما هو في عمود title. */
  function shortHash(str) {
    var h = 5381;
    var s = String(str == null ? "" : str);
    for (var i = 0; i < s.length; i++) {
      h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    }
    return ("0000000" + (h >>> 0).toString(16)).slice(-8);
  }
  function safeFileName(raw) {
    var s = String(raw == null ? "" : raw).trim();
    var m = s.match(/\.[A-Za-z0-9]{1,5}$/);
    var ext = m ? m[0].toLowerCase() : "";
    var base = m ? s.slice(0, s.length - m[0].length) : s;
    var ascii = base
      .replace(/[^\x20-\x7E]/g, " ")                 /* أي حرف غير لاتيني (عربي وغيره) */
      .replace(/[\\\/:*?"<>|#%&{}@+=$'`~^\[\]]/g, " ")  /* رموز تكسر المسار أو الرابط */
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^[.\s]+/, "")
      .replace(/[.\s]+$/, "")
      .slice(0, 60)
      .replace(/[.\s]+$/, "");
    if (!ascii) ascii = "file";
    return ascii + "-" + shortHash(base) + ext;
  }

  function publicUrl(path, bucket) {
    if (!path) return "";
    var p = String(path);
    if (/^https?:/i.test(p)) return p;
    if (p.indexOf("demo:") === 0) return "";
    if (p.indexOf("assets/") === 0) return p;
    return BASE + "/storage/v1/object/public/" + (bucket || BUCKET_PUBLIC) + "/" + storagePath(p);
  }
  /* الرفع: اسم الملف الأصلي (منظّف) مش id عشوائي، ولو الاسم موجود بنضيف (2) و(3)
     بدل ما نكتب فوق ملف قديم. بيرجّع المسار الحقيقي اللي اتخزن، وده اللي بيتكتب
     في storage_path في أي جدول. */
  function uploadFile(file, folder, bucket) {
    var bk = bucket || BUCKET;
    return ensureToken().then(function (token) {
      var name = safeFileName(file.name);
      var m = name.match(/\.[A-Za-z0-9]{1,5}$/);
      var ext = m ? m[0] : "";
      var base = m ? name.slice(0, name.length - m[0].length) : name;
      var tries = 0;
      function attempt(path) {
        return fetch(BASE + "/storage/v1/object/" + bk + "/" + storagePath(path), {
          method: "POST",
          headers: {
            apikey: ANON,
            Authorization: "Bearer " + token,
            "x-upsert": "false",
            "Content-Type": file.type || "application/octet-stream"
          },
          body: file
        }).then(function (res) {
          if (res.ok) return path;
          return res.text().then(function (t) {
            var msg = t;
            try { var j = JSON.parse(t); msg = j.message || j.error || t; } catch (e) {}
            if (/exist|duplicate|already/i.test(String(msg)) && tries < 50) {
              tries = tries + 1;
              return attempt(folder + "/" + base + " (" + (tries + 1) + ")" + ext);
            }
            throw new Error("فشل رفع الملف: " + msg);
          });
        });
      }
      return attempt(folder + "/" + name);
    });
  }
  function deleteStorage(path, bucket) {
    if (!path || String(path).indexOf("demo:") === 0) return Promise.resolve();
    var bk = bucket || BUCKET;
    return ensureToken().then(function (token) {
      return fetch(BASE + "/storage/v1/object/" + bk + "/" + storagePath(path), {
        method: "DELETE",
        headers: { apikey: ANON, Authorization: "Bearer " + token }
      });
    });
  }

  function teacherLogin(email, password) {
    return fetchJSON(BASE + "/auth/v1/token?grant_type=password", {
      method: "POST",
      headers: { apikey: ANON, "Content-Type": "application/json" },
      body: JSON.stringify({ email: email, password: password })
    }).then(function (r) { applyAuth(r); return session; });
  }
  function signInAnon() {
    if (session && session.access_token) return Promise.resolve(session);
    return fetchJSON(BASE + "/auth/v1/signup", {
      method: "POST",
      headers: { apikey: ANON, "Content-Type": "application/json" },
      body: JSON.stringify({ data: {}, gotrue_meta_security: {} })
    }).then(function (r) {
      if (!r || !r.access_token) throw new Error("تعذّر بدء الجلسة");
      applyAuth(r);
      return session;
    }).catch(function (e) {
      var m = String(e && e.message || "");
      if (/anonymous|disabled/i.test(m)) {
        throw new Error("تسجيل الدخول بالكود مقفول في Supabase. فعّله من Authentication ← Sign In / Providers ← Anonymous sign-ins");
      }
      throw e;
    });
  }
  function clearSession() { saveSession(null); }

  /* ---------------- بيانات وضع المعاينة ---------------- */
  var DEMO_KEY = "edu_demo_v3";
  var DEMO_READS_KEY = "edu_demo_reads_v1";
  var DEMO_SESSION_KEY = "edu_demo_session_v3";
  var demo = { db: null, session: null };
  try { demo.session = JSON.parse(localStorage.getItem(DEMO_SESSION_KEY) || "null"); } catch (e) { demo.session = null; }

  function nowISO(offsetHours) {
    return new Date(Date.now() + (offsetHours || 0) * 3600 * 1000).toISOString();
  }

  function demoSeed() {
    var t = "2027-01-01T00:00:00.000Z";
    return {
      settings: {
        id: 1,
        site_title: "منصة التميز في العلوم",
        teacher_name: "د. عبد الرحمن مجاهد",
        headline: "مدرس العلوم — ابتدائي · إعدادي · ثانوي",
        bio: "بشرح العلوم بأسلوب بسيط ومرتب: فيديو لكل درس، ملازم PDF تفتحها جوه المنصة، وامتحان قصير بعد كل درس تشوف نتيجته في نفس اللحظة.",
        photo_path: null, phone: null, whatsapp: null,
        watermark_text: "منصة التميز في العلوم",
        theme_color: "teal", theme_mode: "light",
        bg_path: null, bg_opacity: 45, watermark_opacity: 16,
        payment_number: null, payment_methods: "فودافون كاش · إنستاباي",
        vodafone_cash: null, instapay: null, monthly_price: null,
        subscribe_note: null
      },
      stages: [
        { id: "st1", name: "المرحلة الابتدائية", description: "الصف الرابع والخامس والسادس", position: 1, created_at: t },
        { id: "st2", name: "المرحلة الإعدادية", description: "الصف الأول والثاني والثالث الإعدادي", position: 2, created_at: t },
        { id: "st3", name: "المرحلة الثانوية", description: "الصف الأول والثاني والثالث الثانوي", position: 3, created_at: t }
      ],
      grades: [
        { id: "gr1", stage_id: "st1", name: "الصف الرابع الابتدائي", position: 1, created_at: t },
        { id: "gr2", stage_id: "st1", name: "الصف الخامس الابتدائي", position: 2, created_at: t },
        { id: "gr3", stage_id: "st1", name: "الصف السادس الابتدائي", position: 3, created_at: t },
        { id: "gr4", stage_id: "st2", name: "الصف الأول الإعدادي", position: 1, created_at: t },
        { id: "gr5", stage_id: "st2", name: "الصف الثاني الإعدادي", position: 2, created_at: t },
        { id: "gr6", stage_id: "st2", name: "الصف الثالث الإعدادي", position: 3, created_at: t },
        { id: "gr7", stage_id: "st3", name: "الصف الأول الثانوي", position: 1, created_at: t },
        { id: "gr8", stage_id: "st3", name: "الصف الثاني الثانوي", position: 2, created_at: t },
        { id: "gr9", stage_id: "st3", name: "الصف الثالث الثانوي", position: 3, created_at: t }
      ],
      units: [
        { id: "un1", grade_id: "gr1", title: "الوحدة الأولى: الكائنات الحية", description: "حاجات الكائنات الحية وأجهزة جسم الإنسان", position: 1, is_published: true, term: "term1", created_at: t },
        { id: "un2", grade_id: "gr1", title: "الوحدة الثانية: المادة والطاقة", description: "خواص المادة وتحولات الطاقة", position: 2, is_published: true, term: "term1", created_at: t },
        { id: "un3", grade_id: "gr1", title: "الوحدة الثالثة: الأرض والفضاء", description: "قريبًا", position: 3, is_published: false, term: "term1", created_at: t },
        { id: "un4", grade_id: "gr4", title: "الوحدة الأولى: المادة وتركيبها", description: "خواص المادة، حالاتها، الذرة والجزيء", position: 1, is_published: true, term: "term1", created_at: t },
        { id: "un5", grade_id: "gr4", title: "الوحدة الثانية: الحركة والقوة", description: "الحركة في خط مستقيم والقوة والضغط", position: 2, is_published: true, term: "term2", created_at: t },
        { id: "un6", grade_id: "gr5", title: "الوحدة الأولى: الخلية والوراثة", description: "الخلية وتركيبها، الوراثة والتكاثر", position: 1, is_published: true, term: "term1", created_at: t },
        { id: "un7", grade_id: "gr7", title: "الوحدة الأولى: القياس الفيزيائي", description: "القياس والأخطاء والوحدات", position: 1, is_published: true, term: "term1", created_at: t }
      ],
      lessons: [
        { id: "ls1", unit_id: "un4", title: "المادة وخواصها", description: "الدرس الأول في الوحدة. هنعرف يعني إيه مادة، وإيه الخواص اللي بتفرقها عن غيرها (الكتلة، الحجم، الكثافة)، وإزاي نقيس كل خاصية.", video_source: "youtube", youtube_url: "", video_path: null, position: 1, is_published: true, created_at: t },
        { id: "ls2", unit_id: "un4", title: "حالات المادة وتغيراتها", description: "الحالات الثلاث: صلبة، سائلة، غازية، والتحولات بينهم مع أمثلة من الحياة اليومية.", video_source: "youtube", youtube_url: "", video_path: null, position: 2, is_published: true, created_at: t },
        { id: "ls3", unit_id: "un4", title: "الذرة والجزيء", description: "بناء الذرة، البروتونات والنيوترونات والإلكترونات، والفرق بين العنصر والمركب.", video_source: "youtube", youtube_url: "", video_path: null, position: 3, is_published: true, created_at: t },
        { id: "ls4", unit_id: "un5", title: "الحركة في خط مستقيم", description: "المسافة والإزاحة والسرعة والعجلة.", video_source: "youtube", youtube_url: "", video_path: null, position: 1, is_published: true, created_at: t },
        { id: "ls5", unit_id: "un1", title: "حاجات الكائنات الحية", description: "الغذاء والماء والهواء والنمو والحركة.", video_source: "youtube", youtube_url: "", video_path: null, position: 1, is_published: true, created_at: t },
        { id: "ls6", unit_id: "un1", title: "أجهزة جسم الإنسان", description: "الهضمي والتنفسي والدوري.", video_source: "youtube", youtube_url: "", video_path: null, position: 2, is_published: true, created_at: t },
        { id: "ls7", unit_id: "un7", title: "القياس في الفيزياء", description: "الوحدات الأساسية، أدوات القياس، وأخطاء القياس.", video_source: "youtube", youtube_url: "", video_path: null, position: 1, is_published: true, created_at: t }
      ],
      files: [
        { id: "fl1", lesson_id: "ls1", title: "مذكرة الدرس كاملة", storage_path: "assets/demo/memo-1.pdf", size_bytes: 161324, position: 1, created_at: t },
        { id: "fl2", lesson_id: "ls1", title: "ورقة تدريبات على الخواص", storage_path: "assets/demo/drills-1.pdf", size_bytes: 104243, position: 2, created_at: t },
        { id: "fl3", lesson_id: "ls2", title: "مذكرة حالات المادة", storage_path: "assets/demo/memo-1.pdf", size_bytes: 161324, position: 1, created_at: t }
      ],
      materials: [
        { id: "mt1", grade_id: "gr4", kind: "explain", title: "مذكرة شرح الوحدة الأولى كاملة", storage_path: "assets/demo/memo-1.pdf", size_bytes: 161324, is_published: true, term: "term1", position: 1, created_at: nowISO(-52) },
        { id: "mt2", grade_id: "gr4", kind: "review", title: "مراجعة ليلة الامتحان — الوحدة الأولى", storage_path: "assets/demo/memo-1.pdf", size_bytes: 161324, is_published: true, term: "term1", position: 2, created_at: nowISO(-30) },
        { id: "mt3", grade_id: "gr4", kind: "questions", title: "أسئلة وتدريبات على المادة وخواصها", storage_path: "assets/demo/drills-1.pdf", size_bytes: 104243, is_published: true, term: "term2", position: 3, created_at: nowISO(-20) },
        { id: "mt4", grade_id: "gr4", kind: "exams", title: "امتحان الشهر الأول", storage_path: "assets/demo/drills-1.pdf", size_bytes: 104243, is_published: true, term: "term2", position: 4, created_at: nowISO(-6) }
      ],
      quizzes: [
        { id: "qz1", lesson_id: "ls1", title: "امتحان الدرس الأول", is_published: true, created_at: t }
      ],
      questions: [
        { id: "qn1", quiz_id: "qz1", question_text: "إيه اللي بيميّز المادة عن غيرها؟", options: ["الكتلة والحجم", "اللون بس", "الطعم", "الشكل بس"], correct_index: 0, position: 1, created_at: t },
        { id: "qn2", quiz_id: "qz1", question_text: "الحالة اللي ليها شكل ثابت وحجم ثابت هي الحالة:", options: ["السائلة", "الغازية", "الصلبة", "البلازما"], correct_index: 2, position: 2, created_at: t },
        { id: "qn3", quiz_id: "qz1", question_text: "لما السائل يتحوّل لغاز بنسمّي العملية:", options: ["التجمّد", "التبخّر", "التكاثف", "الانصهار"], correct_index: 1, position: 3, created_at: t }
      ],
      students: [
        { id: "sd1", full_name: "أحمد محمود", grade_id: "gr4", code: "K7M2QX", pin: "1234", parent_code: "P4H7K9XQ", parent_name: "محمود سيد", phone: "01012345678", parent_whatsapp: "201012345678", student_whatsapp: "201001112223", student_type: "center", kind: "present", expires_at: null, is_active: true, created_at: t },
        { id: "sd2", full_name: "مريم حسن", grade_id: "gr4", code: "T3N8WD", pin: "1234", parent_code: "H2K9PLM4", parent_name: "هالة فؤاد", phone: "01198765432", parent_whatsapp: "201198765432", student_whatsapp: null, student_type: "platform", kind: "paid", expires_at: nowISO(5 * 24), is_active: true, created_at: t },
        { id: "sd3", full_name: "يوسف إبراهيم", grade_id: "gr5", code: "R6B4YC", pin: "1234", parent_code: "M8Q3RT5N", parent_name: "إبراهيم فتحي", phone: "01234567890", parent_whatsapp: "201234567890", student_whatsapp: null, student_type: "platform", kind: "paid", expires_at: nowISO(-3 * 24), is_active: true, created_at: t },
        { id: "sd4", full_name: "سلمى عادل", grade_id: "gr1", code: "A9F3JK", pin: "1234", parent_code: "W7X2CJ6B", parent_name: "عادل رشدي", phone: null, parent_whatsapp: null, student_whatsapp: null, kind: "present", expires_at: null, is_active: true, created_at: t }
      ],
      views: [
        { id: "vw1", student_id: "sd1", lesson_id: "ls1", viewed_at: nowISO(-30) },
        { id: "vw2", student_id: "sd1", lesson_id: "ls1", viewed_at: nowISO(-5) },
        { id: "vw3", student_id: "sd1", lesson_id: "ls2", viewed_at: nowISO(-4) },
        { id: "vw4", student_id: "sd2", lesson_id: "ls1", viewed_at: nowISO(-26) },
        { id: "vw5", student_id: "sd3", lesson_id: "ls4", viewed_at: nowISO(-50) },
        { id: "vw6", student_id: "sd2", lesson_id: "ls2", viewed_at: nowISO(-3) }
      ],
      attempts: [
        { id: "at1", student_id: "sd1", quiz_id: "qz1", lesson_id: "ls1", correct: 2, total: 3, created_at: nowISO(-28) },
        { id: "at2", student_id: "sd1", quiz_id: "qz1", lesson_id: "ls1", correct: 3, total: 3, created_at: nowISO(-2) },
        { id: "at3", student_id: "sd2", quiz_id: "qz1", lesson_id: "ls1", correct: 1, total: 3, created_at: nowISO(-20) }
      ],
      messages: [
        { id: "cm1", grade_id: "gr4", author_id: null, author_kind: "teacher", author_name: "د. عبد الرحمن مجاهد",
          body: "أهلاً بيكم في غرفة الصف الرابع. أي سؤال في الدرس اكتبوه هنا وأنا برد عليكم.", created_at: nowISO(-26), deleted_at: null },
        { id: "cm2", grade_id: "gr4", author_id: "sd1", author_kind: "student", author_name: "أحمد محمود",
          body: "يا دكتور، الفرق بين الكتلة والحجم لسه مش واضح عندي.", created_at: nowISO(-25), deleted_at: null },
        { id: "cm3", grade_id: "gr4", author_id: null, author_kind: "teacher", author_name: "د. عبد الرحمن مجاهد",
          body: "الكتلة هي كمية المادة، والحجم هو المساحة اللي بيشغلها الجسم. جرّب كوب مية: الكتلة بالميزان والحجم بالمخبار.", created_at: nowISO(-24), deleted_at: null },
        { id: "cm4", grade_id: "gr4", author_id: "sd2", author_kind: "student", author_name: "مريم حسن",
          body: "شكرًا يا دكتور، كده الدرس بقى أسهل.", created_at: nowISO(-3), deleted_at: null }
      ],
      requests: [
        { id: "rq1", student_id: null, full_name: "كريم مصطفى", grade_id: "gr4", phone: "01098765432", parent_phone: "01099887766", student_type: "platform", method: "vodafone", reference: "01098765432", proof_path: null, provider: "manual", status: "pending", note: null, created_at: nowISO(-7) },
        { id: "rq2", student_id: "sd3", full_name: "يوسف إبراهيم", grade_id: "gr5", phone: "01234567890", parent_phone: null, student_type: null, method: "instapay", reference: "youssef@instapay", proof_path: null, provider: "manual", status: "pending", note: null, created_at: nowISO(-20) }
      ],
      ai_usage: [
        { id: "au1", student_id: "sd1", actor: "student", kind: "ask", day: new Date().toISOString().slice(0, 10), created_at: nowISO(-2) },
        { id: "au2", student_id: "sd2", actor: "student", kind: "ask", day: new Date().toISOString().slice(0, 10), created_at: nowISO(-4) },
        { id: "au3", student_id: "sd3", actor: "student", kind: "ask", day: new Date().toISOString().slice(0, 10), created_at: nowISO(-6) }
      ],
      notifications: []
    };
  }

  function demoLoad() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(DEMO_KEY) || "null"); } catch (e) { raw = null; }
    if (!raw || !raw.stages) { raw = demoSeed(); }
    demo.db = raw;
    ["stages", "grades", "units", "lessons", "files", "quizzes", "questions", "students", "views", "attempts", "requests", "messages", "ai_usage", "notifications", "materials", "bank", "audit", "assistants"].forEach(function (t) {
      if (!Array.isArray(demo.db[t])) demo.db[t] = [];
    });
    if (!demo.db.settings) demo.db.settings = demoSeed().settings;
    if (demo.db.settings.chat_daily_limit == null) demo.db.settings.chat_daily_limit = 40;
    if (demo.db.settings.chat_enabled == null) demo.db.settings.chat_enabled = true;
    demoSave();
    return demo.db;
  }
  function demoSave() {
    try { localStorage.setItem(DEMO_KEY, JSON.stringify(demo.db)); } catch (e) {}
  }
  /* قراءة من غير كتابة: لما تاب تاني يبعت رسالة، بنقرا الداتا الجديدة من غير ما نكتبها تاني */
  function demoLoadQuiet() {
    try {
      var raw = JSON.parse(localStorage.getItem(DEMO_KEY) || "null");
      if (raw && raw.stages) demo.db = raw;
    } catch (e) {}
    /* أي نداء في وضع المعاينة بيضمن إن قاعدة البيانات التجريبية محمّلة —
       قبل كده كانت الصفحات اللي بتفتح على طول (زي التقارير) تلاقيها فاضية */
    if (!demo.db) demoLoad();
    return demo.db;
  }
  function demoReset() {
    try { localStorage.removeItem(DEMO_KEY); localStorage.removeItem(DEMO_SESSION_KEY); } catch (e) {}
    demo.session = null;
    demoLoad();

  }
  function nid() { return "d" + Math.random().toString(36).slice(2, 10); }
  /* وضع المعاينة بيسمّي جدول مذكرات الصف «materials» بدل grade_materials */
  function demoTable(t) { return t === "grade_materials" ? "materials" : t; }
  function demoInsert(table, row) {
    var r = Object.assign({ id: nid(), created_at: new Date().toISOString() }, row);
    demo.db[demoTable(table)].push(r);
    demoSave();
    return Promise.resolve(r);
  }
  function demoPatch(table, id, row) {
    var list = demo.db[demoTable(table)];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        list[i] = Object.assign({}, list[i], row);
        demoSave();
        return Promise.resolve(list[i]);
      }
    }
    return Promise.reject(new Error("مش موجود"));
  }
  function demoDelete(table, id) {
    if (table === "stages") {
      var gids = demo.db.grades.filter(function (g) { return g.stage_id === id; }).map(function (g) { return g.id; });
      var uids = demo.db.units.filter(function (u) { return gids.indexOf(u.grade_id) > -1; }).map(function (u) { return u.id; });
      var lids = demo.db.lessons.filter(function (l) { return uids.indexOf(l.unit_id) > -1; }).map(function (l) { return l.id; });
      demo.db.grades = demo.db.grades.filter(function (g) { return gids.indexOf(g.id) < 0; });
      demo.db.units = demo.db.units.filter(function (u) { return uids.indexOf(u.id) < 0; });
      demo.db.lessons = demo.db.lessons.filter(function (l) { return lids.indexOf(l.id) < 0; });
      demo.db.files = demo.db.files.filter(function (f) { return lids.indexOf(f.lesson_id) < 0; });
      var qids = demo.db.quizzes.filter(function (q) { return lids.indexOf(q.lesson_id) > -1 || uids.indexOf(q.unit_id) > -1; }).map(function (q) { return q.id; });
      demo.db.quizzes = demo.db.quizzes.filter(function (q) { return qids.indexOf(q.id) < 0; });
      demo.db.questions = demo.db.questions.filter(function (q) { return qids.indexOf(q.quiz_id) < 0; });
    } else if (table === "grades") {
      var u2 = demo.db.units.filter(function (u) { return u.grade_id === id; }).map(function (u) { return u.id; });
      var l2 = demo.db.lessons.filter(function (l) { return u2.indexOf(l.unit_id) > -1; }).map(function (l) { return l.id; });
      demo.db.units = demo.db.units.filter(function (u) { return u2.indexOf(u.id) < 0; });
      demo.db.lessons = demo.db.lessons.filter(function (l) { return l2.indexOf(l.id) < 0; });
      demo.db.files = demo.db.files.filter(function (f) { return l2.indexOf(f.lesson_id) < 0; });
      var q2 = demo.db.quizzes.filter(function (q) { return l2.indexOf(q.lesson_id) > -1 || u2.indexOf(q.unit_id) > -1; }).map(function (q) { return q.id; });
      demo.db.quizzes = demo.db.quizzes.filter(function (q) { return q2.indexOf(q.id) < 0; });
      demo.db.questions = demo.db.questions.filter(function (q) { return q2.indexOf(q.quiz_id) < 0; });
      if (Array.isArray(demo.db.materials)) demo.db.materials = demo.db.materials.filter(function (m) { return m.grade_id !== id; });
    } else if (table === "units") {
      var l3 = demo.db.lessons.filter(function (l) { return l.unit_id === id; }).map(function (l) { return l.id; });
      demo.db.lessons = demo.db.lessons.filter(function (l) { return l3.indexOf(l.id) < 0; });
      demo.db.files = demo.db.files.filter(function (f) { return l3.indexOf(f.lesson_id) < 0; });
      var q3 = demo.db.quizzes.filter(function (q) { return l3.indexOf(q.lesson_id) > -1 || q.unit_id === id; }).map(function (q) { return q.id; });
      demo.db.quizzes = demo.db.quizzes.filter(function (q) { return q3.indexOf(q.id) < 0; });
      demo.db.questions = demo.db.questions.filter(function (q) { return q3.indexOf(q.quiz_id) < 0; });
    } else if (table === "lessons") {
      demo.db.files = demo.db.files.filter(function (f) { return f.lesson_id !== id; });
      var q4 = demo.db.quizzes.filter(function (q) { return q.lesson_id === id; }).map(function (q) { return q.id; });
      demo.db.quizzes = demo.db.quizzes.filter(function (q) { return q4.indexOf(q.id) < 0; });
      demo.db.questions = demo.db.questions.filter(function (q) { return q4.indexOf(q.quiz_id) < 0; });
    } else if (table === "quizzes") {
      demo.db.questions = demo.db.questions.filter(function (q) { return q.quiz_id !== id; });
    } else if (table === "students") {
      demo.db.views = demo.db.views.filter(function (v) { return v.student_id !== id; });
      demo.db.attempts = demo.db.attempts.filter(function (a) { return a.student_id !== id; });
    }
    demo.db[demoTable(table)] = demo.db[demoTable(table)].filter(function (x) { return x.id !== id; });
    demoSave();
    return Promise.resolve();
  }

  function demoSaveSession(s) {
    demo.session = s;
    try {
      if (s) localStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(s));
      else localStorage.removeItem(DEMO_SESSION_KEY);
    } catch (e) {}
  }
  function demoStatus(st) {
    if (!st || st.is_active === false) return "suspended";
    if ((st.kind || "present") !== "paid") return "active";
    if (!st.expires_at) return "pending";
    return new Date(st.expires_at).getTime() > Date.now() ? "active" : "expired";
  }
  function demoWho() {
    if (!demo.session) return { kind: "anon" };
    var st = demo.db.students.filter(function (x) { return x.id === demo.session.student_id; })[0];
    if (!st) { demoSaveSession(null); return { kind: "anon" }; }
    var g = demo.db.grades.filter(function (x) { return x.id === st.grade_id; })[0];
    return {
      kind: demo.session.kind, student_id: st.id, full_name: st.full_name,
      code: st.code, grade_id: st.grade_id, grade_name: g ? g.name : "",
      student_kind: st.kind || "present", expires_at: st.expires_at || null,
      status: demoStatus(st)
    };
  }

  /* ---------------- المساعد الذكي (نسخة المعاينة) ---------------- */
  var DEMO_AI = {
    model: "gemini-3.5-flash-lite",
    answer: "التمثيل الضوئي هو العملية اللي النبات بيعمل بيها غذاءه بنفسه.\n" +
      "1) النبات بياخد ماء من الجذور وثاني أكسيد الكربون من الهوا.\n" +
      "2) ضوء الشمس بيساعد الكلوروفيل (المادة الخضراء في الورقة) إنه يحوّل الاتنين لجلوكوز.\n" +
      "3) في الآخر بيطلع أكسجين، وده اللي إحنا بنتنفسه.\n" +
      "يعني كل أكلة بتاكلها وكل نفس بتاخده أصله من شمس وورقة.",
    exam: {
      title: "امتحان درس التمثيل الضوئي",
      instructions: "اقرأ كل سؤال بهدوء، وأجب في المساحة المخصصة. الدرجة الكلية موضحة أمام كل سؤال.",
      questions: [
        { type: "mcq", text: "إيه الغاز اللي النبات بياخده من الهوا عشان يعمل غذاءه؟", options: ["الأكسجين", "ثاني أكسيد الكربون", "النيتروجين", "بخار الماء"], answer: "ثاني أكسيد الكربون", points: 1 },
        { type: "mcq", text: "المادة الخضراء اللي في الورقة اسمها إيه؟", options: ["الكلوروفيل", "الجلوكوز", "النشا", "السليلوز"], answer: "الكلوروفيل", points: 1 },
        { type: "truefalse", text: "التمثيل الضوئي بيحصل في الضوء.", options: ["صح", "خطأ"], answer: "صح", points: 1 },
        { type: "truefalse", text: "النبات بيطلع ثاني أكسيد الكربون في عملية التمثيل الضوئي.", options: ["صح", "خطأ"], answer: "خطأ", points: 1 },
        { type: "essay", text: "اشرح أهمية التمثيل الضوئي للكائنات الحية.", answer: "التمثيل الضوئي بيوفر الأكسجين اللازم للتنفس والغذاء اللي بتبدأ بيه كل السلاسل الغذائية، وبيقلل ثاني أكسيد الكربون من الجو.", points: 3 }
      ]
    },
    memo: {
      title: "مذكرة شرح: التمثيل الضوئي",
      objectives: [
        "يعرّف الطالب التمثيل الضوئي بأسلوبه.",
        "يحدد المتفاعلات والنواتج في العملية.",
        "يشرح أهمية التمثيل الضوئي في حياته اليومية."
      ],
      sections: [
        { heading: "إيه هو التمثيل الضوئي؟", body: "هو العملية اللي النبات الأخضر بيعمل بيها غذاءه بنفسه، باستخدام ضوء الشمس وثاني أكسيد الكربون والماء. العملية بتحصل في البلاستيدات الخضراء اللي فيها الكلوروفيل." },
        { heading: "المتفاعلات والنواتج", body: "النبات بياخد ماء من الجذور وثاني أكسيد كربون من الهوا وطاقة من ضوء الشمس. وفي الآخر بيطلع جلوكوز (سكر) وأكسجين. المعادلة بكلمات بسيطة: ماء + ثاني أكسيد كربون + ضوء = جلوكوز + أكسجين." },
        { heading: "ليه العملية مهمة؟", body: "لأنها مصدر الأكسجين في الجو، وأول حلقة في السلسلة الغذائية، وبتنضف الهوا من ثاني أكسيد الكربون." }
      ],
      examples: [
        "نبات في إناء ماء معرّض للشمس بتظهر حواليه فقاعات أكسجين.",
        "ورقة نبات مقطوعة من مكان مظلم بتصفر لأن التمثيل الضوئي وقف."
      ],
      quick_questions: [
        { q: "إيه الغاز اللي بيتطلع من التمثيل الضوئي؟", a: "الأكسجين." },
        { q: "فين بتحصل العملية جوه الورقة؟", a: "في البلاستيدات الخضراء." },
        { q: "لو منعنا الضوء عن النبات هيحصل إيه؟", a: "التمثيل الضوئي بيقف، والنبات ما يقدرش يعمل غذاءه." }
      ]
    }
  };

  function demoAI(payload) {
    var act = (payload && payload.action) || "";
    if (act === "status") {
      return Promise.resolve({ ok: true, configured: true, last4: "7K2A", source: "secret",
        model: DEMO_AI.model, student_limit: 15 });
    }
    if (act === "test") return Promise.resolve({ ok: true, text: "تم", model: DEMO_AI.model });
    if (act === "ask") {
      return new Promise(function (res) {
        setTimeout(function () {
          res({ ok: true, answer: DEMO_AI.answer, remaining: 12, limit: 15, model: DEMO_AI.model });
        }, 700);
      });
    }
    if (act === "exam") {
      return new Promise(function (res) {
        setTimeout(function () { res({ ok: true, exam: DEMO_AI.exam, model: DEMO_AI.model }); }, 900);
      });
    }
    if (act === "ocr") {
      var pgs = (payload && payload.pages) || [];
      return new Promise(function (res) {
        setTimeout(function () {
          res({ ok: true, pages: pgs.map(function (p) {
            return { n: p.n, text: "نص مستخرج من صفحة " + p.n + ": التمثيل الضوئي بيحتاج ضوء وماء وثاني أكسيد كربون." };
          }) });
        }, 400);
      });
    }
    if (act === "memo") {
      return new Promise(function (res) {
        setTimeout(function () { res({ ok: true, memo: DEMO_AI.memo, model: DEMO_AI.model }); }, 900);
      });
    }
    return Promise.reject(new Error("طلب غير معروف"));
  }

  var DEMO_USAGE = {
    total: 3, student_limit: 15, global_limit: 800,
    students: [{ full_name: "أحمد محمود", n: 1 }, { full_name: "مريم حسن", n: 1 }, { full_name: "يوسف إبراهيم", n: 1 }]
  };

  /* ---------------- المساعد الذكي (النداء) ---------------- */
  function aiURL() { return BASE + "/functions/v1/ai"; }

  function callAI(payload) {
    if (!LIVE || DEMO_ONLY) return demoAI(payload);
    return ensureToken().then(function (token) {
      return fetchJSON(aiURL(), {
        method: "POST",
        headers: { apikey: ANON, Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify(payload || {})
      }, 120000);
    });
  }

  /* ---------------- غرف المحادثة (نسخة المعاينة) ----------------
     المعاينة مش حدود أمان: في النسخة الحقيقية الصلاحيات كلها في RLS
     على السيرفر. هنا بنحاكي نفس القواعد عشان تقدر تتفرج على الشكل
     وتجرّب الرسايل من غير ما تعمل مشروع Supabase. */
  function demoReads() {
    try { return JSON.parse(localStorage.getItem(DEMO_READS_KEY) || "{}") || {}; }
    catch (e) { return {}; }
  }
  function demoReadsSave(map) {
    try { localStorage.setItem(DEMO_READS_KEY, JSON.stringify(map)); } catch (e) {}
  }
  function demoChatMe(asTeacher) {
    if (asTeacher) {
      return { key: "teacher", kind: "teacher", name: (demo.db.settings && demo.db.settings.teacher_name) || "المدرس", student_id: null };
    }
    var who = demoWho();
    if (who.kind !== "student" && who.kind !== "parent") return null;
    return { key: who.student_id, kind: who.kind, name: who.full_name, student_id: who.student_id, grade_id: who.grade_id };
  }
  function demoChatLimit() {
    var v = Number(demo.db.settings && demo.db.settings.chat_daily_limit);
    return (isFinite(v) && v > 0) ? v : 40;
  }
  function demoChatOpen() {
    return !(demo.db.settings && demo.db.settings.chat_enabled === false);
  }
  function demoDayStart() {
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  function demoChatUsed(studentId) {
    var from = demoDayStart();
    return demo.db.messages.filter(function (m) {
      return m.author_id === studentId && new Date(m.created_at).getTime() >= from;
    }).length;
  }
  function demoChatRows(gradeId, asTeacher) {
    demoLoadQuiet();
    var me = demoChatMe(asTeacher);
    var rows = demo.db.messages.filter(function (m) {
      if (m.grade_id !== gradeId) return false;
      if (asTeacher) return true;
      if (!me || me.kind !== "student" || me.grade_id !== gradeId) return false;
      return !m.deleted_at;
    });
    rows.sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at); });
    return rows.slice(-120);
  }
  function demoChatSend(gradeId, body, asTeacher) {
    demoLoadQuiet();
    var text = String(body || "").trim();
    if (!demoChatOpen()) return Promise.resolve({ ok: false, error: "الغرف مقفولة حاليًا — جرّب بعدين" });
    if (!text) return Promise.resolve({ ok: false, error: "اكتب رسالة الأول" });
    if (text.length > 800) text = text.slice(0, 800);
    var me = demoChatMe(asTeacher);
    var remaining = null;
    if (!asTeacher) {
      if (!me || me.kind !== "student") return Promise.resolve({ ok: false, error: "الغرفة دي للطلبة بس" });
      if (me.grade_id !== gradeId) return Promise.resolve({ ok: false, error: "الغرفة دي مش بتاعت صفك" });
      var limit = demoChatLimit();
      var used = demoChatUsed(me.student_id);
      if (used >= limit) {
        return Promise.resolve({ ok: false, error: "وصلت لحد الرسايل اليومي (" + limit + " رسالة) — كمّل بكرة", limit: limit, used: used, remaining: 0 });
      }
      remaining = Math.max(0, limit - used - 1);
    }
    var row = {
      id: nid(), grade_id: gradeId,
      author_id: asTeacher ? null : me.student_id,
      author_kind: asTeacher ? "teacher" : "student",
      author_name: (asTeacher ? ((demo.db.settings && demo.db.settings.teacher_name) || "المدرس") : me.name),
      body: text, created_at: new Date().toISOString(), deleted_at: null
    };
    demo.db.messages.push(row);
    demoSave();
    var rd = demoReads();
    rd[(asTeacher ? "teacher" : me.key) + ":" + gradeId] = row.created_at;
    demoReadsSave(rd);
    return Promise.resolve({ ok: true, id: row.id, grade_id: gradeId, author_kind: row.author_kind,
      author_name: row.author_name, body: row.body, created_at: row.created_at, remaining: remaining });
  }
  function demoChatDelete(id) {
    demoLoadQuiet();
    demo.db.messages.forEach(function (m) { if (m.id === id) m.deleted_at = new Date().toISOString(); });
    demoSave();
    return Promise.resolve({ ok: true });
  }
  function demoChatMarkRead(gradeId, asTeacher) {
    demoLoadQuiet();
    var me = demoChatMe(asTeacher);
    var key = (asTeacher ? "teacher" : (me ? me.key : "anon")) + ":" + gradeId;
    var rd = demoReads();
    rd[key] = new Date().toISOString();
    demoReadsSave(rd);
    return Promise.resolve();
  }
  function demoChatUnread(asTeacher) {
    demoLoadQuiet();
    var me = demoChatMe(asTeacher);
    if (!me) return 0;
    var n = 0;
    demo.db.messages.forEach(function (m) {
      if (m.deleted_at) return;
      if (!asTeacher && m.grade_id !== me.grade_id) return;
      if (m.author_id && me.student_id && m.author_id === me.student_id) return;
      var seen = demoReads()[(asTeacher ? "teacher" : me.key) + ":" + m.grade_id];
      if (!seen || new Date(m.created_at) > new Date(seen)) n++;
    });
    return n;
  }
  function demoChatRooms() {
    demoLoadQuiet();
    var out = demo.db.grades.map(function (g) {
      var stage = demo.db.stages.filter(function (s) { return s.id === g.stage_id; })[0] || {};
      var rows = demo.db.messages.filter(function (m) { return m.grade_id === g.id && !m.deleted_at; });
      rows.sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); });
      var last = rows[0] || null;
      var seen = demoReads()["teacher:" + g.id];
      var unread = rows.filter(function (m) { return !seen || new Date(m.created_at) > new Date(seen); }).length;
      return {
        grade_id: g.id, grade_name: g.name, stage_name: stage.name || "",
        grade_position: g.position || 0, stage_position: stage.position || 0,
        last_body: last ? last.body : null, last_author: last ? last.author_name : null,
        last_kind: last ? last.author_kind : null, last_at: last ? last.created_at : null,
        total_count: rows.length, unread_count: unread
      };
    });
    out.sort(function (a, b) {
      return (a.stage_position - b.stage_position) || (a.grade_position - b.grade_position) ||
        String(a.grade_name).localeCompare(String(b.grade_name), "ar");
    });
    return out;
  }

  /* ---------------- الإشعارات (نسخة المعاينة) ----------------
     في النسخة الحقيقية الإشعارات بتتولد في قاعدة البيانات بمشغّلات.
     هنا بنحاكي نفس القواعد من نفس بيانات المعاينة: نفس الحدث =
     نفس المعرّف، فمفيش تكرار، والحالة (مقروء/غير مقروء) بتتحفظ. */
  function demoNotifOwner(asTeacher) {
    if (asTeacher) return "teacher";
    var who = demoWho();
    if (who.kind !== "student" && who.kind !== "parent") return null;
    return who.student_id;
  }
  function demoDate(iso) {
    var d = new Date(iso);
    if (!d || isNaN(d)) return "";
    function p(n) { return (n < 10 ? "0" : "") + n; }
    return p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear();
  }
  function demoNotifSync() {
    demoLoadQuiet();
    if (!Array.isArray(demo.db.notifications)) demo.db.notifications = [];
    var old = {};
    demo.db.notifications.forEach(function (n) { old[n.id] = n; });

    var st = demo.db.settings || {};
    var expiryDays = Number(st.notify_expiry_days) > 0 ? Number(st.notify_expiry_days) : 5;
    var wantAI = st.notify_ai_questions !== false;
    var out = [];

    function add(owner, audience, kind, ref, title, body, link, at) {
      var id = kind + ":" + ref + ":" + owner;
      var prev = old[id];
      out.push({
        id: id, audience: audience, owner: owner, kind: kind,
        title: title, body: body || null, link: link || null,
        created_at: (prev && prev.created_at) || at || new Date().toISOString(),
        read_at: prev ? (prev.read_at || null) : null
      });
    }
    function studentsOf(gradeId) {
      return demo.db.students.filter(function (s) { return s.grade_id === gradeId; });
    }

    demo.db.lessons.forEach(function (l) {
      if (l.is_published === false) return;
      var u = demo.db.units.filter(function (x) { return x.id === l.unit_id; })[0];
      if (!u || u.is_published === false) return;
      studentsOf(u.grade_id).forEach(function (s) {
        add(s.id, "student", "lesson", l.id, "درس جديد في صفك",
          l.title + (u.title ? " — " + u.title : ""), "#/lesson/" + l.id, l.created_at);
      });
      demo.db.quizzes.forEach(function (q) {
        if (q.lesson_id !== l.id || q.is_published === false) return;
        studentsOf(u.grade_id).forEach(function (s) {
          add(s.id, "student", "quiz", q.id, "امتحان جديد في صفك",
            q.title + " — " + l.title, "#/lesson/" + l.id + "/quiz", q.created_at);
        });
      });
    });

    demo.db.messages.forEach(function (m) {
      if (m.deleted_at) return;
      var g = demo.db.grades.filter(function (x) { return x.id === m.grade_id; })[0] || {};
      if (m.author_kind === "teacher") {
        studentsOf(m.grade_id).forEach(function (s) {
          add(s.id, "student", "chat", m.id, "رد جديد من المدرس",
            String(m.body || "").slice(0, 140), "#/room", m.created_at);
        });
      } else {
        add("teacher", "teacher", "room", m.id, "رسالة جديدة في غرفة " + (g.name || "الصف"),
          (m.author_name || "طالب") + ": " + String(m.body || "").slice(0, 120),
          "#/chat/" + m.grade_id, m.created_at);
      }
    });

    demo.db.requests.forEach(function (r) {
      if (r.status !== "pending") return;
      var g = demo.db.grades.filter(function (x) { return x.id === r.grade_id; })[0] || {};
      add("teacher", "teacher", "request", r.id, "طلب اشتراك محتاج تفعيل",
        (r.full_name || "طالب") + (g.name ? " — " + g.name : "") + (r.phone ? " — " + r.phone : ""),
        "#/students", r.created_at);
    });

    if (wantAI) {
      demo.db.ai_usage.forEach(function (u) {
        if (u.actor !== "student" || !u.student_id) return;
        var s = demo.db.students.filter(function (x) { return x.id === u.student_id; })[0];
        if (!s) return;
        var g = demo.db.grades.filter(function (x) { return x.id === s.grade_id; })[0];
        add("teacher", "teacher", "question", u.student_id + ":" + (u.day || ""),
          "سؤال جديد من " + s.full_name,
          "سأل المساعد الذكي" + (g && g.name ? " — " + g.name : ""),
          "#/assistant", u.created_at);
      });
    }

    demo.db.students.forEach(function (s) {
      if (s.kind !== "paid" || !s.expires_at) return;
      var ms = new Date(s.expires_at).getTime() - Date.now();
      if (!(ms > 0)) return;
      var days = Math.ceil(ms / 864e5);
      if (days > expiryDays) return;
      add(s.id, "student", "expiry", s.id + ":" + String(s.expires_at).slice(0, 10), "اشتراكك قرب يخلص",
        "باقي " + days + " يوم — جدد قبل " + demoDate(s.expires_at), "#/subscribe", new Date().toISOString());
    });

    out.sort(function (a, b) { return new Date(b.created_at) - new Date(a.created_at); });

    var sig = function (list) { return list.map(function (n) { return n.id + "|" + (n.read_at || ""); }).join(","); };
    var changed = sig(out) !== sig(demo.db.notifications);
    demo.db.notifications = out;
    if (changed) demoSave();
    return out;
  }
  function demoNotifList(limit, asTeacher) {
    var owner = demoNotifOwner(asTeacher);
    if (!owner) return [];
    return demoNotifSync().filter(function (n) { return n.owner === owner; })
      .slice(0, Math.max(1, Math.min(Number(limit) || 40, 100)));
  }
  function demoNotifUnread(asTeacher) {
    var owner = demoNotifOwner(asTeacher);
    if (!owner) return 0;
    return demoNotifSync().filter(function (n) { return n.owner === owner && !n.read_at; }).length;
  }
  function demoNotifMarkRead(id, asTeacher) {
    var owner = demoNotifOwner(asTeacher);
    demoNotifSync().forEach(function (n) {
      if (n.id === id && n.owner === owner && !n.read_at) n.read_at = new Date().toISOString();
    });
    demoSave();
    return Promise.resolve(demoNotifUnread(asTeacher));
  }
  function demoNotifMarkAll(asTeacher) {
    var owner = demoNotifOwner(asTeacher);
    demoNotifSync().forEach(function (n) {
      if (n.owner === owner && !n.read_at) n.read_at = new Date().toISOString();
    });
    demoSave();
    return Promise.resolve(0);
  }

  /* استيراد كتاب في وضع المعاينة: نفس قواعد book_apply (بدون تكرار) */
  function demoBookApply(id) {
    demoLoadQuiet();
    if (!demo.db.book_imports) demo.db.book_imports = [];
    var row = demo.db.book_imports.filter(function (b) { return b.id === id; })[0];
    if (!row) return { ok: false, error: "الاستيراد مش موجود" };
    var st = row.structure || {};
    var term = st.term === "term2" ? "term2" : "term1";
    var nu = 0, uu = 0, nl = 0, lu = 0;
    (st.chapters || []).forEach(function (c, i) {
      var unit = demo.db.units.filter(function (u) {
        return u.grade_id === row.grade_id && (u.term || "term1") === term &&
          String(u.title || "").trim() === String(c.title || "").trim();
      })[0];
      if (!unit) {
        unit = {
          id: nid(), grade_id: row.grade_id, title: c.title || ("فصل " + (i + 1)),
          description: "", position: i + 1, is_published: true, term: term,
          page_from: c.page || null, page_to: c.page_to || null,
          source_book: id, created_at: new Date().toISOString()
        };
        demo.db.units.push(unit); nu++;
      } else { unit.term = term; uu++; }
      (c.lessons || []).forEach(function (l, j) {
        var les = demo.db.lessons.filter(function (x) {
          return x.unit_id === unit.id && String(x.title || "").trim() === String(l.title || "").trim();
        })[0];
        if (!les) {
          demo.db.lessons.push({
            id: nid(), unit_id: unit.id, title: l.title, description: l.summary || "",
            video_source: "none", youtube_url: "", video_path: null, position: j + 1,
            is_published: true, body: l.body || "", body_pages: l.pages || "",
            source_book: id, created_at: new Date().toISOString()
          });
          nl++;
        } else {
          if (l.body) les.body = l.body;
          if (l.pages) les.body_pages = l.pages;
          lu++;
        }
      });
    });
    row.status = "applied";
    row.applied_at = new Date().toISOString();
    row.term = term;
    row.stats = { units_new: nu, units_updated: uu, lessons_new: nl, lessons_updated: lu };
    demoSave();
    return { ok: true, units_new: nu, units_updated: uu, lessons_new: nl, lessons_updated: lu, term: term };
  }

  /* ---------------- الفصل الدراسي ----------------
     كل وحدة مربوطة بفصل دراسي: term1 (الأول) أو term2 (التاني).
     الوحدات القديمة اللي اتضافت قبل الخاصية دي بقت term1 لوحدها
     (نفس الافتراضي في قاعدة البيانات)، فمفيش حاجة اختفت. */
  var TERMS = [
    { key: "term1", label: "الفصل الدراسي الأول", short: "الفصل الأول" },
    { key: "term2", label: "الفصل الدراسي الثاني", short: "الفصل الثاني" }
  ];
  function termKey(t) { return t === "term2" ? "term2" : "term1"; }
  function termOf(row) { return termKey(row && row.term); }
  function termShort(t) { return termKey(t) === "term2" ? TERMS[1].short : TERMS[0].short; }
  /* الفصول اللي فيها محتوى فعلًا، بترتيب الأول ثم التاني */
  function termsIn(list) {
    var has = { term1: false, term2: false };
    (list || []).forEach(function (x) { has[termOf(x)] = true; });
    return TERMS.filter(function (t) { return has[t.key]; }).map(function (t) { return t.key; });
  }
  function termCount(list, key) {
    return (list || []).filter(function (x) { return termOf(x) === key; }).length;
  }

  /* ---------------- نوع الطالب ----------------
     سنتر = بيحضر في السنتر · منصة = بيذاكر أونلاين.
     الطلبة اللي اتضافوا قبل الخاصية دي مالهمش نوع لحد ما
     المدرس يحدده من صفحة الطالب. */
  var STUDENT_TYPES = [
    { key: "center", label: "سنتر" },
    { key: "platform", label: "منصة" }
  ];
  function studentTypeKey(t) { return t === "center" || t === "platform" ? t : ""; }
  function studentTypeLabel(t) {
    var k = studentTypeKey(t);
    return k === "center" ? "سنتر" : k === "platform" ? "منصة" : "";
  }

  /* توحيد رقم واتساب: ٠١٠… / 010… / 1012345678 / +20… / 0020… ← 201012345678 */
  var WA_AR = "\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9";
  function waDigits(raw) {
    var s = String(raw == null ? "" : raw), out = "";
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i), j = WA_AR.indexOf(c);
      out += j >= 0 ? String(j % 10) : c;
    }
    return out.replace(/[^0-9]/g, "");
  }
  function waNorm(raw) {
    var s = waDigits(raw);
    if (!s) return "";
    if (s.slice(0, 2) === "00") s = s.slice(2);
    if (s.slice(0, 2) === "20" && s.length >= 11) return s;
    if (s.charAt(0) === "0") {
      var rest = s.slice(1);
      if (rest.length === 10 && rest.charAt(0) === "1") return "20" + rest;
      if (rest.length === 9 && (rest.charAt(0) === "2" || rest.charAt(0) === "3")) return "20" + rest;
      return "";
    } else if (s.length === 10 && s.charAt(0) === "1") {
      return "20" + s;
    } else if (s.length === 9 && s.charAt(0) === "2") {
      return "20" + s;
    }
    return s.length >= 11 && s.length <= 15 ? s : "";
  }

  /* ---------------- أنواع مذكرات الصف ----------------
     مذكرات الصف مربوطة بالصف نفسه مش بدرس، وأربع أنواع بس. */
  var MATERIAL_KINDS = [
    { key: "explain",   label: "شرح",      ic: "book",    cls: "mk-explain" },
    { key: "review",    label: "مراجعة",   ic: "refresh", cls: "mk-review" },
    { key: "questions", label: "أسئلة",    ic: "pen",     cls: "mk-questions" },
    { key: "exams",     label: "امتحانات", ic: "quiz",    cls: "mk-exams" },
    /* كتاب الأضواء: مخزن خاص (books) بيتفتح برابط موقّع للطالب المسجّل بس */
    { key: "book",      label: "كتاب الأضواء", ic: "book", cls: "mk-book" }
  ];
  function isBookKind(k) { return k === "book"; }
  function materialKind(k) {
    for (var i = 0; i < MATERIAL_KINDS.length; i++) {
      if (MATERIAL_KINDS[i].key === k) return MATERIAL_KINDS[i];
    }
    return MATERIAL_KINDS[0];
  }

  /* ---------------- تصحيح الأسئلة المقالية ----------------
     نفس قاعدة الدالة اللي في قاعدة البيانات (q_auto_points): نسبة الكلمات
     المفتاحية اللي ظهرت في إجابة الطالب. الدرجة دي تقدير مبدئي مش نهائي،
     والمدرس هو اللي بيعتمد الدرجة من لوحة التحكم. */
  var Q_AR = "أإآٱىةؤئًٌٍَُِّْـ";
  var Q_AR2 = "اااايهوي";
  function qNorm(t) {
    var s = String(t == null ? "" : t).toLowerCase();
    var out = "";
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      var j = Q_AR.indexOf(c);
      if (j < 0) out += c;
      else if (j < Q_AR2.length) out += Q_AR2.charAt(j);
    }
    return out.replace(/[^0-9a-z\u0621-\u064A]+/g, " ").replace(/^\s+|\s+$/g, "").replace(/\s+/g, " ");
  }
  function qTerms(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (x) {
      var t = qNorm(x);
      if (t.length >= 2 && out.indexOf(t) < 0) out.push(t);
    });
    return out;
  }
  function qHits(text, terms) {
    var n = qNorm(text);
    if (!n) return 0;
    return qTerms(terms).filter(function (t) { return n.indexOf(t) > -1; }).length;
  }
  function qAutoPoints(text, terms) {
    var list = qTerms(terms);
    if (!list.length) return 0;
    var r = qHits(text, terms) / list.length;
    return r >= 0.6 ? 1 : (r >= 0.3 ? 0.5 : 0);
  }

  /* ---------------- حفظ امتحانات مولّدة ----------------
     الامتحان الواحد بياخد نوعه: اختياري / صح وغلط / مقالي / رسم. المقالي
     بيتحفظ بإجابته النموذجية وكلماته المفتاحية، والرسم بمتطلباته ومسار صورته. */
  function examRows(exams) {
    return (exams || []).map(function (ex) {
      var rows = (ex.questions || []).map(function (q, i) {
        var kind = q.kind || q.type || "mcq";
        var base = { question_text: String(q.text || "").trim(), position: i + 1 };

        if (kind === "essay") {
          var kws = (Array.isArray(q.keywords) ? q.keywords : []).filter(function (k) { return String(k || "").trim(); });
          return Object.assign(base, {
            kind: "essay", options: [], correct_index: 0,
            model_answer: String(q.answer || q.model_answer || "").trim(),
            keywords: kws
          });
        }
        if (kind === "diagram") {
          var reqs = (Array.isArray(q.requirements) ? q.requirements : []).map(function (r) {
            return {
              prompt: String((r && r.prompt) || "").trim(),
              answer: String((r && r.answer) || "").trim(),
              keywords: (r && Array.isArray(r.keywords) ? r.keywords : []).filter(function (k) { return String(k || "").trim(); })
            };
          }).filter(function (r) { return r.prompt && r.answer; });
          return Object.assign(base, {
            kind: "diagram", options: [], correct_index: 0,
            model_answer: String(q.answer || "").trim(),
            requirements: reqs,
            figure_path: q.figure_path || null,
            figure_caption: String(q.figure_caption || q.caption || "").trim() || null
          });
        }

        var opts = Array.isArray(q.options) ? q.options.slice() : [];
        var ci = 0;
        if (kind === "tf") {
          opts = ["صح", "غلط"];
          ci = (q.answer === true || q.answer === 1 || q.answer === "صح") ? 0 : 1;
          kind = "tf";
        } else {
          var at = opts.indexOf(q.answer);
          ci = at < 0 ? 0 : at;
          kind = "mcq";
        }
        return Object.assign(base, { kind: kind, options: opts, correct_index: ci });
      }).filter(function (r) {
        if (!r.question_text) return false;
        if (r.kind === "essay") return !!r.model_answer && r.keywords.length > 0;
        if (r.kind === "diagram") return r.requirements.length >= 2;
        return r.options.length >= 2;
      });
      return { title: String(ex.title || "").trim(), questions: rows };
    }).filter(function (ex) { return ex.questions.length; });
  }

  /* مالك الدرس/الوحدة: بنحدده بالرقم لو معانا، وبالعنوان بس لو فريد.
     قبل كده كان بيرجع أول صف بنفس الاسم — ودرس متكرر الاسم في صفين كان
     ممكن ياخد الامتحان على الدرس الغلط من غير ما حد يحس. */
  function ownerIdByTitle(kind, title) {
    var table = kind === "unit" ? "units" : "lessons";
    var t = String(title || "").trim();
    if (!t) return Promise.reject(new Error("مفيش عنوان لل" + (kind === "unit" ? "وحدة" : "درس")));
    return select(table, { select: "id,title", title: "eq." + t }).then(function (rows) {
      rows = rows || [];
      if (!rows.length) {
        throw new Error((kind === "unit" ? "الوحدة" : "الدرس") + " «" + t + "» مش موجود في المنصة");
      }
      if (rows.length > 1) {
        throw new Error("فيه أكتر من " + (kind === "unit" ? "وحدة" : "درس") + " بنفس الاسم («" + t +
          "») — افتحه من اللوحة وولّد من جواه عشان يتحدد بالظبط، مش بالاسم.");
      }
      return rows[0].id;
    });
  }

  function saveExamSet(owner, exams) {
    var list = examRows(exams);
    if (!list.length) return Promise.reject(new Error("مفيش أسئلة تتحفظ"));

    /* بنك الأسئلة: كل سؤال بيتحفظ تلقائي — الحفظ نفسه مش بيتوقف لو
       جدول البنك لسه مش موجود أو النت فصل */
    (function () {
      try {
        var flat = [];
        list.forEach(function (ex) { (ex.questions || []).forEach(function (q) { flat.push(q); }); });
        API.bankSave(flat, {
          grade_id: owner.gradeId || null,
          lesson_id: owner.kind === "lesson" ? owner.id : null,
          source: "exam", source_title: owner.title
        });
      } catch (e) {}
    })();
    var fallback = (owner.kind === "unit" ? "امتحان الوحدة " : "امتحان ") + owner.title;

    function uniqueErr(e) {
      var code = e && e.data && e.data.code;
      var msg = String((e && e.message) || "");
      return code === "23505" || /duplicate key|unique constraint|quizzes_lesson_id_key/i.test(msg);
    }

    if (LIVE && !DEMO_ONLY) {
      var ownerCol = owner.kind === "unit" ? "unit_id" : "lesson_id";
      var foundId = owner.id ? Promise.resolve(owner.id) : ownerIdByTitle(owner.kind, owner.title);
      return foundId.then(function (oid) {
        /* الحفظ بقى مرة واحدة في الدالة save_exam_set: يا كل الامتحانات
           بتتحفظ يا مفيش حاجة — قبل كده لو النت فصل في النص كانت بتفضل
           امتحانات ناقصة. لو الدالة لسه مش متعملة بنرجع للطريقة القديمة. */
        return rpc("save_exam_set", {
          p_kind: owner.kind, p_owner_id: oid, p_exams: list
        }).then(function (res) {
          return (res && res.saved) || res || [];
        }).catch(function (e) {
          var msg = String((e && e.message) || "") + " " + String((e && e.data && e.data.message) || "");
          if (/could not find the function|PGRST202|does not exist|find the function/i.test(msg)) {
            return legacySave(oid, ownerCol, owner);
          }
          if (uniqueErr(e)) {
            throw new Error("المنصة لسه مسموح لها بامتحان واحد لكل درس. شغّل ملف supabase/upgrade-multi-exams.sql في Supabase الأول، وبعدها ولّد تاني.");
          }
          if (/PGRST204|schema cache|column .* does not exist/i.test(msg)) {
            throw new Error("قاعدة البيانات لسه مش متعرّفة على امتحانات الوحدة وأنواع الأسئلة الجديدة. شغّل ملف supabase/upgrade-unit-essay-diagram.sql في Supabase، وبعدها جرّب تاني.");
          }
          throw e;
        });
      });
    }

    function legacySave(oid, ownerCol, owner) {
      return select("quizzes", { select: "title", [ownerCol]: "eq." + oid }).then(function (old) {
        var used = {};
        (old || []).forEach(function (z) { used[String(z.title || "").trim()] = true; });
        function uniq(t) {
          var v = String(t || "").trim() || fallback;
          if (!used[v]) { used[v] = true; return v; }
          var n = 2;
          while (used[v + " (" + n + ")"]) n++;
          var u = v + " (" + n + ")";
          used[u] = true;
          return u;
        }
        var saved = [];
        var chain = Promise.resolve();
        list.forEach(function (ex) {
          var title = uniq(ex.title || fallback);
          chain = chain.then(function () {
            var quizRow = { title: title, is_published: true };
            quizRow[ownerCol] = oid;
            return insert("quizzes", quizRow).then(function (quiz) {
              var qc = Promise.resolve();
              ex.questions.forEach(function (q) {
                qc = qc.then(function () {
                  return insert("questions", Object.assign({ quiz_id: quiz.id }, q));
                });
              });
              return qc.then(function () {
                saved.push({ id: quiz.id, title: title, count: ex.questions.length });
              });
            });
          });
        });
        return chain.then(function () { return saved; }).catch(function (e) {
          var msg = String((e && e.message) || "") + " " + String((e && e.data && e.data.message) || "");
          if (uniqueErr(e)) {
            throw new Error("المنصة لسه مسموح لها بامتحان واحد لكل درس" +
              (saved.length ? " (اتحفظ " + saved.length + " امتحان قبل ما يقف)" : "") +
              ". شغّل ملف supabase/upgrade-multi-exams.sql في Supabase الأول، وبعدها ولّد تاني.");
          }
          if (/PGRST204|schema cache|does not exist/i.test(msg)) {
            throw new Error("قاعدة البيانات لسه مش متعرّفة على امتحانات الوحدة وأنواع الأسئلة الجديدة" +
              (saved.length ? " (اتحفظ " + saved.length + " امتحان قبل ما يقف)" : "") +
              ". شغّل ملف supabase/upgrade-unit-essay-diagram.sql في Supabase، وبعدها جرّب تاني.");
          }
          throw e;
        });
      });
    }

    /* المعاينة */
    demoLoadQuiet();
    var ownerRow = owner.id
      ? (owner.kind === "unit"
        ? demo.db.units.filter(function (x) { return x.id === owner.id; })[0]
        : demo.db.lessons.filter(function (x) { return x.id === owner.id; })[0])
      : (owner.kind === "unit"
        ? demo.db.units.filter(function (x) { return x.title === owner.title; })[0]
        : demo.db.lessons.filter(function (x) { return x.title === owner.title; })[0]);
    if (!ownerRow) return Promise.reject(new Error(owner.kind === "unit" ? "الوحدة مش موجودة" : "الدرس مش موجود"));
    var out = [];
    list.forEach(function (ex) {
      var qz = {
        id: nid(), title: ex.title || fallback,
        is_published: true, created_at: new Date().toISOString()
      };
      if (owner.kind === "unit") qz.unit_id = ownerRow.id;
      else qz.lesson_id = ownerRow.id;
      demo.db.quizzes.push(qz);
      ex.questions.forEach(function (q) {
        demo.db.questions.push(Object.assign({
          id: nid(), quiz_id: qz.id, created_at: new Date().toISOString()
        }, q));
      });
      out.push({ id: qz.id, title: qz.title, count: ex.questions.length });
    });
    demoSave();
    return Promise.resolve(out);
  }

  /* ---------------- واجهة البيانات الموحّدة ---------------- */
  var API = {
    live: LIVE && !DEMO_ONLY,
    privateFiles: PRIVATE_FILES,
    resetDemo: demoReset,

    /* --- الإعدادات --- */
    getSettings: function () {
      if (LIVE && !DEMO_ONLY) {
        return select("site_settings", { id: "eq.1" }).then(function (r) {
          return (r && r[0]) || demoSeed().settings;
        });
      }
      return Promise.resolve(Object.assign({}, demoSeed().settings, demo.db.settings || {}));
    },
    saveSettings: function (row) {
      if (LIVE && !DEMO_ONLY) return patch("site_settings", 1, row);
      demo.db.settings = Object.assign({}, demo.db.settings, row);
      demoSave();
      return Promise.resolve(demo.db.settings);
    },

    /* --- المحتوى --- */
    listStages: function () {
      if (LIVE && !DEMO_ONLY) return select("stages", { order: "position.asc,created_at.asc" });
      return Promise.resolve(demo.db.stages.slice().sort(sortPos));
    },
    getStage: function (id) {
      if (LIVE && !DEMO_ONLY) return select("stages", { id: "eq." + id }).then(function (r) { return r[0] || null; });
      return Promise.resolve(demo.db.stages.filter(function (x) { return x.id === id; })[0] || null);
    },
    listGrades: function (stageId) {
      if (LIVE && !DEMO_ONLY) {
        var p = { order: "position.asc,created_at.asc" };
        if (stageId) p.stage_id = "eq." + stageId;
        return select("grades", p);
      }
      return Promise.resolve(demo.db.grades.filter(function (g) { return !stageId || g.stage_id === stageId; }).sort(sortPos));
    },
    getGrade: function (id) {
      if (LIVE && !DEMO_ONLY) return select("grades", { id: "eq." + id }).then(function (r) { return r[0] || null; });
      return Promise.resolve(demo.db.grades.filter(function (x) { return x.id === id; })[0] || null);
    },
    listUnits: function (gradeId) {
      if (LIVE && !DEMO_ONLY) {
        var p = { order: "position.asc,created_at.asc" };
        if (gradeId) p.grade_id = "eq." + gradeId;
        return select("units", p);
      }
      return Promise.resolve(demo.db.units.filter(function (u) { return !gradeId || u.grade_id === gradeId; }).sort(sortPos));
    },
    listUnitsForGrades: function (ids) {
      if (!ids.length) return Promise.resolve([]);
      if (LIVE && !DEMO_ONLY) return select("units", { grade_id: "in.(" + ids.join(",") + ")", order: "position.asc" });
      return Promise.resolve(demo.db.units.filter(function (u) { return ids.indexOf(u.grade_id) > -1; }));
    },
    getUnit: function (id) {
      if (LIVE && !DEMO_ONLY) return select("units", { id: "eq." + id }).then(function (r) { return r[0] || null; });
      return Promise.resolve(demo.db.units.filter(function (x) { return x.id === id; })[0] || null);
    },
    listLessons: function (unitId) {
      if (LIVE && !DEMO_ONLY) {
        var p = { order: "position.asc,created_at.asc" };
        if (unitId) p.unit_id = "eq." + unitId;
        return select("lessons", p);
      }
      return Promise.resolve(demo.db.lessons.filter(function (l) { return !unitId || l.unit_id === unitId; }).sort(sortPos));
    },
    listLessonsForUnits: function (ids) {
      if (!ids.length) return Promise.resolve([]);
      if (LIVE && !DEMO_ONLY) return select("lessons", { unit_id: "in.(" + ids.join(",") + ")", order: "position.asc" });
      return Promise.resolve(demo.db.lessons.filter(function (l) { return ids.indexOf(l.unit_id) > -1; }));
    },
    getLesson: function (id) {
      if (LIVE && !DEMO_ONLY) return select("lessons", { id: "eq." + id }).then(function (r) { return r[0] || null; });
      return Promise.resolve(demo.db.lessons.filter(function (x) { return x.id === id; })[0] || null);
    },
    getLessonFull: function (id) {
      if (LIVE && !DEMO_ONLY) {
        return rest("/lessons?select=" + encodeURIComponent("*,unit:units(*,grade:grades(*,stage:stages(*)))") + "&id=eq." + encodeURIComponent(id))
          .then(function (rows) {
            var row = rows && rows[0];
            if (!row) return null;
            var unit = row.unit || null;
            var grade = unit && unit.grade ? unit.grade : null;
            var stage = grade && grade.stage ? grade.stage : null;
            return { lesson: row, unit: unit, grade: grade, stage: stage };
          });
      }
      var lesson = demo.db.lessons.filter(function (x) { return x.id === id; })[0];
      if (!lesson) return Promise.resolve(null);
      var unit2 = demo.db.units.filter(function (x) { return x.id === lesson.unit_id; })[0] || null;
      var grade2 = unit2 ? demo.db.grades.filter(function (x) { return x.id === unit2.grade_id; })[0] || null : null;
      var stage2 = grade2 ? demo.db.stages.filter(function (x) { return x.id === grade2.stage_id; })[0] || null : null;
      return Promise.resolve({ lesson: lesson, unit: unit2, grade: grade2, stage: stage2 });
    },
    listFiles: function (lessonId) {
      if (LIVE && !DEMO_ONLY) return select("lesson_files", { lesson_id: "eq." + lessonId, order: "position.asc,created_at.asc" });
      return Promise.resolve(demo.db.files.filter(function (f) { return f.lesson_id === lessonId; }).sort(sortPos));
    },
    /* مذكرات وامتحانات الصف — من غير رقم صف بترجع كل حاجة (للمدرس) */
    listMaterials: function (gradeId) {
      if (LIVE && !DEMO_ONLY) {
        var p = { order: "created_at.desc" };
        if (gradeId) p.grade_id = "eq." + gradeId;
        return select("grade_materials", p);
      }
      var list = (demo.db.materials || []).filter(function (m) { return !gradeId || m.grade_id === gradeId; });
      return Promise.resolve(list.sort(function (a, b) {
        return String(b.created_at || "").localeCompare(String(a.created_at || ""));
      }));
    },
    /* الدرس بقى ممكن يكون عليه أكتر من امتحان: القايمة مرتبة زي ما اتولدت */
    listQuizzes: function (lessonId) {
      if (LIVE && !DEMO_ONLY) {
        return select("quizzes", { lesson_id: "eq." + lessonId, order: "created_at.asc" }).then(function (r) { return r || []; });
      }
      return Promise.resolve(demo.db.quizzes
        .filter(function (q) { return q.lesson_id === lessonId; })
        .sort(function (a, b) { return String(a.created_at || "").localeCompare(String(b.created_at || "")); }));
    },
    /* امتحانات الوحدة: نفس شكل امتحانات الدرس، بس مربوطة بالوحدة */
    listUnitQuizzes: function (unitId) {
      if (LIVE && !DEMO_ONLY) {
        return select("quizzes", { unit_id: "eq." + unitId, order: "created_at.asc" }).then(function (r) { return r || []; });
      }
      return Promise.resolve(demo.db.quizzes
        .filter(function (q) { return q.unit_id === unitId; })
        .sort(function (a, b) { return String(a.created_at || "").localeCompare(String(b.created_at || "")); }));
    },
    /* الوحدة + صفها + المرحلة، لشاشة امتحان الوحدة */
    getUnitFull: function (id) {
      if (LIVE && !DEMO_ONLY) {
        return rest("/units?select=" + encodeURIComponent("*,grade:grades(*,stage:stages(*))") + "&id=eq." + encodeURIComponent(id))
          .then(function (rows) {
            var row = rows && rows[0];
            if (!row) return null;
            var grade = row.grade || null;
            return { unit: row, grade: grade, stage: grade && grade.stage ? grade.stage : null };
          });
      }
      var unit = demo.db.units.filter(function (x) { return x.id === id; })[0];
      if (!unit) return Promise.resolve(null);
      var grade = demo.db.grades.filter(function (x) { return x.id === unit.grade_id; })[0] || null;
      var stage = grade ? demo.db.stages.filter(function (x) { return x.id === grade.stage_id; })[0] || null : null;
      return Promise.resolve({ unit: unit, grade: grade, stage: stage });
    },
    getQuizById: function (quizId) {
      if (LIVE && !DEMO_ONLY) return select("quizzes", { id: "eq." + quizId, limit: "1" }).then(function (r) { return r[0] || null; });
      return Promise.resolve(demo.db.quizzes.filter(function (q) { return q.id === quizId; })[0] || null);
    },
    getQuiz: function (lessonId) {
      if (LIVE && !DEMO_ONLY) return select("quizzes", { lesson_id: "eq." + lessonId, order: "created_at.asc", limit: "1" }).then(function (r) { return r[0] || null; });
      return Promise.resolve(demo.db.quizzes.filter(function (q) { return q.lesson_id === lessonId; })[0] || null);
    },
    getQuestions: function (quizId) {
      if (LIVE && !DEMO_ONLY) return select("questions", { quiz_id: "eq." + quizId, order: "position.asc,created_at.asc" });
      return Promise.resolve(demo.db.questions.filter(function (q) { return q.quiz_id === quizId; }).sort(sortPos));
    },
    publicQuestions: function (quizId) {
      if (LIVE && !DEMO_ONLY) return rpc("get_quiz_questions", { p_quiz_id: quizId });
      return Promise.resolve(demo.db.questions.filter(function (q) { return q.quiz_id === quizId; }).sort(sortPos).map(function (q) {
        var kind = q.kind || "mcq";
        return {
          id: q.id, question_text: q.question_text, options: q.options || [], position: q.position,
          kind: kind,
          figure_path: kind === "diagram" ? (q.figure_path || null) : null,
          figure_caption: kind === "diagram" ? (q.figure_caption || null) : null,
          /* زي الدالة في قاعدة البيانات: نص المطلوب بس، من غير إجابات */
          requirements: kind === "diagram"
            ? (Array.isArray(q.requirements) ? q.requirements : []).map(function (r) { return { prompt: (r && r.prompt) || "" }; })
            : null
        };
      }));
    },
    submitQuiz: function (quizId, answers) {
      if (LIVE && !DEMO_ONLY) return rpc("submit_quiz", { p_quiz_id: quizId, p_answers: answers });
      /* نفس تصحيح الدالة في قاعدة البيانات: الاختياري و صح/غلط رقم،
         والمقالي والرسم كلمات مفتاحية (تقدير مبدئي) + إجابة نموذجية. */
      var qs2 = demo.db.questions.filter(function (q) { return q.quiz_id === quizId; }).sort(sortPos);
      var correct = 0, points = 0, review = false, details = [];
      qs2.forEach(function (q) {
        var kind = q.kind || "mcq";
        var given = answers ? answers[q.id] : undefined;
        if (kind === "mcq" || kind === "tf") {
          var ok = given !== undefined && Number(given) === Number(q.correct_index);
          if (ok) { correct++; points += 1; }
          details.push({
            question_id: q.id, kind: kind, text: q.question_text, correct_index: q.correct_index, is_correct: ok,
            given: given, points: ok ? 1 : 0, auto_points: ok ? 1 : 0
          });
          return;
        }
        if (kind === "essay") {
          var t = given == null ? "" : String(given);
          var p = qAutoPoints(t, q.keywords);
          points += p; review = true;
          details.push({
            question_id: q.id, kind: "essay", text: q.question_text, is_correct: null, given: t,
            points: p, auto_points: p, model_answer: q.model_answer || "",
            hits: qHits(t, q.keywords), terms: qTerms(q.keywords).length
          });
          return;
        }
        var arr = Array.isArray(given) ? given : [];
        var parts = [], sum = 0, n = 0;
        (Array.isArray(q.requirements) ? q.requirements : []).forEach(function (r, i) {
          var a = arr[i] == null ? "" : String(arr[i]);
          var pp = qAutoPoints(a, r && r.keywords);
          sum += pp; n++;
          parts.push({ i: i, prompt: (r && r.prompt) || "", given: a, points: pp, auto_points: pp, answer: (r && r.answer) || "" });
        });
        var tot = n ? Math.round(sum / n * 100) / 100 : 0;
        points += tot; review = true;
        details.push({
          question_id: q.id, kind: "diagram", text: q.question_text, is_correct: null, given: arr,
          points: tot, auto_points: tot, model_answer: q.model_answer || "",
          figure_path: q.figure_path || null, figure_caption: q.figure_caption || null, parts: parts
        });
      });
      if (demo.session && demo.session.kind === "student") {
        var quiz = demo.db.quizzes.filter(function (q) { return q.id === quizId; })[0];
        demo.db.attempts.push({
          id: nid(), student_id: demo.session.student_id, quiz_id: quizId,
          lesson_id: quiz ? (quiz.lesson_id || null) : null,
          unit_id: quiz ? (quiz.unit_id || null) : null,
          correct: correct, total: qs2.length, answers: answers,
          points: points, points_total: qs2.length,
          grade: { details: details, title: quiz ? quiz.title : "" },
          needs_review: review, created_at: new Date().toISOString()
        });
        demoSave();
      }
      return Promise.resolve({
        total: qs2.length, correct: correct, points: points, points_total: qs2.length,
        needs_review: review, details: details
      });
    },

    /* --- تصحيح المدرس للمقالي والرسومات --- */
    teacherReviewAttempt: function (attemptId, marks) {
      if (LIVE && !DEMO_ONLY) return rpc("teacher_review_attempt", { p_attempt_id: attemptId, p_marks: marks || {} });
      var a = demo.db.attempts.filter(function (x) { return x.id === attemptId; })[0];
      if (!a) return Promise.reject(new Error("المحاولة مش موجودة"));
      var rev = Object.assign({}, a.review || {}, marks || {});
      var pts = 0, pending = false;
      ((a.grade && a.grade.details) || []).forEach(function (d) {
        if (d.kind === "essay") {
          var m = rev[d.question_id];
          if (m === undefined || m === null || m === "") { pending = true; m = Number(d.auto_points) || 0; }
          pts += Math.max(0, Math.min(1, Number(m) || 0));
        } else if (d.kind === "diagram") {
          /* كل مطلوب بيتحسب لوحده، ودرجة السؤال متوسط المتطلبات */
          var parts = Array.isArray(d.parts) ? d.parts : [];
          var sum = 0;
          parts.forEach(function (pt, i) {
            var k = d.question_id + "#" + i;
            var mm = rev[k];
            if (mm === undefined || mm === null || mm === "") mm = rev[d.question_id];
            if (mm === undefined || mm === null || mm === "") { pending = true; mm = Number(pt.auto_points) || 0; }
            sum += Math.max(0, Math.min(1, Number(mm) || 0));
          });
          pts += parts.length ? Math.round(sum / parts.length * 100) / 100 : (Number(d.auto_points) || 0);
        } else {
          pts += Number(d.auto_points) || 0;
        }
      });
      a.review = rev;
      a.review_points = pts;
      a.needs_review = pending;
      a.reviewed_at = pending ? null : new Date().toISOString();
      demoSave();
      return Promise.resolve({ ok: true, points: pts, total: a.points_total || a.total, needs_review: pending });
    },

    /* محاولات للمراجعة (للمدرس): اللي مستنية تصحيح الأول */
    listReviewAttempts: function (opts) {
      var o = opts || {};
      var lim = o.limit || 60;
      if (LIVE && !DEMO_ONLY) {
        var p = { order: "created_at.desc", limit: String(lim) };
        if (o.onlyPending) p.needs_review = "eq.true";
        if (o.studentId) p.student_id = "eq." + o.studentId;
        return select("quiz_attempts", p);
      }
      demoLoadQuiet();
      return Promise.resolve((demo.db.attempts || []).filter(function (a) {
        if (o.onlyPending && !a.needs_review) return false;
        if (o.studentId && a.student_id !== o.studentId) return false;
        return true;
      }).sort(function (a, b) {
        return String(b.created_at || "").localeCompare(String(a.created_at || ""));
      }).slice(0, lim));
    },

    /* --- الحسابات --- */
    whoami: function () {
      if (LIVE && !DEMO_ONLY) {
        if (!session || !session.access_token) return Promise.resolve({ kind: "anon" });
        return rpc("whoami").catch(function () { return { kind: "anon" }; });
      }
      return Promise.resolve(demoWho());
    },
    studentLogin: function (code, pin) {
      if (LIVE && !DEMO_ONLY) {
        return signInAnon().then(function () {
          return rpc("student_login", { p_code: code, p_pin: pin });
        });
      }
      var c = normCode(code);
      var st = demo.db.students.filter(function (x) { return normCode(x.code) === c; })[0];
      if (!st) return Promise.resolve({ ok: false, error: "الكود أو الرقم السري غلط" });
      if (!st.is_active) return Promise.resolve({ ok: false, error: "الحساب موقوف — كلّم المدرس" });
      if (String(st.pin) !== String(pin)) return Promise.resolve({ ok: false, error: "الكود أو الرقم السري غلط" });
      demoSaveSession({ kind: "student", student_id: st.id });
      return Promise.resolve(demoWho());
    },
    parentLogin: function (code) {
      if (LIVE && !DEMO_ONLY) {
        return signInAnon().then(function () {
          return rpc("parent_login", { p_code: code });
        });
      }
      var c = normCode(code);
      var st = demo.db.students.filter(function (x) { return normCode(x.parent_code) === c; })[0];
      if (!st || !st.is_active) return Promise.resolve({ ok: false, error: "كود ولي الأمر غلط" });
      demoSaveSession({ kind: "parent", student_id: st.id });
      return Promise.resolve(demoWho());
    },
    logout: function () {
      if (LIVE && !DEMO_ONLY) {
        var p = session && session.access_token ? rpc("app_logout").catch(function () {}) : Promise.resolve();
        return p.then(function () { saveSession(null); });
      }
      demoSaveSession(null);
      return Promise.resolve();
    },
    logView: function (lessonId) {
      if (LIVE && !DEMO_ONLY) {
        if (!session || !session.access_token) return Promise.resolve();
        return rpc("log_lesson_view", { p_lesson_id: lessonId }).catch(function () {});
      }
      if (!demo.session || demo.session.kind !== "student") return Promise.resolve();
      demo.db.views.push({ id: nid(), student_id: demo.session.student_id, lesson_id: lessonId, viewed_at: new Date().toISOString() });
      demoSave();
      return Promise.resolve();
    },

    /* --- الطلبة (للمدرس) --- */
    listStudents: function () {
      if (LIVE && !DEMO_ONLY) return select("students", { order: "full_name.asc" });
      return Promise.resolve(demo.db.students.slice().sort(function (a, b) {
        return String(a.full_name).localeCompare(String(b.full_name), "ar");
      }));
    },
    createStudent: function (row) {
      if (LIVE && !DEMO_ONLY) {
        var pwa = row.parent_whatsapp || row.phone || null;
        return rpc("teacher_create_student", {
          p_full_name: row.full_name, p_grade_id: row.grade_id,
          p_phone: pwa, p_parent_name: row.parent_name || null,
          p_kind: row.kind || "present"
        }).then(function (res) {
          /* أرقام الواتساب بتتحفظ بعد الإنشاء — قاعدة البيانات بتملّي
             رقم ولي الأمر من phone لوحدها، والتعديل بيضيف رقم الطالب. */
          var stype = studentTypeKey(row.student_type);
          if (!res || !res.student_id || (!pwa && !row.student_whatsapp && !stype)) return res;
          var nums = { p_student_id: res.student_id, p_parent_whatsapp: pwa, p_student_whatsapp: row.student_whatsapp || null };
          return rpc("teacher_update_student", Object.assign({}, nums, { p_student_type: stype || null }))
            .catch(function () {
              /* قاعدة البيانات لسه من غير عمود نوع الطالب — نحفظ الأرقام على الأقل */
              if (!pwa && !row.student_whatsapp) return null;
              return rpc("teacher_update_student", nums).catch(function () { return null; });
            })
            .then(function (u) {
              return Object.assign({}, res, { parent_whatsapp: (u && u.parent_whatsapp) || pwa });
            })
            .catch(function () { return res; });
        });
      }
      var alpha = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
      function gen(n) { var r = ""; for (var i = 0; i < n; i++) r += alpha.charAt(Math.floor(Math.random() * alpha.length)); return r; }
      var code, pcode, guard = 0;
      do { code = gen(6); guard++; } while (demo.db.students.some(function (s) { return s.code === code; }) && guard < 50);
      do { pcode = gen(8); guard++; } while (demo.db.students.some(function (s) { return s.parent_code === pcode; }) && guard < 100);
      var pin = String(Math.floor(Math.random() * 10000)).padStart(4, "0");
      var st = {
        id: nid(), full_name: row.full_name, grade_id: row.grade_id, code: code, pin: pin,
        parent_code: pcode, parent_name: row.parent_name || null, phone: row.phone || null,
        parent_whatsapp: row.parent_whatsapp || row.phone || null, student_whatsapp: row.student_whatsapp || null,
        student_type: studentTypeKey(row.student_type) || null,
        kind: row.kind === "paid" ? "paid" : "present",
        expires_at: row.kind === "paid" ? new Date(Date.now() + 30 * 864e5).toISOString() : null,
        is_active: true, created_at: new Date().toISOString()
      };
      demo.db.students.push(st);
      demoSave();
      return Promise.resolve({ student_id: st.id, code: code, parent_code: pcode, pin: pin });
    },
    resetPin: function (studentId) {
      if (LIVE && !DEMO_ONLY) return rpc("teacher_reset_pin", { p_student_id: studentId });
      var pin = String(Math.floor(Math.random() * 10000)).padStart(4, "0");
      var st = demo.db.students.filter(function (x) { return x.id === studentId; })[0];
      if (st) { st.pin = pin; demoSave(); }
      return Promise.resolve({ pin: pin });
    },
    clearSessions: function (studentId) {
      if (LIVE && !DEMO_ONLY) return rpc("teacher_clear_sessions", { p_student_id: studentId });
      if (demo.session && demo.session.student_id === studentId) demoSaveSession(null);
      return Promise.resolve();
    },
    updateStudent: function (id, row) {
      if (LIVE && !DEMO_ONLY) {
        return rpc("teacher_update_student", {
          p_student_id: id,
          p_full_name: row.full_name == null ? null : row.full_name,
          p_grade_id: row.grade_id || null,
          p_parent_name: row.parent_name == null ? null : row.parent_name,
          p_parent_whatsapp: row.parent_whatsapp == null ? null : row.parent_whatsapp,
          p_student_whatsapp: row.student_whatsapp == null ? null : row.student_whatsapp,
          p_student_type: row.student_type == null ? null : row.student_type
        });
      }
      return demoPatch("students", id, row);
    },
    deleteStudent: function (id) {
      if (LIVE && !DEMO_ONLY) return del("students", id);
      return demoDelete("students", id);
    },
    listViews: function (studentId) {
      if (LIVE && !DEMO_ONLY) {
        var p = { order: "viewed_at.desc" };
        if (studentId) p.student_id = "eq." + studentId;
        return select("lesson_views", p);
      }
      return Promise.resolve(demo.db.views.filter(function (v) { return !studentId || v.student_id === studentId; })
        .sort(function (a, b) { return String(b.viewed_at).localeCompare(String(a.viewed_at)); }));
    },
    listAttempts: function (studentId, limit) {
      if (LIVE && !DEMO_ONLY) {
        var p = { order: "created_at.desc" };
        if (studentId) p.student_id = "eq." + studentId;
        if (limit) p.limit = String(limit);
        return select("quiz_attempts", p);
      }
      return Promise.resolve(demo.db.attempts.filter(function (a) { return !studentId || a.student_id === studentId; })
        .sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); }));
    },

    /* --- الاشتراكات --- */
    submitRequest: function (row) {
      if (LIVE && !DEMO_ONLY) {
        return rpc("submit_request", {
          p_full_name: row.full_name, p_grade_id: row.grade_id || null, p_phone: row.phone || null,
          p_method: row.method || "vodafone", p_reference: row.reference || null, p_proof_path: row.proof_path || null,
          p_parent_phone: row.parent_phone || null,
          p_student_type: studentTypeKey(row.student_type) || null
        });
      }
      var r = {
        id: nid(), student_id: demo.session ? demo.session.student_id : null,
        full_name: row.full_name, grade_id: row.grade_id || null, phone: row.phone || null,
        method: row.method || "vodafone", reference: row.reference || null,
        proof_path: row.proof_path || null, provider: "manual", status: "pending",
        parent_phone: row.parent_phone || null, student_type: studentTypeKey(row.student_type) || null,
        note: null, created_at: new Date().toISOString()
      };
      demo.db.requests.push(r);
      demoSave();
      return Promise.resolve({ ok: true, request_id: r.id });
    },
    myRequests: function () {
      if (LIVE && !DEMO_ONLY) return rpc("my_requests");
      var sid = demo.session ? demo.session.student_id : null;
      return Promise.resolve(demo.db.requests.filter(function (r) { return sid && r.student_id === sid; })
        .sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); }));
    },
    listRequests: function () {
      if (LIVE && !DEMO_ONLY) return select("subscription_requests", { order: "created_at.desc" });
      return Promise.resolve(demo.db.requests.slice().sort(function (a, b) {
        return String(b.created_at).localeCompare(String(a.created_at));
      }));
    },
    approveRequest: function (id, days) {
      if (LIVE && !DEMO_ONLY) return rpc("teacher_approve_request", { p_request_id: id, p_days: days || 30 });
      var r = demo.db.requests.filter(function (x) { return x.id === id; })[0];
      if (!r) return Promise.reject(new Error("الطلب مش موجود"));
      var st;
      if (r.student_id) {
        st = demo.db.students.filter(function (x) { return x.id === r.student_id; })[0];
      } else {
        var alpha = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
        function gen(n) { var o = ""; for (var i = 0; i < n; i++) o += alpha.charAt(Math.floor(Math.random() * alpha.length)); return o; }
        st = {
          id: nid(), full_name: r.full_name, grade_id: r.grade_id, code: gen(6), pin: String(Math.floor(Math.random() * 10000)).padStart(4, "0"),
          parent_code: gen(8), parent_name: null, phone: r.phone, parent_whatsapp: r.parent_phone || r.phone || null,
          student_whatsapp: r.parent_phone ? r.phone || null : null,
          student_type: studentTypeKey(r.student_type) || null,
          kind: "paid", expires_at: null, is_active: true,
          created_at: new Date().toISOString()
        };
        demo.db.students.push(st);
        r.student_id = st.id;
      }
      var base = st.expires_at && new Date(st.expires_at).getTime() > Date.now() ? new Date(st.expires_at).getTime() : Date.now();
      st.kind = "paid";
      st.expires_at = new Date(base + (days || 30) * 864e5).toISOString();
      st.is_active = true;
      if (!st.student_type) st.student_type = studentTypeKey(r.student_type) || null;
      r.status = "approved";
      r.reviewed_at = new Date().toISOString();
      demoSave();
      return Promise.resolve({ ok: true, existing: !!r.student_id, student_id: st.id, code: st.code, pin: st.pin, expires_at: st.expires_at });
    },
    rejectRequest: function (id, note) {
      if (LIVE && !DEMO_ONLY) return rpc("teacher_reject_request", { p_request_id: id, p_note: note || null });
      var r = demo.db.requests.filter(function (x) { return x.id === id; })[0];
      if (r) { r.status = "rejected"; r.note = note || null; r.reviewed_at = new Date().toISOString(); demoSave(); }
      return Promise.resolve();
    },
    setSubscription: function (studentId, kind, days) {
      if (LIVE && !DEMO_ONLY) return rpc("teacher_set_subscription", { p_student_id: studentId, p_kind: kind, p_days: days || 30 });
      var st = demo.db.students.filter(function (x) { return x.id === studentId; })[0];
      if (!st) return Promise.reject(new Error("الطالب مش موجود"));
      if (kind === "present") { st.kind = "present"; st.expires_at = null; st.is_active = true; }
      else {
        var base = st.expires_at && new Date(st.expires_at).getTime() > Date.now() ? new Date(st.expires_at).getTime() : Date.now();
        st.kind = "paid"; st.expires_at = new Date(base + (days || 30) * 864e5).toISOString(); st.is_active = true;
      }
      demoSave();
      return Promise.resolve({ ok: true, student_id: st.id, kind: st.kind, expires_at: st.expires_at, status: demoStatus(st) });
    },

    /* --- المساعد الذكي --- */
    askAI: function (lessonId, question, history) {
      return callAI({ action: "ask", lesson_id: lessonId, question: question, history: history || [] });
    },
    aiExam: function (opts) { return callAI(Object.assign({ action: "exam" }, opts || {})); },
    aiMemo: function (opts) { return callAI(Object.assign({ action: "memo" }, opts || {})); },
    aiStatus: function () { return callAI({ action: "status" }); },
    aiTest: function () { return callAI({ action: "test" }); },
    /* استخراج نص من صور صفحات (مذكرات مسكانر) */
    aiOcr: function (opts) { return callAI(Object.assign({ action: "ocr" }, opts || {})); },
    aiUsage: function () {
      if (LIVE && !DEMO_ONLY) return rpc("ai_usage_summary").catch(function () { return null; });
      return Promise.resolve(DEMO_USAGE);
    },
    /* المفتاح بيتخزن في ai_config ومش بيترجع للمتصفح تاني */
    aiSaveKey: function (key) {
      if (!LIVE || DEMO_ONLY) return Promise.resolve({ ok: true });
      return rest("/ai_config?on_conflict=key", {
        method: "POST",
        body: { key: "gemini_api_key", value: String(key || "").trim() },
        prefer: "resolution=merge-duplicates,return=minimal"
      });
    },
    aiClearKey: function () {
      if (!LIVE || DEMO_ONLY) return Promise.resolve({ ok: true });
      return rest("/ai_config?key=eq.gemini_api_key", { method: "DELETE" });
    },
    aiSaveLimit: function (n) {
      if (!LIVE || DEMO_ONLY) return Promise.resolve({ ok: true });
      var v = Math.max(1, Math.min(100, Number(n) || 15));
      return rest("/ai_config?on_conflict=key", {
        method: "POST",
        body: { key: "student_daily_limit", value: String(v) },
        prefer: "resolution=merge-duplicates,return=minimal"
      });
    },

    /* --- غرف المحادثة ---
       asTeacher بيتستخدم في نسخة المعاينة بس؛ في النسخة الحقيقية
       السيرفر (RLS) هو اللي بيحدد مين يقدر يقرا ويكتب. */
    chatToken: function () { return ensureToken(); },
    chatList: function (gradeId, asTeacher) {
      if (LIVE && !DEMO_ONLY) {
        return select("grade_messages", {
          grade_id: "eq." + gradeId,
          order: "created_at.desc",
          limit: "120"
        }).then(function (rows) { return (rows || []).slice().reverse(); });
      }
      return Promise.resolve(demoChatRows(gradeId, asTeacher));
    },
    chatSend: function (gradeId, body, asTeacher) {
      if (LIVE && !DEMO_ONLY) return rpc("post_grade_message", { p_grade_id: gradeId, p_body: body });
      return demoChatSend(gradeId, body, asTeacher);
    },
    chatDelete: function (id) {
      if (LIVE && !DEMO_ONLY) {
        return rest("/grade_messages?id=eq." + encodeURIComponent(id), {
          method: "PATCH",
          body: { deleted_at: new Date().toISOString() },
          prefer: "return=minimal"
        });
      }
      return demoChatDelete(id);
    },
    chatRestore: function (id) {
      if (LIVE && !DEMO_ONLY) {
        return rest("/grade_messages?id=eq." + encodeURIComponent(id), {
          method: "PATCH", body: { deleted_at: null }, prefer: "return=minimal"
        });
      }
      return demoChatDelete(id);
    },
    chatMarkRead: function (gradeId, asTeacher) {
      if (LIVE && !DEMO_ONLY) {
        if (!session || !session.access_token) return Promise.resolve();
        return rpc("chat_mark_read", { p_grade_id: gradeId }).catch(function () {});
      }
      return demoChatMarkRead(gradeId, asTeacher);
    },
    chatUnread: function (asTeacher) {
      if (LIVE && !DEMO_ONLY) {
        if (!session || !session.access_token) return Promise.resolve(0);
        return rpc("chat_my_unread").then(function (n) { return Number(n) || 0; }).catch(function () { return 0; });
      }
      return Promise.resolve(demoChatUnread(asTeacher));
    },
    chatRooms: function () {
      if (LIVE && !DEMO_ONLY) return rpc("chat_rooms_overview");
      return Promise.resolve(demoChatRooms());
    },
    chatDemoWatch: function (cb) {
      /* في المعاينة: تاب تاني كتب رسالة ← storage event. بيرجّع دالة لإلغاء المتابعة */
      if (LIVE && !DEMO_ONLY) return function () {};
      function onStorage(e) { if (!e || e.key === DEMO_KEY) cb(); }
      window.addEventListener("storage", onStorage);
      return function () { window.removeEventListener("storage", onStorage); };
    },

    /* --- الإشعارات ---
       التوليد كله في قاعدة البيانات؛ هنا قراءة وتعديل بس.
       asTeacher بيتستخدم في نسخة المعاينة، وفي النسخة الحقيقية
       RLS هو اللي بيحدد إشعارات مين. */
    notifList: function (limit, asTeacher) {
      if (LIVE && !DEMO_ONLY) {
        if (!session || !session.access_token) return Promise.resolve([]);
        return rpc("notifications_list", { p_limit: limit || 40 });
      }
      return Promise.resolve(demoNotifList(limit, asTeacher));
    },
    notifUnread: function (asTeacher) {
      if (LIVE && !DEMO_ONLY) {
        if (!session || !session.access_token) return Promise.resolve(0);
        return rpc("notifications_unread").then(function (n) { return Number(n) || 0; });
      }
      return Promise.resolve(demoNotifUnread(asTeacher));
    },
    notifRefresh: function (asTeacher) {
      if (LIVE && !DEMO_ONLY) {
        if (!session || !session.access_token) return Promise.resolve(0);
        return rpc("notifications_refresh").then(function (n) { return Number(n) || 0; });
      }
      demoNotifSync();
      return Promise.resolve(demoNotifUnread(asTeacher));
    },
    notifMarkRead: function (id, asTeacher) {
      if (LIVE && !DEMO_ONLY) {
        if (!session || !session.access_token) return Promise.resolve();
        return rpc("notifications_mark_read", { p_id: id }).then(function (n) { return Number(n) || 0; });
      }
      return demoNotifMarkRead(id, asTeacher);
    },
    notifMarkAll: function (asTeacher) {
      if (LIVE && !DEMO_ONLY) {
        if (!session || !session.access_token) return Promise.resolve();
        return rpc("notifications_mark_all_read");
      }
      return demoNotifMarkAll(asTeacher);
    },

    /* --- إشعارات الموبايل (Web Push) ---
       الاشتراك بيتسجل للجهاز الحالي، والدفع نفسه بيتم من دالة الحافة push. */
    pushKey: function () {
      if (LIVE && !DEMO_ONLY) {
        if (!session || !session.access_token) return Promise.resolve(null);
        return rpc("push_public_key").catch(function () { return null; });
      }
      return Promise.resolve(null);
    },
    pushSubscribe: function (sub) {
      if (!LIVE || DEMO_ONLY) return Promise.reject(new Error("إشعارات الموبايل بتشتغل بعد ربط Supabase"));
      if (!sub || !sub.endpoint || !sub.keys) return Promise.reject(new Error("بيانات الاشتراك ناقصة"));
      return rpc("push_subscribe", {
        p_endpoint: sub.endpoint,
        p_p256dh: sub.keys.p256dh,
        p_auth: sub.keys.auth,
        p_ua: navigator.userAgent || null
      });
    },
    pushUnsubscribe: function (endpoint) {
      if (!LIVE || DEMO_ONLY) return Promise.resolve();
      return rpc("push_unsubscribe", { p_endpoint: endpoint });
    },
    pushCount: function () {
      if (!LIVE || DEMO_ONLY) return Promise.resolve(0);
      if (!session || !session.access_token) return Promise.resolve(0);
      return rpc("push_my_count").then(function (n) { return Number(n) || 0; }).catch(function () { return 0; });
    },
    /* نداء دالة الحافة push (مفاتيح / حالة / إشعار تجريبي) */
    pushEdge: function (action, payload) {
      if (!LIVE || DEMO_ONLY) return Promise.reject(new Error("إشعارات الموبايل بتشتغل بعد ربط Supabase"));
      return ensureToken().then(function (token) {
        return fetchJSON(BASE + "/functions/v1/push", {
          method: "POST",
          headers: { apikey: ANON, Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify(Object.assign({ action: action }, payload || {}))
        }, 60000);
      });
    },

    /* --- استيراد كتاب الوزارة ---
       التحليل بيروح لدالة الحافة book (المفتاح هناك مش هنا)،
       والكتابة في قاعدة البيانات بعد موافقة المدرس بس. */
    bookAI: function (action, payload) {
      if (!LIVE || DEMO_ONLY) return Promise.reject(new Error("التحليل بالذكاء الاصطناعي بيشتغل بعد ربط Supabase"));
      return ensureToken().then(function (token) {
        return fetchJSON(BASE + "/functions/v1/book", {
          method: "POST",
          headers: { apikey: ANON, Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify(Object.assign({ action: action }, payload || {}))
        }, 180000);
      });
    },
    bookSave: function (row) {
      if (LIVE && !DEMO_ONLY) return insert("book_imports", row);
      if (!demo.db.book_imports) demo.db.book_imports = [];
      var r = Object.assign({ id: nid(), status: "draft", created_at: new Date().toISOString() }, row);
      demo.db.book_imports.push(r);
      demoSave();
      return Promise.resolve(r);
    },
    bookApply: function (id) {
      if (LIVE && !DEMO_ONLY) return rpc("book_apply", { p_import_id: id });
      return Promise.resolve(demoBookApply(id));
    },
    /* مسح نص درس اتخزن غلط — بيحصل بعد الاعتماد بس، والدالة اللي بتناديها
       (book.js) هي اللي بتتأكد إن النص فعلًا صفحة حقوق/محتويات مش نص الدرس.
       book_apply مش بتمسح نص موجود، فده الطريق الوحيد إن النص الغلط يتشال. */
    /* حفظ مذكرة شرح أو امتحان على درس.
       owner = { id } أو { title } — لو مفيش رقم بنحدد بالعنوان بس لو فريد. */
    bookClearBody: function (owner, stillWrong) {
      var title = typeof owner === "string" ? owner : "";
      var id = owner && owner.id ? owner.id : "";
      if (LIVE && !DEMO_ONLY) {
        var load = id
          ? select("lessons", { select: "id,body", id: "eq." + id })
          : select("lessons", { select: "id,body", title: "eq." + title });
        return load.then(function (rows) {
          rows = rows || [];
          if (rows.length > 1) return 0;   /* مش هنلمس حاجة وإحنا مش متأكدين */
          var l = rows[0];
          if (!l) return 0;
          if (stillWrong && !stillWrong(l.body)) return 0;
          return patch("lessons", l.id, { body: "", body_pages: "" }).then(function () { return 1; });
        });
      }
      var d = id
        ? demo.db.lessons.filter(function (x) { return x.id === id; })[0]
        : demo.db.lessons.filter(function (x) { return x.title === title; })[0];
      if (!d) return Promise.resolve(0);
      if (stillWrong && !stillWrong(d.body)) return Promise.resolve(0);
      d.body = ""; d.body_pages = ""; demoSave();
      return Promise.resolve(1);
    },
    bookSaveGenerated: function (kind, owner, result, gradeId) {
      var byId = owner && owner.id ? owner.id : "";
      var byTitle = typeof owner === "string" ? owner : String((owner && owner.title) || "");
      if (LIVE && !DEMO_ONLY) {
        var find = byId
          ? Promise.resolve(byId)
          : ownerIdByTitle("lesson", byTitle);
        return find.then(function (lessonId) {
          if (kind === "memo") {
            return patch("lessons", lessonId, { memo: result.memo || "" });
          }
          var qs = (result.questions || []).map(function (q) {
            return {
              question_text: q.text || "",
              options: q.options || [],
              correct_index: Math.max(0, (q.options || []).indexOf(q.answer))
            };
          }).filter(function (q) { return q.question_text && q.options.length; });
          if (!qs.length) throw new Error("الامتحان مرجعش أسئلة");
          return insert("quizzes", { lesson_id: lessonId, title: result.title || "امتحان " + byTitle, is_published: true })
            .then(function (quiz) {
              var chain = Promise.resolve();
              qs.forEach(function (q, i) {
                chain = chain.then(function () {
                  return insert("questions", Object.assign({ quiz_id: quiz.id, position: i + 1 }, q));
                });
              });
              return chain;
            });
        });
      }
      /* المعاينة */
      demoLoadQuiet();
      var lesson = byId
        ? demo.db.lessons.filter(function (l) { return l.id === byId; })[0]
        : demo.db.lessons.filter(function (l) { return l.title === byTitle; })[0];
      if (!lesson) return Promise.reject(new Error("الدرس مش موجود"));
      if (kind === "memo") lesson.memo = result.memo || "";
      else {
        var qz = { id: nid(), lesson_id: lesson.id, title: result.title || ("امتحان " + (lesson.title || "")), is_published: true, created_at: new Date().toISOString() };
        demo.db.quizzes.push(qz);
        (result.questions || []).forEach(function (q, i) {
          demo.db.questions.push({
            id: nid(), quiz_id: qz.id, question_text: q.text || "", options: q.options || [],
            correct_index: Math.max(0, (q.options || []).indexOf(q.answer)), position: i + 1, created_at: new Date().toISOString()
          });
        });
      }
      demoSave();
      return Promise.resolve({ ok: true });
    },


    /* أكثر من امتحان على الدرس أو الوحدة: كل امتحان صف لوحده في quizzes،
       وأسئلته في questions. لو قاعدة البيانات لسه على «امتحان واحد لكل درس»
       (constraint quizzes_lesson_id_key) بنقول للمدرس يشغّل ملف الترقية
       بدل ما يطلع له خطأ قاعدة بيانات مش مفهوم. */
    bookSaveExams: function (owner, exams) {
      var o = (owner && typeof owner === "object") ? owner : { title: owner };
      return saveExamSet({ kind: "lesson", id: o.id || null, title: o.title }, exams);
    },
    /* امتحانات الوحدة: نفس الحفظ، بس مربوطة بالوحدة مش بالدرس */
    bookSaveUnitExams: function (owner, exams, gradeId) {
      var o = (owner && typeof owner === "object") ? owner : { title: owner };
      return saveExamSet({ kind: "unit", id: o.id || null, title: o.title, gradeId: gradeId }, exams);
    },

    /* --- مذكرات كمصدر (PDF) ---
       المدرس بيرفع مذكرة على درس أو وحدة. النص بيتقرا في المتصفح وبيتخزن
       هنا، والأسئلة المفصولة بتحفظ مع إجاباتها — والطالب بياخد الأسئلة بس
       من دالة آمنة (get_lesson_sources). */
    listSources: function (owner) {
      var col = owner.kind === "unit" ? "unit_id" : "lesson_id";
      if (LIVE && !DEMO_ONLY) {
        var p = { order: "created_at.asc" };
        p[col] = "eq." + owner.id;
        return select("lesson_sources", p).then(function (r) { return r || []; });
      }
      if (!Array.isArray(demo.db.sources)) demo.db.sources = [];
      return Promise.resolve(demo.db.sources.filter(function (x) { return x[col] === owner.id; }));
    },
    saveSource: function (row) {
      if (LIVE && !DEMO_ONLY) return insert("lesson_sources", row);
      if (!Array.isArray(demo.db.sources)) demo.db.sources = [];
      var r = Object.assign({ id: nid(), created_at: new Date().toISOString(), status: "new" }, row);
      demo.db.sources.push(r);
      demoSave();
      return Promise.resolve(r);
    },
    updateSource: function (id, row) {
      if (LIVE && !DEMO_ONLY) return patch("lesson_sources", id, row);
      var list = demo.db.sources || [];
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === id) { list[i] = Object.assign({}, list[i], row); demoSave(); return Promise.resolve(list[i]); }
      }
      return Promise.reject(new Error("المذكرة مش موجودة"));
    },
    deleteSource: function (id) {
      if (LIVE && !DEMO_ONLY) return del("lesson_sources", id);
      demo.db.sources = (demo.db.sources || []).filter(function (x) { return x.id !== id; });
      demoSave();
      return Promise.resolve();
    },
    /* الوسم بيحصل في دالة الحافة stamp (pdf-lib) — الأصل ما بيتغيّرش */
    stampPdf: function (path, mark, footer, opacity) {
      if (!LIVE || DEMO_ONLY) return Promise.reject(new Error("الوسم بيشتغل بعد ربط Supabase ونشر دالة stamp"));
      return ensureToken().then(function (token) {
        return fetchJSON(BASE + "/functions/v1/stamp", {
          method: "POST",
          headers: { apikey: ANON, Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "stamp", path: path, mark: mark, footer: footer, opacity: opacity })
        }, 120000);
      });
    },
    /* أسئلة المذكرة للطالب: نص السؤال بس، من غير إجابات */
    publicLessonSources: function (lessonId) {
      if (LIVE && !DEMO_ONLY) return rpc("get_lesson_sources", { p_lesson_id: lessonId });
      return Promise.resolve((demo.db.sources || [])
        .filter(function (x) { return x.lesson_id === lessonId && x.is_published && Array.isArray(x.questions) && x.questions.length; })
        .map(function (x) {
          return {
            id: x.id, title: x.title, page_count: x.page_count || null,
            questions: x.questions.map(function (q) { return { text: q.text }; })
          };
        }));
    },

    /* إضافة أسئلة لامتحان مرة واحدة — يا كلها بتتضاف يا مفيش حاجة */
    addQuestions: function (quizId, rows) {
      var list = rows || [];
      if (!list.length) return Promise.resolve(0);
      if (LIVE && !DEMO_ONLY) {
        return rpc("add_questions", { p_quiz_id: quizId, p_rows: list }).then(function (r) {
          return (r && r.added) || 0;
        }).catch(function (e) {
          var msg = String((e && e.message) || "") + " " + String((e && e.data && e.data.message) || "");
          if (!/could not find the function|PGRST202|does not exist|find the function/i.test(msg)) throw e;
          var chain = Promise.resolve(), n = 0;
          list.forEach(function (row) {
            chain = chain.then(function () {
              return insert("questions", Object.assign({ quiz_id: quizId }, row)).then(function () { n++; });
            });
          });
          return chain.then(function () { return n; });
        });
      }
      demoLoadQuiet();
      var base = demo.db.questions.filter(function (q) { return q.quiz_id === quizId; }).length;
      list.forEach(function (row, i) {
        demo.db.questions.push(Object.assign({
          id: nid(), quiz_id: quizId, position: base + i + 1, created_at: new Date().toISOString()
        }, row));
      });
      demoSave();
      return Promise.resolve(list.length);
    },

    /* --- المرحلة ٢: نتائج وتقارير وواجب ---
       my_results بترجّع نتيجة الطالب مع اسم الامتحان والدرس وحالة المراجعة
       في نداء واحد، بدل ما الصفحة تجيب امتحانات كل الدروس عشان تعرف الأسماء. */
    myResults: function () {
      if (LIVE && !DEMO_ONLY) {
        return rpc("my_results").catch(function (e) {
          var m = String((e && e.message) || "") + " " + String((e && e.data && e.data.message) || "");
          if (/could not find the function|PGRST202|find the function/i.test(m)) {
            throw new Error("صفحة النتايج محتاجة ملف supabase/upgrade-stage2.sql يتشغّل في Supabase الأول");
          }
          throw e;
        });
      }
      demoLoadQuiet();
      var st = demo.session && demo.session.student_id;
      if (!st) return Promise.resolve([]);
      return Promise.resolve((demo.db.attempts || []).filter(function (a) { return a.student_id === st; })
        .map(function (a) {
          var q = (demo.db.quizzes || []).filter(function (x) { return x.id === a.quiz_id; })[0] || {};
          var l = (demo.db.lessons || []).filter(function (x) { return x.id === a.lesson_id; })[0] || {};
          var un = (demo.db.units || []).filter(function (x) { return x.id === (a.unit_id || l.unit_id); })[0] || {};
          return {
            attempt_id: a.id, quiz_id: a.quiz_id,
            quiz_title: q.title || "امتحان",
            lesson_title: l.title || "", unit_title: un.title || "",
            created_at: a.created_at,
            points: a.points != null ? a.points : (a.correct || 0),
            points_total: a.points_total != null ? a.points_total : (a.total || 0),
            review_points: a.review_points != null ? a.review_points : null,
            needs_review: !!a.needs_review, reviewed_at: a.reviewed_at || null,
            pass_mark: q.pass_mark != null ? q.pass_mark : null,
            max_attempts: q.max_attempts != null ? q.max_attempts : null
          };
        }).sort(function (x, y) { return String(y.created_at).localeCompare(String(x.created_at)); }));
    },

    /* محاولات امتحان واحد — للمدرس (تقارير سؤال بسؤال وتصحيح دفعات) */
    attemptsForQuiz: function (quizId) {
      if (LIVE && !DEMO_ONLY) {
        return select("quiz_attempts", { quiz_id: "eq." + quizId, order: "created_at.desc" }).then(function (r) { return r || []; });
      }
      return Promise.resolve((demo.db.attempts || []).filter(function (a) { return a.quiz_id === quizId; }));
    },
    /* محاولات الطالب في امتحان واحد — للطالب (حد المحاولات) */
    myAttemptsFor: function (quizId) {
      if (LIVE && !DEMO_ONLY) {
        return select("quiz_attempts", { quiz_id: "eq." + quizId, order: "created_at.desc" }).then(function (r) { return r || []; });
      }
      var st = demo.session && demo.session.student_id;
      return Promise.resolve((demo.db.attempts || []).filter(function (a) {
        return a.quiz_id === quizId && a.student_id === st;
      }).sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); }));
    },
    /* كل امتحانات المنصة — لتقارير المدرس */
    listAllQuizzes: function () {
      if (LIVE && !DEMO_ONLY) return select("quizzes", { order: "created_at.desc" }).then(function (r) { return r || []; });
      demoLoadQuiet();
      return Promise.resolve(demo.db.quizzes || []);
    },

    /* --- الواجب --- */
    listHomework: function (owner) {
      var col = owner && owner.kind === "unit" ? "unit_id" : "lesson_id";
      if (LIVE && !DEMO_ONLY) {
        var p = { order: "due_at.asc" };
        p[col] = "eq." + owner.id;
        return select("homework", p).then(function (r) { return r || []; });
      }
      demoLoadQuiet();
      if (!Array.isArray(demo.db.homework)) demo.db.homework = [];
      return Promise.resolve(demo.db.homework.filter(function (h) { return h[col] === owner.id; })
        .sort(function (a, b) { return String(a.due_at).localeCompare(String(b.due_at)); }));
    },
    /* واجب الطالب: كل الواجب المنشور على دروس/وحدات صفه */
    listMyHomework: function () {
      if (LIVE && !DEMO_ONLY) {
        return select("homework", { is_published: "eq.true", order: "due_at.asc" }).then(function (r) { return r || []; });
      }
      demoLoadQuiet();
      var st = demoWho();
      if (st.kind !== "student" && st.kind !== "parent") return Promise.resolve([]);
      var gradeId = st.grade_id;
      var lessons = (demo.db.lessons || []).filter(function (l) {
        var u = (demo.db.units || []).filter(function (x) { return x.id === l.unit_id; })[0];
        return u && u.grade_id === gradeId;
      }).map(function (l) { return l.id; });
      var units = (demo.db.units || []).filter(function (u) { return u.grade_id === gradeId; }).map(function (u) { return u.id; });
      return Promise.resolve((demo.db.homework || []).filter(function (h) {
        if (h.is_published === false) return false;
        return (h.lesson_id && lessons.indexOf(h.lesson_id) > -1) || (h.unit_id && units.indexOf(h.unit_id) > -1);
      }).sort(function (a, b) { return String(a.due_at).localeCompare(String(b.due_at)); }));
    },
    saveHomework: function (row) {
      if (LIVE && !DEMO_ONLY) return insert("homework", row);
      demoLoadQuiet();
      if (!Array.isArray(demo.db.homework)) demo.db.homework = [];
      var r = Object.assign({ id: nid(), is_published: true, created_at: new Date().toISOString() }, row);
      demo.db.homework.push(r);
      demoSave();
      return Promise.resolve(r);
    },
    deleteHomework: function (id) {
      if (LIVE && !DEMO_ONLY) return del("homework", id);
      demo.db.homework = (demo.db.homework || []).filter(function (h) { return h.id !== id; });
      demoSave();
      return Promise.resolve();
    },

    /* --- الشهادات --- */
    listCertificates: function (studentId) {
      if (LIVE && !DEMO_ONLY) {
        var p = { order: "created_at.desc", limit: "60" };
        if (studentId) p.student_id = "eq." + studentId;
        return select("certificates", p).then(function (r) { return r || []; });
      }
      return Promise.resolve((demo.db.certificates || []).filter(function (c) {
        return !studentId || c.student_id === studentId;
      }).slice().sort(function (a, b) {
        return String(b.created_at || "").localeCompare(String(a.created_at || ""));
      }).slice(0, 60));
    },
    saveCertificate: function (row) {
      if (LIVE && !DEMO_ONLY) return insert("certificates", row);
      if (!Array.isArray(demo.db.certificates)) demo.db.certificates = [];
      var r = Object.assign({ id: nid(), created_at: new Date().toISOString() }, row);
      demo.db.certificates.unshift(r);
      demoSave();
      return Promise.resolve(r);
    },
    deleteCertificate: function (id) {
      if (LIVE && !DEMO_ONLY) return del("certificates", id);
      demo.db.certificates = (demo.db.certificates || []).filter(function (c) { return c.id !== id; });
      demoSave();
      return Promise.resolve();
    },

    /* أسئلة مذكرة الوحدة للطالب: نص السؤال بس، من غير إجابات */
    publicUnitSources: function (unitId) {
      if (LIVE && !DEMO_ONLY) {
        return rpc("get_unit_sources", { p_unit_id: unitId }).catch(function (e) {
          var msg = String((e && e.message) || "") + " " + String((e && e.data && e.data.message) || "");
          if (/could not find the function|PGRST202|does not exist|find the function/i.test(msg)) return [];
          throw e;
        });
      }
      return Promise.resolve((demo.db.sources || [])
        .filter(function (x) { return x.unit_id === unitId && x.is_published && Array.isArray(x.questions) && x.questions.length; })
        .map(function (x) {
          return {
            id: x.id, title: x.title, page_count: x.page_count || null,
            questions: x.questions.map(function (q) { return { text: q.text }; })
          };
        }));
    },

    /* --- التخزين --- */
    create: function (table, row) { return (LIVE && !DEMO_ONLY) ? insert(table, row) : demoInsert(table, row); },
    update: function (table, id, row) { return (LIVE && !DEMO_ONLY) ? patch(table, id, row) : demoPatch(table, id, row); },
    remove: function (table, id) { return (LIVE && !DEMO_ONLY) ? del(table, id) : demoDelete(table, id); },
    upload: function (file, folder, bucket) {
      if (!LIVE || DEMO_ONLY) return Promise.reject(new Error("رفع الملفات بيشتغل بعد ربط Supabase"));
      return uploadFile(file, folder, bucket);
    },
    deleteStorage: deleteStorage,
    publicUrl: publicUrl,

    fileUrl: function (path, bucket) {
      var p = String(path || "");
      var bk = bucket || BUCKET;
      if (!p) return Promise.resolve("");
      if (p.indexOf("assets/") === 0) return Promise.resolve(p);
      if (/^https?:/i.test(p)) return Promise.resolve(p);
      if (p.indexOf("demo:") === 0) return Promise.resolve("");
      if (!LIVE || DEMO_ONLY || !PRIVATE_FILES) return Promise.resolve(publicUrl(p, bk));
      return ensureToken().then(function (token) {
        return fetchJSON(BASE + "/storage/v1/object/sign/" + bk + "/" + storagePath(p), {
          method: "POST",
          headers: { apikey: ANON, Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ expiresIn: 900 })
        });
      }).then(function (r) {
        if (!r || !r.signedURL) throw new Error("تعذّر تجهيز رابط الملف");
        return BASE + "/storage/v1" + r.signedURL;
      });
    },

    /* ================= المرحلة ٣ =================
       بنك الأسئلة · سجل التغييرات · المدرس المساعد · النسخ الاحتياطي */

    /* كل سؤال بيتحفظ في البنك تلقائي مع أي امتحان، وكمان لما المدرس
       يستخدم بنك أسئلة قديم. لو جدول البنك لسه مش موجود (الترقية ما
       اتشغلتش)، الحفظ بيفشل بهدوء والامتحان بيتحفظ عادي. */
    bankSave: function (rows, meta) {
      var m = meta || {};
      var list = (rows || []).filter(function (r) { return r && r.question_text; }).map(function (r) {
        var k = String(r.kind || r.type || "mcq").toLowerCase();
        if (k === "truefalse" || k === "tf") k = "tf";
        else if (k === "essay" || k === "short" || k === "long") k = "essay";
        else if (k === "diagram" || k === "figure") k = "diagram";
        else k = "mcq";
        return {
          grade_id: m.grade_id || r.grade_id || null,
          lesson_id: m.lesson_id || r.lesson_id || null,
          kind: k,
          question_text: String(r.question_text || "").slice(0, 2000),
          options: Array.isArray(r.options) ? r.options : [],
          correct_index: Number(r.correct_index) || 0,
          model_answer: r.model_answer || null,
          keywords: Array.isArray(r.keywords) ? r.keywords : [],
          requirements: Array.isArray(r.requirements) ? r.requirements : [],
          figure_path: r.figure_path || null,
          figure_caption: r.figure_caption || null,
          source: m.source || r.source || "manual",
          source_title: m.source_title || r.source_title || null
        };
      });
      if (!list.length) return Promise.resolve(0);
      var seen = {}, uniq = [];
      list.forEach(function (r) {
        var key = qNorm(r.question_text);
        if (seen[key]) return;
        seen[key] = 1; uniq.push(r);
      });
      if (LIVE && !DEMO_ONLY) {
        var p = { select: "question_text", limit: "1000" };
        if (m.lesson_id) p.lesson_id = "eq." + m.lesson_id;
        else if (m.grade_id) p.grade_id = "eq." + m.grade_id;
        return select("question_bank", p).catch(function () { return []; }).then(function (have) {
          var known = {};
          (have || []).forEach(function (x) { known[qNorm(x.question_text)] = 1; });
          var fresh = uniq.filter(function (r) { return !known[qNorm(r.question_text)]; });
          if (!fresh.length) return 0;
          return rest("/question_bank", { method: "POST", body: fresh, prefer: "return=minimal" })
            .then(function () { return fresh.length; })
            .catch(function () { return 0; });
        });
      }
      demoLoadQuiet();
      var n = 0;
      uniq.forEach(function (r) {
        var dup = demo.db.bank.some(function (x) { return qNorm(x.question_text) === qNorm(r.question_text); });
        if (dup) return;
        demo.db.bank.push(Object.assign({ id: nid(), created_at: new Date().toISOString(), used_count: 0 }, r));
        n++;
      });
      demoSave();
      return Promise.resolve(n);
    },

    bankList: function (f) {
      var o = f || {};
      if (LIVE && !DEMO_ONLY) {
        var p = { order: "created_at.desc", limit: String(o.limit || 200) };
        if (o.grade_id) p.grade_id = "eq." + o.grade_id;
        if (o.lesson_id) p.lesson_id = "eq." + o.lesson_id;
        if (o.kind) p.kind = "eq." + o.kind;
        if (o.q) p.question_text = "ilike.*" + String(o.q).replace(/[*,()]/g, " ") + "*";
        return select("question_bank", p).then(function (r) { return r || []; });
      }
      demoLoadQuiet();
      var rows = demo.db.bank.slice();
      if (o.grade_id) rows = rows.filter(function (x) { return x.grade_id === o.grade_id; });
      if (o.lesson_id) rows = rows.filter(function (x) { return x.lesson_id === o.lesson_id; });
      if (o.kind) rows = rows.filter(function (x) { return x.kind === o.kind; });
      if (o.q) {
        var q = qNorm(o.q);
        rows = rows.filter(function (x) { return qNorm(x.question_text).indexOf(q) >= 0; });
      }
      rows.sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
      return Promise.resolve(rows.slice(0, o.limit || 200));
    },

    bankDelete: function (id) {
      if (LIVE && !DEMO_ONLY) return del("question_bank", id);
      demoLoadQuiet();
      demo.db.bank = demo.db.bank.filter(function (x) { return x.id !== id; });
      demoSave();
      return Promise.resolve();
    },

    /* عدّاد الاستخدام: عشان المدرس يعرف الأسئلة اللي اتستخدمت فعلاً */
    bankUsed: function (ids) {
      var list = (ids || []).filter(Boolean);
      if (!list.length) return Promise.resolve();
      if (LIVE && !DEMO_ONLY) {
        return rpc("bank_mark_used", { p_ids: list }).catch(function () { return null; });
      }
      demoLoadQuiet();
      demo.db.bank.forEach(function (x) {
        if (list.indexOf(x.id) >= 0) x.used_count = (x.used_count || 0) + 1;
      });
      demoSave();
      return Promise.resolve();
    },

    /* --- سجل التغييرات --- */
    auditList: function (f) {
      var o = f || {};
      if (LIVE && !DEMO_ONLY) {
        var p = { order: "at.desc", limit: String(o.limit || 200) };
        if (o.table) p.table_name = "eq." + o.table;
        if (o.action) p.action = "eq." + o.action;
        return select("audit_log", p).then(function (r) { return r || []; });
      }
      demoLoadQuiet();
      var rows = demo.db.audit.slice().sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
      if (o.table) rows = rows.filter(function (x) { return x.table_name === o.table; });
      if (o.action) rows = rows.filter(function (x) { return x.action === o.action; });
      if (o.q) {
        var q = qNorm(o.q);
        rows = rows.filter(function (x) { return qNorm(x.summary || "").indexOf(q) >= 0 || qNorm(x.actor || "").indexOf(q) >= 0; });
      }
      return Promise.resolve(rows.slice(0, o.limit || 200));
    },
    /* تسجيل حدث من المتصفح (للحاجات اللي مش ليها تريجر: زي تصحيح درجة) */
    auditNote: function (action, table, rowId, summary) {
      var row = {
        actor: (session && session.user && session.user.email) || "teacher",
        action: action || "note", table_name: table || "-",
        row_id: rowId || null, summary: String(summary || "").slice(0, 300)
      };
      if (LIVE && !DEMO_ONLY) {
        return rest("/audit_log", { method: "POST", body: row, prefer: "return=minimal" }).catch(function () { return null; });
      }
      demoLoadQuiet();
      demo.db.audit.unshift(Object.assign({ id: "au" + Date.now() + Math.floor(Math.random() * 1000), at: new Date().toISOString() }, row));
      demoSave();
      return Promise.resolve();
    },

    /* --- المدرس المساعد --- */
    assistants: function () {
      if (LIVE && !DEMO_ONLY) {
        return select("teacher_assistants", { order: "created_at.asc" }).catch(function () { return []; });
      }
      demoLoadQuiet();
      return Promise.resolve(demo.db.assistants.slice());
    },
    addAssistant: function (email, role, note) {
      var row = { email: String(email || "").trim().toLowerCase(), role: role === "viewer" ? "viewer" : "assistant", note: note || null };
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email)) return Promise.reject(new Error("إيميل مش صحيح"));
      if (LIVE && !DEMO_ONLY) {
        return rest("/teacher_assistants?on_conflict=email", {
          method: "POST", body: row, prefer: "resolution=merge-duplicates,return=minimal"
        });
      }
      demoLoadQuiet();
      demo.db.assistants = demo.db.assistants.filter(function (x) { return x.email !== row.email; });
      demo.db.assistants.push(Object.assign({ created_at: new Date().toISOString() }, row));
      demoSave();
      return Promise.resolve(row);
    },
    removeAssistant: function (email) {
      var e = String(email || "").trim().toLowerCase();
      if (LIVE && !DEMO_ONLY) {
        return rest("/teacher_assistants?email=eq." + encodeURIComponent(e), { method: "DELETE" });
      }
      demoLoadQuiet();
      demo.db.assistants = demo.db.assistants.filter(function (x) { return x.email !== e; });
      demoSave();
      return Promise.resolve();
    },
    /* مين اللي داخل: المالك ولا مساعد (لو الدور viewer يبقى قراءة بس) */
    myRole: function () {
      if (!LIVE || DEMO_ONLY) return Promise.resolve("owner");
      return rpc("is_owner").then(function (v) {
        if (v === true) return "owner";
        return rpc("is_viewer").then(function (w) { return w === true ? "viewer" : "assistant"; })
          .catch(function () { return "assistant"; });
      }).catch(function () { return "owner"; });
    },

    /* --- النسخ الاحتياطي: تنزيل كل البيانات في ملف JSON ---
       الأسماء دي هي أسماء الجداول الحقيقية في قاعدة البيانات (بالترتيب
       الصح للاسترجاع: الأب قبل الابن عشان المفاتيح الأجنبية). */
    BACKUP_TABLES: ["stages", "grades", "units", "lessons", "lesson_files", "quizzes", "questions",
      "students", "lesson_views", "quiz_attempts", "subscription_requests", "grade_messages",
      "grade_materials", "homework", "lesson_sources", "question_bank", "certificates", "site_settings"],
    /* اسم الجدول الحقيقي ← اسمه في قاعدة المعاينة (اللي على الجهاز) */
    BACKUP_DEMO: {
      lesson_files: "files", lesson_views: "views", quiz_attempts: "attempts",
      subscription_requests: "requests", grade_messages: "messages",
      grade_materials: "materials", lesson_sources: "sources", site_settings: "settings"
    },
    backupExport: function (onProgress) {
      var self = this;
      var out = { format: "edu-backup-1", at: new Date().toISOString(), tables: {} };
      if (!LIVE || DEMO_ONLY) {
        demoLoadQuiet();
        self.BACKUP_TABLES.forEach(function (t) {
          var key = self.BACKUP_DEMO[t] || t;
          out.tables[t] = (key === "settings" ? [demo.db.settings || {}] : (demo.db[key] || [])).slice();
        });
        return Promise.resolve(out);
      }
      var chain = Promise.resolve();
      self.BACKUP_TABLES.forEach(function (t) {
        chain = chain.then(function () {
          if (onProgress) onProgress(t);
          var all = [], page = 0;
          function grab() {
            return rest("/" + t + "?select=*&limit=1000&offset=" + (page * 1000), { headers: { "Range-Unit": "items", Range: (page * 1000) + "-" + (page * 1000 + 999) } })
              .then(function (rows) {
                rows = rows || [];
                all = all.concat(rows);
                if (rows.length < 1000 || page >= 30) return;
                page++;
                return grab();
              });
          }
          return grab().then(function () { out.tables[t] = all; }).catch(function () { out.tables[t] = null; });
        });
      });
      return chain.then(function () { return out; });
    },

    /* الاسترجاع: بيضيف الناقص بس (لو الصف موجود بنفس الـid مبيتغيّرش)،
       يعني مستحيل يمسح أو يكتب فوق بيانات حالية. */
    backupImport: function (data, onProgress) {
      var self = this;
      var src = (data && data.tables) || {};
      var report = { added: 0, skipped: 0, failed: [] };
      var order = self.BACKUP_TABLES.filter(function (t) { return t !== "site_settings"; });
      /* site_settings صف واحد (id = 1) ومش بيتضاف بالـinsert العادي */

      if (!LIVE || DEMO_ONLY) {
        demoLoadQuiet();
        order.forEach(function (t) {
          var key = self.BACKUP_DEMO[t] || t;
          if (key === "settings") { report.skipped += 1; return; }   /* الإعدادات مش بتترجع تلقائي */
          if (!Array.isArray(demo.db[key])) demo.db[key] = [];
          (src[t] || []).forEach(function (row) {
            var has = demo.db[key].some(function (x) { return x.id === row.id; });
            if (has) { report.skipped++; return; }
            demo.db[key].push(row); report.added++;
          });
        });
        demoSave();
        return Promise.resolve(report);
      }
      var chain = Promise.resolve();
      order.forEach(function (t) {
        var rows = src[t];
        if (!Array.isArray(rows) || !rows.length) return;
        chain = chain.then(function () {
          if (onProgress) onProgress(t);
          var i = 0;
          function batch() {
            var slice = rows.slice(i, i + 200);
            if (!slice.length) return Promise.resolve();
            i += 200;
            return rest("/" + t, { method: "POST", body: slice, prefer: "resolution=ignore-duplicates,return=minimal" })
              .then(function () { report.added += slice.length; return batch(); })
              .catch(function (e) {
                report.failed.push(t + ": " + String((e && e.message) || e).slice(0, 120));
                return batch();
              });
          }
          return batch();
        });
      });
      return chain.then(function () { return report; });
    },

    countLessons: function () {
      if (LIVE && !DEMO_ONLY) return select("lessons", { select: "id" }).then(function (r) { return r.length; }).catch(function () { return 0; });
      return Promise.resolve(demo.db.lessons.length);
    }
  };

  demoLoad();

  /* ---------------- تطبيق الموبايل (PWA) ----------------
     تسجيل الـService Worker على طول، عشان المتصفح يعرض
     «إضافة إلى الشاشة الرئيسية» من غير ما حد يشغّل الإشعارات. */
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }

  /* ---------------- المظهر: اللون + الوضع الليلي ---------------- */
  var THEMES = ["teal", "blue", "purple", "maroon", "orange", "turquoise"];
  function applyTheme(s) {
    s = s || {};
    var color = THEMES.indexOf(s.theme_color) >= 0 ? s.theme_color : "teal";
    var mode = s.theme_mode === "dark" ? "dark" : "light";
    var d = document.documentElement;
    d.setAttribute("data-theme", color);
    d.setAttribute("data-mode", mode);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", mode === "dark" ? "#0b1220" : "#f4f8f7");
    try {
      var prev = JSON.parse(localStorage.getItem("edu_theme") || "{}");
      prev.color = color; prev.mode = mode;
      localStorage.setItem("edu_theme", JSON.stringify(prev));
    } catch (e) {}
  }

  /* ---------------- خلفية الصفحات ---------------- */
  function applyBackground(s) {
    s = s || {};
    var d = document.documentElement;
    var a = s.bg_opacity != null ? Number(s.bg_opacity) : 45;
    if (!isFinite(a)) a = 45;
    a = Math.max(0, Math.min(100, a)) / 100;
    d.style.setProperty("--bg-alpha", String(a));
    var lightUrl = s.bg_path ? publicUrl(s.bg_path) : "";
    var darkUrl = s.bg_path_dark ? publicUrl(s.bg_path_dark) : "";
    var isDark = (s.theme_mode === "dark") || d.getAttribute("data-mode") === "dark";
    var url = isDark ? darkUrl : lightUrl;   /* الوضع الليلي ميفضلش يستخدم صورة الفاتح */
    if (url) d.style.setProperty("--bg-image", 'url("' + url + '")');
    else d.style.removeProperty("--bg-image");
    try {
      var prev = JSON.parse(localStorage.getItem("edu_theme") || "{}");
      prev.bg = lightUrl; prev.bgDark = darkUrl; prev.bgA = a;
      localStorage.setItem("edu_theme", JSON.stringify(prev));
    } catch (e) {}
  }

  /* تحويل التطبيق لوضع المعاينة وقت التشغيل (لو السيرفر مش رادّ) */
  function forceDemo() {
    DEMO_ONLY = true;
    if (window.EDU) window.EDU.LIVE = false;
  }

  window.EDU = {
    CFG: CFG,
    LIVE: LIVE,
    PRIVATE_FILES: PRIVATE_FILES,
    BUCKET: BUCKET,
    BUCKET_BOOKS: BUCKET_BOOKS,
    isBookKind: isBookKind,
    API: API,
    esc: esc,
    toast: toast,
    ytId: ytId,
    fmtSize: fmtSize,
    normCode: normCode,
    fmtCode: fmtCode,
    publicUrl: publicUrl,
    login: teacherLogin,
    logout: function () { clearSession(); },
    currentUser: function () { return session; },
    hasSession: function () { return !!(session && session.access_token); },
    sortPos: sortPos,
    MATERIAL_KINDS: MATERIAL_KINDS,
    materialKind: materialKind,
    TERMS: TERMS,
    termKey: termKey,
    termOf: termOf,
    termShort: termShort,
    termsIn: termsIn,
    termCount: termCount,
    STUDENT_TYPES: STUDENT_TYPES,
    studentTypeKey: studentTypeKey,
    studentTypeLabel: studentTypeLabel,
    waNorm: waNorm,
    groupViews: groupViews,
    icon: icon,
    qNorm: qNorm,
    qAutoPoints: qAutoPoints,
    qHits: qHits,
    forceDemo: forceDemo,
    applyTheme: applyTheme,
    applyBackground: applyBackground,
    THEMES: THEMES
  };
})();
