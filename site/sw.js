/* =========================================================
   Service Worker — إشعارات الموبايل
   ---------------------------------------------------------
   بيستقبل الإشعار من دالة الحافة push ويعرضه، ولما المستخدم
   يدوس عليه بيفتح المنصة على الصفحة اللي تخصه.
   ========================================================= */

self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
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
