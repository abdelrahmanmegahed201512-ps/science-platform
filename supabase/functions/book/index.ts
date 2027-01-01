// =========================================================
//  دالة الحافة: book
//  -----------------------------------------------------
//  استيراد كتاب الوزارة + توليد المذكرات والامتحانات.
//
//    POST /functions/v1/book   { action: "structure", pages, known, term, grade }
//    POST /functions/v1/book   { action: "memo", title, body, grade }
//    POST /functions/v1/book   { action: "exam", title, body, grade }
//
//  المفتاح: GEMINI_API_KEY من أسرار الدالة، أو gemini_api_key من
//  جدول ai_config — ومش بيوصل للمتصفح في أي حالة. للمدرس بس.
// =========================================================

const SB_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite";
const GEMINI = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8" }, CORS)
  });
}

async function sb(path, init, token, service) {
  const key = service ? SERVICE : ANON;
  const opts = Object.assign({}, init || {});
  opts.headers = Object.assign({
    apikey: key,
    Authorization: "Bearer " + (token || key),
    "Content-Type": "application/json"
  }, opts.headers || {});
  const res = await fetch(SB_URL + path, opts);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!res.ok) throw new Error((data && data.message) || ("HTTP " + res.status));
  return data;
}

async function getKey() {
  const env = (Deno.env.get("GEMINI_API_KEY") ?? "").trim();
  if (env) return env;
  try {
    const rows = await sb("/rest/v1/ai_config?key=eq.gemini_api_key&select=value", {}, null, true);
    return rows && rows[0] ? String(rows[0].value || "").trim() : "";
  } catch (e) {
    return "";
  }
}

async function isTeacher(token) {
  try {
    const r = await sb("/rest/v1/rpc/is_teacher", { method: "POST", body: "{}" }, token, false);
    return r === true;
  } catch (e) {
    return false;
  }
}

function parts(text, images) {
  const out = [{ text: text }];
  (images || []).forEach(function (b64) {
    out.push({ inline_data: { mime_type: "image/jpeg", data: b64 } });
  });
  return out;
}

async function gemini(key, prompt, images, opts) {
  const o = opts || {};
  const body = {
    contents: [{ role: "user", parts: parts(prompt, images) }],
    generationConfig: {
      temperature: o.temperature != null ? o.temperature : 0.2,
      maxOutputTokens: o.maxTokens || 4096,
      responseMimeType: "application/json"
    }
  };
  const res = await fetch(GEMINI + "?key=" + encodeURIComponent(key), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(function () { return null; });
  if (!res.ok) {
    const msg = (data && data.error && data.error.message) || ("Gemini " + res.status);
    throw new Error(msg);
  }
  const cand = data && data.candidates && data.candidates[0];
  const t = cand && cand.content && cand.content.parts
    ? cand.content.parts.map(function (p) { return p.text || ""; }).join("")
    : "";
  if (!t) throw new Error("الذكاء الاصطناعي رجّع رد فاضي");
  let parsed = null;
  try { parsed = JSON.parse(t); } catch (e) {
    const m = t.match(/\{[\s\S]*\}/);
    if (m) { try { parsed = JSON.parse(m[0]); } catch (e2) { parsed = null; } }
  }
  if (!parsed) throw new Error("رد الذكاء الاصطناعي مش JSON صالح");
  return parsed;
}

/* ---------------- استخراج الشجرة ---------------- */
async function structure(key, body) {
  const pages = body.pages || [];
  const texts = pages.filter(function (p) { return p.text; })
    .map(function (p) { return "— صفحة " + p.n + " —\n" + p.text; }).join("\n\n");
  const images = pages.filter(function (p) { return p.image; }).map(function (p) { return p.image; });
  const pageNums = pages.map(function (p) { return p.n; }).join(", ");

  const known = (body.known || []).map(function (c) {
    return { title: c.title, page: c.page, lessons: (c.lessons || []).map(function (l) { return l.title; }) };
  });

  const prompt = [
    "إنت بتستخرج بنية كتاب مدرسي مصري من صفحاته.",
    "الكتاب: " + (body.book_title || "") + " — " + (body.grade || "") + " — " + (body.term === "term2" ? "الفصل الدراسي الثاني" : "الفصل الدراسي الأول") + ".",
    "الصفحات اللي في النداء: " + pageNums + ".",
    "لو فيه صورة صفحة مرفقة، اقرا عنوان الفصل وأرقام الدروس منها (زي «١-١»).",
    known.length ? "الفصول اللي اتلقيت قبل كده: " + JSON.stringify(known) : "",
    "رجّع JSON بالشكل ده بس:",
    '{"chapters":[{"title":"اسم الفصل","page":6,"page_to":25,"lessons":[{"number":"١-١","title":"عنوان الدرس","page":7}]}]}',
    "قواعد: عنوان الفصل زي ما هو في الكتاب من غير كلمة «الفصل الأول» في البداية. رقم الدرس زي ما هو مكتوب. متخترعش فصول أو دروس مش موجودة في الصفحات دي. لو الصفحة دي مش فيها بداية فصل أو درس، رجّع chapters فاضية."
  ].filter(Boolean).join("\n");

  const out = await gemini(key, prompt, images, { temperature: 0.1, maxTokens: 4096 });
  const chapters = Array.isArray(out.chapters) ? out.chapters : [];
  return chapters.map(function (c) {
    return {
      title: String(c.title || "").trim(),
      page: c.page || null,
      page_to: c.page_to || null,
      lessons: (c.lessons || []).map(function (l) {
        return { number: String(l.number || "").trim(), title: String(l.title || "").trim(), page: l.page || null };
      }).filter(function (l) { return l.title; })
    };
  }).filter(function (c) { return c.title; });
}

/* ---------------- مذكرة / امتحان من نص الدرس ---------------- */
async function memo(key, body) {
  const prompt = [
    "إنت مدرس علوم مصري. اكتب مذكرة شرح مختصرة للدرس ده لطلبة " + (body.grade || "المرحلة الابتدائية") + ".",
    "الدرس: " + (body.title || ""),
    "نص الدرس من الكتاب:",
    String(body.body || "").slice(0, 12000),
    'رجّع JSON: {"memo":"المذكرة بالعربي مقسمة نقاط، من غير رموز ماركداون"}'
  ].join("\n");
  const out = await gemini(key, prompt, null, { temperature: 0.5, maxTokens: 2500 });
  return { memo: String(out.memo || "").trim() };
}

async function exam(key, body) {
  const prompt = [
    "إنت مدرس علوم مصري. اعمل امتحان قصير (٥ أسئلة اختيار من متعدد) من نص الدرس ده بالظبط، مناسب لمستوى " + (body.grade || "المرحلة الابتدائية") + ".",
    "الدرس: " + (body.title || ""),
    "نص الدرس:",
    String(body.body || "").slice(0, 12000),
    'رجّع JSON: {"title":"عنوان الامتحان","questions":[{"text":"نص السؤال","options":["أ","ب","ج","د"],"answer":"الإجابة الصح بالنص زي ما هي في options"}]}',
    "كل سؤال لازم إجابته تكون من النص، ومتكررش نفس السؤال."
  ].join("\n");
  const out = await gemini(key, prompt, null, { temperature: 0.4, maxTokens: 3000 });
  const questions = (out.questions || []).map(function (q) {
    return {
      text: String(q.text || "").trim(),
      options: (q.options || []).map(function (o) { return String(o).trim(); }).slice(0, 4),
      answer: String(q.answer || "").trim()
    };
  }).filter(function (q) { return q.text && q.options.length >= 2; });
  return { title: String(out.title || "").trim(), questions: questions };
}

/* ---------------- الدالة ---------------- */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);

  const auth = req.headers.get("authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  const teacher = await isTeacher(token);
  if (!teacher) return json({ ok: false, error: "للمدرس بس" }, 403);

  const key = await getKey();
  if (!key) return json({ ok: false, error: "مفتاح Gemini مش متسجل — ضيفه من إعدادات المنصة" }, 400);

  let body = {};
  try { body = await req.json(); } catch (e) { body = {}; }
  const action = String(body.action || "structure");

  try {
    if (action === "structure") {
      return json({ ok: true, chapters: await structure(key, body) });
    }
    if (action === "memo") {
      return json(Object.assign({ ok: true }, await memo(key, body)));
    }
    if (action === "exam") {
      return json(Object.assign({ ok: true }, await exam(key, body)));
    }
    return json({ ok: false, error: "action غير معروف" }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e && e.message) || e) }, 500);
  }
});
