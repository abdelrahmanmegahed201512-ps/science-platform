/* =========================================================
   ملف الرجوع — استخدمه لو حصلت أي مشكلة في الأوفلاين
   ---------------------------------------------------------
   خطوة واحدة: غيّر اسم الملف ده لـ sw.js وارفعه مكان القديم.
   المتصفح هيسحب النسخة الجديدة، ويمسح كاش الأوفلاين، ونرجع
   بالظبط لسلوك الموقع القديم (شغال أونلاين بس).
   ========================================================= */
/* =========================================================
   Service Worker — إشعارات الموبايل
   ---------------------------------------------------------
   بيستقبل الإشعار من دالة الحافة push ويعرضه، ولما المستخدم
   يدوس عليه بيفتح المنصة على الصفحة اللي تخصه.
   ========================================================= */

var SHELL_CACHE = "edu-shell-v1";

self.addEventListener("install", function (event) {
  self.skipWaiting();
  event.waitUntil(cacheShell());
});

/* بنحفظ صفحة البداية بس، عشان لو النت قطع وقت الفتح
   تفتح على صفحة بسيطة بدل شاشة الخطأ. أي حاجة تانية
   بتيجي من الشبكة زي ما هي (مفيش كاش للجافاسكريبت). */
function cacheShell() {
  try {
    return caches.open(SHELL_CACHE).then(function (c) {
      return c.addAll(["./index.html", "./admin.html"]).catch(function () {});
    }).catch(function () {});
  } catch (e) {
    return Promise.resolve();
  }
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(function () {
        var page = /admin\.html/.test(url.pathname) ? "./admin.html" : "./index.html";
        return caches.match(page).then(function (r) { return r || Response.error(); });
      })
    );
  }
});

self.addEventListener("activate", function (event) {
  /* الرجوع: امسح كاش الأوفلاين (shell/media v2) وبس */
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k.indexOf("edu-shell-") === 0 || k.indexOf("edu-media-") === 0;
      }).map(function (k) { return caches.delete(k); }));
    }).catch(function () {}).then(function () { return self.clients.claim(); })
  );
});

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
