// =========================================================
//  دالة الحافة: stamp
//  -----------------------------------------------------
//  بتاخد ملف PDF مرفوع على تخزين المنصة، وبتحفظ منه نسخة موسومة:
//  اسم المنصة والعلامة المائية على كل صفحة، والمحتوى نفسه ما بيتغيّرش.
//  الأصل ما بيتلمسش خالص — النسخة بتتحفظ في مسار جديد وترجع للمدرس.
//
//    POST /functions/v1/stamp  { action:"stamp", path, mark, footer, opacity }
//      path   مسار الـPDF الأصلي في bucket «media» (مثال: pdfs/abc.pdf)
//      mark   صورة PNG (base64) للعلامة المائية — بيترسم منها الشكل الكبير
//      footer صورة PNG (base64) لسطر صغير في آخر الصفحة (اختياري)
//      opacity شفافية العلامة الكبيرة (0.05 – 0.3، الافتراضي 0.09)
//
//  ليه صور مش نص؟ العربي في pdf-lib بيتكتب حروف مقطّعة ومن غير تشكيل،
//  فالمتصفح بيرسم الاسم والعلامة على canvas بخط المنصة (خط عربي سليم)
//  وبيبعتهم صور، والدالة بتحطّهم على الصفحات. النتيجة مضمونة الشكل.
//
//  الرد:
//    { ok:true, path, pages, size }                       ← النسخة اتعملت
//    { ok:false, code:"encrypted"|"too_big"|"no_pdf"|"storage", error } ← الأصل سليم زي ما هو
//
//  المدرس بس. المفتاح هنا (service role) مش بيوصل للمتصفح.
// =========================================================

import { PDFDocument, degrees, rgb } from "npm:pdf-lib@1.17.1";

const SB_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const BUCKET = Deno.env.get("MEDIA_BUCKET") ?? "media";
const MAX_BYTES = 40 * 1024 * 1024;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8" }, CORS)
  });
}

async function isTeacher(token: string) {
  if (!token || !SB_URL) return false;
  try {
    const r = await fetch(SB_URL + "/rest/v1/rpc/is_teacher", {
      method: "POST",
      headers: {
        apikey: ANON,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json"
      },
      body: "{}"
    });
    if (!r.ok) return false;
    return (await r.text()).trim() === "true";
  } catch (_e) {
    return false;
  }
}

function b64ToBytes(b64: string) {
  const clean = String(b64 || "").replace(/^data:[^,]*,/, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function download(path: string) {
  const r = await fetch(SB_URL + "/storage/v1/object/" + BUCKET + "/" + path, {
    headers: { Authorization: "Bearer " + SERVICE, apikey: SERVICE }
  });
  if (!r.ok) return null;
  const buf = new Uint8Array(await r.arrayBuffer());
  return buf;
}

async function upload(path: string, bytes: Uint8Array) {
  const r = await fetch(SB_URL + "/storage/v1/object/" + BUCKET + "/" + path, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + SERVICE,
      apikey: SERVICE,
      "Content-Type": "application/pdf",
      "x-upsert": "true"
    },
    body: bytes as any
  });
  if (!r.ok) {
    const t = await r.text().catch(() => "");
    throw Object.assign(new Error("الرفع على التخزين فشل" + (t ? " — " + t.slice(0, 120) : "")), { code: "storage" });
  }
  return true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);

  const auth = req.headers.get("authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!(await isTeacher(token))) return json({ ok: false, error: "للمدرس بس" }, 403);
  if (!SERVICE) return json({ ok: false, error: "الدالة مش مضبوطة (service role)" }, 500);

  let body: any = {};
  try { body = await req.json(); } catch (_e) { body = {}; }

  const action = String(body.action || "stamp");
  if (action !== "stamp") return json({ ok: false, error: "action غير معروف" }, 400);

  const path = String(body.path || "").trim().replace(/^\/+/, "");
  if (!path) return json({ ok: false, error: "مفيش ملف", code: "no_pdf" }, 400);

  let src: Uint8Array | null = null;
  try {
    src = await download(path);
  } catch (_e) {
    src = null;
  }
  if (!src) return json({ ok: false, code: "storage", error: "مش قادر أقرا الملف الأصلي من التخزين" }, 200);
  if (src.byteLength > MAX_BYTES) {
    return json({ ok: false, code: "too_big", error: "الملف أكبر من ٤٠ ميجا — الوسم بيتم على ملفات أصغر" }, 200);
  }

  let doc: any;
  try {
    doc = await PDFDocument.load(src, { ignoreEncryption: false, updateMetadata: false });
  } catch (e: any) {
    const msg = String((e && e.message) || e);
    const enc = /encrypt/i.test(msg);
    return json({
      ok: false,
      code: enc ? "encrypted" : "no_pdf",
      error: enc
        ? "الملف محمي بكلمة سر أو مشفّر — فك الحماية الأول وبعدها ارفعه تاني"
        : "الملف مش PDF سليم"
    }, 200);
  }

  const pages = doc.getPages();
  if (!pages.length) return json({ ok: false, code: "no_pdf", error: "الملف مفيهوش صفحات" }, 200);

  const opacity = Math.min(0.3, Math.max(0.04, Number(body.opacity) || 0.12));

  let markImg: any = null;
  let footImg: any = null;
  try {
    if (body.mark) markImg = await doc.embedPng(b64ToBytes(body.mark));
  } catch (_e) { markImg = null; }
  try {
    if (body.footer) footImg = await doc.embedPng(b64ToBytes(body.footer));
  } catch (_e) { footImg = null; }
  if (!markImg && !footImg) {
    return json({ ok: false, code: "no_mark", error: "مفيش صورة علامة مائية في الطلب" }, 200);
  }

  pages.forEach((page: any, i: number) => {
    const { width, height } = page.getSize();

    /* العلامة الكبيرة: في نص الصفحة، مايلة، شفافة — مش بتغطي الكلام */
    if (markImg) {
      const w = Math.min(width * 0.62, 420);
      const ratio = markImg.height / markImg.width;
      const h = w * ratio;
      page.drawImage(markImg, {
        x: (width - w) / 2,
        y: (height - h) / 2,
        width: w,
        height: h,
        rotate: degrees(32),
        opacity
      });
    }

    /* سطر صغير في آخر الصفحة: اسم المنصة + رقم الصفحة */
    if (footImg) {
      const w = Math.min(width * 0.42, 240);
      const ratio = footImg.height / footImg.width;
      const h = w * ratio;
      page.drawImage(footImg, {
        x: (width - w) / 2,
        y: Math.max(8, height * 0.028),
        width: w,
        height: h,
        opacity: 0.75
      });
    }

    /* رقم الصفحة بأرقام لاتينية (الخطوط القياسية مبتكتبش عربي) */
    try {
      page.drawText(String(i + 1) + " / " + pages.length, {
        x: width - 54,
        y: Math.max(10, height * 0.03),
        size: 8,
        color: rgb(0.45, 0.5, 0.55),
        opacity: 0.8
      });
    } catch (_e) { /* مش مشكلة */ }
  });

  let out: Uint8Array;
  try {
    out = await doc.save();
  } catch (e: any) {
    return json({ ok: false, code: "save", error: "مش قادر أحفظ النسخة الموسومة: " + String((e && e.message) || e) }, 200);
  }

  const outPath = "branded/" + path.replace(/^.*\//, "").replace(/\.pdf$/i, "") + "-" + Math.random().toString(36).slice(2, 8) + ".pdf";
  try {
    await upload(outPath, out);
  } catch (e: any) {
    return json({ ok: false, code: "storage", error: String((e && e.message) || e) }, 200);
  }

  return json({ ok: true, path: outPath, pages: pages.length, size: out.byteLength });
});
