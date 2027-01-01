// =========================================================
//  دالة الحافة: push
//  -----------------------------------------------------
//  بتبعت الإشعارات اللي في الجدول على الموبايل (Web Push)،
//  وبتولّد مفاتيح VAPID وتخزنها في ai_config.
//
//  الأسرار المطلوبة (Supabase ← Edge Functions ← Secrets):
//    VAPID_SUBJECT        mailto:ايميلك  (اختياري)
//    PUSH_DISPATCH_SECRET أي نص طويل عشوائي — بيتحط في الـWebhook
//  ومش محتاج تحط VAPID_PRIVATE_KEY بإيدك: الدالة بتولّده وتخزنه.
//
//  الاستخدام:
//    POST /functions/v1/push   { "action": "keys" }          ← المدرس: توليد المفاتيح
//    POST /functions/v1/push   { "action": "status" }        ← المدرس: حالة الإشعارات
//    POST /functions/v1/push   { "action": "test" }          ← المدرس: إشعار تجريبي
//    POST /functions/v1/push   { "action": "dispatch" }      ← الـWebhook (بسكرت)
//    POST /functions/v1/push   { "action": "dispatch-mine" } ← المستخدم لنفسه
// =========================================================

import webpush from "npm:web-push@3.6.7";

const SB_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const DISPATCH_SECRET = Deno.env.get("PUSH_DISPATCH_SECRET") ?? "";
const DAY_MS = 86400000;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-push-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8" }, CORS)
  });
}

/* ---------------- الوصول لـSupabase ---------------- */
async function sb(path, init, token) {
  const opts = Object.assign({}, init || {});
  opts.headers = Object.assign({
    apikey: SERVICE_KEY,
    Authorization: "Bearer " + (token || SERVICE_KEY),
    "Content-Type": "application/json"
  }, opts.headers || {});
  const res = await fetch(SB_URL + "/rest/v1" + path, opts);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!res.ok) {
    const msg = data && data.message ? data.message : String(data || res.status);
    throw new Error("supabase " + res.status + ": " + msg);
  }
  return data;
}

async function getConfig(key) {
  const rows = await sb("/ai_config?select=value&key=eq." + encodeURIComponent(key));
  return rows && rows[0] ? rows[0].value : null;
}

async function setConfig(key, value) {
  await sb("/ai_config?on_conflict=key", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([{ key: key, value: value }])
  });
}

/* ---------------- مين اللي بينادي ---------------- */
async function whoIs(token) {
  if (!token) return { kind: "anon" };
  try {
    const res = await fetch(SB_URL + "/rest/v1/rpc/whoami", {
      method: "POST",
      headers: { apikey: SERVICE_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: "{}"
    });
    if (!res.ok) return { kind: "anon" };
    return await res.json();
  } catch (e) {
    return { kind: "anon" };
  }
}

async function isTeacher(token) {
  if (!token) return false;
  try {
    const res = await fetch(SB_URL + "/rest/v1/rpc/is_teacher", {
      method: "POST",
      headers: { apikey: SERVICE_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: "{}"
    });
    if (!res.ok) return false;
    return (await res.json()) === true;
  } catch (e) {
    return false;
  }
}

/* ---------------- مفاتيح VAPID ---------------- */
function vapidSubject(subject) {
  return /^mailto:|^https:/.test(subject || "") ? subject : "mailto:admin@example.com";
}

/* بترجع المفاتيح المخزنة، أو null لو لسه ما اتولدتش.
   التوليد بيحصل من زرار المدرس بس، عشان مفيش احتمال إن
   توليدين في نفس اللحظة يبوّظوا الاشتراكات. */
async function loadKeys() {
  const pub = await getConfig("vapid_public_key");
  const priv = await getConfig("vapid_private_key");
  if (!pub || !priv) return null;
  const subject = vapidSubject((await getConfig("vapid_subject")) || Deno.env.get("VAPID_SUBJECT") || "");
  webpush.setVapidDetails(subject, pub, priv);
  return { publicKey: pub, privateKey: priv };
}

async function ensureKeys() {
  let pub = await getConfig("vapid_public_key");
  let priv = await getConfig("vapid_private_key");
  if (!pub || !priv) {
    const keys = webpush.generateVAPIDKeys();
    await setConfig("vapid_public_key", keys.publicKey);
    await setConfig("vapid_private_key", keys.privateKey);
    pub = keys.publicKey;
    priv = keys.privateKey;
  }
  let subject = (await getConfig("vapid_subject")) || Deno.env.get("VAPID_SUBJECT") || "";
  if (!/^mailto:|^https:/.test(subject)) subject = "mailto:admin@example.com";
  webpush.setVapidDetails(subject, pub, priv);
  return { publicKey: pub, privateKey: priv };
}

/* ---------------- الإرسال ---------------- */
async function subsFor(n) {
  const q = n.user_id
    ? "/push_subscriptions?select=id,endpoint,p256dh,auth&user_id=eq." + encodeURIComponent(n.user_id)
    : "/push_subscriptions?select=id,endpoint,p256dh,auth&audience=eq.teacher";
  return (await sb(q)) || [];
}

function payloadFor(n) {
  return JSON.stringify({
    title: n.title || "منصة التميز في العلوم",
    body: n.body || "",
    link: n.link || "/",
    tag: n.id,
    kind: n.kind || ""
  });
}

async function sendTo(subs, notification) {
  const body = payloadFor(notification);
  let sent = 0;
  let retryable = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        body,
        { TTL: 3600 }
      );
      sent++;
      await sb("/push_subscriptions?id=eq." + encodeURIComponent(s.id), {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ last_ok_at: new Date().toISOString(), fail_count: 0 })
      });
    } catch (err) {
      const code = err && (err.statusCode || err.status);
      if (code === 404 || code === 410) {
        // الجهاز لغى الاشتراك أو المتصفح اتغير — نشيله
        await sb("/push_subscriptions?id=eq." + encodeURIComponent(s.id), { method: "DELETE" });
      } else {
        retryable++;
      }
    }
  }
  return { sent: sent, retryable: retryable };
}

async function deliver(rows) {
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const n of rows) {
    let subs = [];
    try { subs = await subsFor(n); } catch (e) { subs = []; }
    if (!subs.length) {
      // مفيش أجهزة مشتركة — بنعلّمه عشان ميتكررش كل دقيقة
      skipped++;
    } else {
      const r = await sendTo(subs, n);
      sent += r.sent;
      if (r.retryable && !r.sent) { failed++; continue; }
    }
    await sb("/notifications?id=eq." + encodeURIComponent(n.id), {
      method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ push_sent_at: new Date().toISOString() })
    });
  }

  return { ok: true, notifications: rows.length, sent: sent, failed: failed, skipped: skipped };
}

const NOTIF_COLS = "id,user_id,title,body,link,kind,created_at";

async function dispatchAll(limit, onlyId) {
  const keys = await loadKeys();
  if (!keys) {
    return { ok: false, error: "مفاتيح الإشعارات لسه مش متولدة — المدرس يدوس «تشغيل إشعارات الموبايل»" };
  }
  const since = new Date(Date.now() - DAY_MS).toISOString();
  let q = "/notifications?select=" + NOTIF_COLS + "&push_sent_at=is.null" +
    "&created_at=gte." + encodeURIComponent(since) +
    "&order=created_at.asc&limit=" + (limit || 40);
  if (onlyId) q += "&id=eq." + encodeURIComponent(onlyId);
  return deliver((await sb(q)) || []);
}

async function dispatchMine(token) {
  const keys = await loadKeys();
  if (!keys) return { ok: false, error: "مفاتيح الإشعارات لسه مش متولدة" };
  // بنقرا الإشعارات بصلاحية المستخدم نفسه — RLS بيرجّع إشعاراته هو بس
  const q = "/notifications?select=" + NOTIF_COLS + "&push_sent_at=is.null" +
    "&order=created_at.asc&limit=20";
  return deliver((await sb(q, {}, token)) || []);
}

/* ---------------- الدالة ---------------- */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  if (!SB_URL || !SERVICE_KEY) return json({ ok: false, error: "إعدادات Supabase ناقصة في الدالة" }, 500);

  let body = {};
  try { body = await req.json(); } catch (e) { body = {}; }

  /* الـWebhook بيبعت { type, table, record } من غير action —
     بنعرفهن من الشكل ونعتبرهن dispatch */
  const isWebhook = !body.action && !!(body.type || body.record || body.table);
  const action = isWebhook ? "dispatch" : String(body.action || "status");
  const hookId = body && body.record && body.record.id ? String(body.record.id) : null;
  const auth = req.headers.get("authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  const secret = req.headers.get("x-push-secret") || "";

  try {
    /* الـWebhook: بيتبعت بسكرت، أو بمفتاح service_role */
    if (action === "dispatch") {
      const okSecret = (DISPATCH_SECRET && secret === DISPATCH_SECRET) || (token && token === SERVICE_KEY);
      if (!okSecret) return json({ ok: false, error: "unauthorized" }, 401);
      return json(await dispatchAll(Number(body.limit) || 40, hookId));
    }

    const me = await whoIs(token);
    const teacher = await isTeacher(token);
    if (me.kind === "anon" && !teacher) return json({ ok: false, error: "unauthorized" }, 401);

    if (action === "keys") {
      if (!teacher) return json({ ok: false, error: "للمدرس بس" }, 403);
      const k = await ensureKeys();
      return json({ ok: true, public_key: k.publicKey });
    }

    if (action === "status") {
      if (!teacher) return json({ ok: false, error: "للمدرس بس" }, 403);
      const pub = await getConfig("vapid_public_key");
      const subs = await sb("/push_subscriptions?select=id");
      const pending = await sb("/notifications?select=id&push_sent_at=is.null");
      return json({
        ok: true,
        configured: !!pub,
        public_key: pub || null,
        subscriptions: (subs || []).length,
        pending: (pending || []).length
      });
    }

    if (action === "test") {
      if (!teacher) return json({ ok: false, error: "للمدرس بس" }, 403);
      await ensureKeys();
      const subs = (await sb("/push_subscriptions?select=id,endpoint,p256dh,auth&audience=eq.teacher")) || [];
      if (!subs.length) return json({ ok: false, error: "مفيش جهاز مشترك — دوس «تشغيل إشعارات الموبايل» الأول" });
      const r = await sendTo(subs, {
        id: "test-" + Date.now(),
        title: "منصة التميز في العلوم",
        body: "إشعار تجريبي — إشعارات الموبايل شغالة ✓",
        link: "/admin.html",
        kind: "test"
      });
      return json({ ok: r.sent > 0, sent: r.sent, failed: r.retryable });
    }

    if (action === "dispatch-mine") {
      return json(await dispatchMine(token));
    }

    return json({ ok: false, error: "action غير معروف: " + action }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e && e.message) || e) }, 500);
  }
});
