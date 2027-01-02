/* =========================================================
   Service Worker — إشعارات الموبايل + قراءة أوفلاين للطالب
   ---------------------------------------------------------
   النسخة دي بتضيف كاش محدود للطالب، وبتسيبه زي ما هو لو الكاش
   فشل: أي طلب مش لاقي نسخة محفوظة بيروح للشبكة عادي، ومفيش أي
   اعتراض لطلبات التسليم (POST/PATCH) خالص.

   الرجوع للنسخة القديمة: ارفع ملف sw-rollback.js مكان sw.js
   (أو من اللوحة: إعدادات ← إلغاء الأوفلاين على هذا الجهاز).
   ========================================================= */

var VERSION = "v6";
var SHELL_CACHE = "edu-shell-" + VERSION;   /* صفحة الطالب + ملفاتها */
var MEDIA_CACHE = "edu-media-" + VERSION;   /* ملفات الدروس (PDF) */
var KEEP = [SHELL_CACHE, MEDIA_CACHE];
var SHELL_FILES = [
  "./index.html",
  "./admin.html",
  "./manifest.webmanifest",
  "./assets/core.js",
  "./assets/app.js",
  "./assets/app.css",
  "./assets/config.js",
  "./assets/memo-view.js",
  "./assets/chat.js",
  "./assets/ai-print.js"
];
var MEDIA_MAX_BYTES = 8 * 1024 * 1024;   /* ملف أكبر من كده مش بيتحفظ */
var MEDIA_MAX_ITEMS = 30;                /* أقصى عدد ملفات محفوظة */

self.addEventListener("install", function (event) {
  self.skipWaiting();
  event.waitUntil(cacheShell());
});

/* كل ملف لوحده: ملف ناقص على السيرفر ما يوقفش تثبيت الـSW.
   ولو الكاش كله فشل، بنكمل عادي — الموقع شغال أونلاين زي ما هو. */
function cacheShell() {
  try {
    return caches.open(SHELL_CACHE).then(function (c) {
      return Promise.all(SHELL_FILES.map(function (u) {
        return c.add(new Request(u, { cache: "reload" })).catch(function () {});
      }));
    }).catch(function () {});
  } catch (e) {
    return Promise.resolve();
  }
}

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (KEEP.indexOf(k) < 0) return caches.delete(k);
      }));
    }).catch(function () {}).then(function () { return self.clients.claim(); })
  );
});

function isStatic(url) {
  return /\/assets\//.test(url.pathname) ||
    /\.(js|css|webmanifest|woff2?|png|jpg|jpeg|svg|webp|ico)$/i.test(url.pathname);
}

function isStorage(url) {
  return url.pathname.indexOf("/storage/v1/object/") >= 0;
}

/* نحفظ ملف الدرس لو حجمه معقول ومش فيديو، ونشيل الأقدم لو زاد العدد */
function saveMedia(req, res) {
  try {
    var type = String(res.headers.get("content-type") || "");
    if (/^video\//i.test(type) || /^audio\//i.test(type)) return Promise.resolve();
    var len = Number(res.headers.get("content-length") || 0);
    if (len && len > MEDIA_MAX_BYTES) return Promise.resolve();
    var copy = res.clone();
    return caches.open(MEDIA_CACHE).then(function (c) {
      return c.put(req, copy).then(function () {
        return c.keys().then(function (keys) {
          if (keys.length <= MEDIA_MAX_ITEMS) return;
          keys.sort(function (a, b) { return (a.headers.get("date") || "").localeCompare(b.headers.get("date") || ""); });
          return Promise.all(keys.slice(0, keys.length - MEDIA_MAX_ITEMS).map(function (k) { return c.delete(k); }));
        });
      });
    }).catch(function () {});
  } catch (e) { return Promise.resolve(); }
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;                 /* التسليم والتعديلات: شبكة بس */
  var url;
  try { url = new URL(req.url); } catch (e) { return; }

  /* ملفات الدروس (PDF) — من التخزين: شبكة الأول، ولو النت قطع نستخدم المحفوظ */
  if (isStorage(url)) {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) saveMedia(req, res);
        return res;
      }).catch(function () {
        return caches.match(req).then(function (r) { return r || Response.error(); });
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;   /* باقي المواقع: زي ما هي */

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(function () {
        var page = /admin\.html/.test(url.pathname) ? "./admin.html" : "./index.html";
        return caches.match(page).then(function (r) { return r || Response.error(); });
      })
    );
    return;
  }

  if (!isStatic(url)) return;

  /* ملفات الموقع (جافاسكريبت/ستايل/صور): بنعرض المحفوظ فورًا ونحدّثه في الخلفية.
     أول مرة (مفيش محفوظ) بتروح للشبكة عادي. */
  event.respondWith(
    caches.open(SHELL_CACHE).then(function (c) {
      return c.match(req).then(function (hit) {
        var net = fetch(req).then(function (res) {
          if (res && res.ok) c.put(req, res.clone()).catch(function () {});
          return res;
        }).catch(function () { return hit || Response.error(); });
        return hit || net;
      });
    }).catch(function () { return fetch(req); })
  );
});

/* رسالة من الصفحة: امسح الكاش (زرار «إلغاء الأوفلاين») */
self.addEventListener("message", function (event) {
  var d = event.data || {};
  if (d.type === "clear-offline") {
    event.waitUntil(
      caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (k) { return caches.delete(k); }));
      }).catch(function () {})
    );
  }
});

/* ---------------- الإشعارات (زي الأول) ---------------- */
self.addEventListener("push", function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: "منصة التميز في العلوم", body: event.data ? event.data.text() : "" };
  }

  var title = data.title || "منصة التميز في العلوم";
  var options = {
    body: data.body || "",
    dir: "rtl",
    lang: "ar",
    tag: data.tag || undefined,
    renotify: !!data.tag,
    data: { link: data.link || "/" }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var link = (event.notification.data && event.notification.data.link) || "/";
  var url;
  try {
    url = new URL(link, self.location.origin).href;
  } catch (e) {
    url = self.location.origin + "/";
  }

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c.url.indexOf(self.location.origin) === 0) {
          c.focus();
          if (c.navigate) return c.navigate(url);
          return;
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    })
  );
});
