// =========================================================
//  المساعد الذكي — Supabase Edge Function
//  -----------------------------------------------------
//  الاستخدام:
//    POST /functions/v1/ai      (Authorization: Bearer <جلسة المستخدم>)
//    { action: "ask",  lesson_id, question, history? }   ← طالب
//    { action: "exam", grade, lesson, count, types, difficulty }  ← مدرس
//    { action: "memo", grade, topic, length }                     ← مدرس
//    { action: "status" } | { action: "test" }                    ← مدرس
//
//  المفتاح بيتقري من أسرار الدالة (GEMINI_API_KEY) وبعد كده من
//  جدول ai_config — ومش بيوصل للمتصفح في أي حالة.
// =========================================================

const SB_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite";
const GEMINI = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const SITE = Deno.env.get("PLATFORM_NAME") ?? "منصة التميز في العلوم";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  });
}
function fail(message: string, status = 400, code = "") {
  return json({ ok: false, error: message, code }, status);
}

async function sb(path: string, init: RequestInit & { token?: string; service?: boolean } = {}) {
  const key = init.service ? SERVICE : ANON;
  const headers: Record<string, string> = {
    apikey: key,
    Authorization: `Bearer ${init.token ?? key}`,
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  const res = await fetch(`${SB_URL}${path}`, { ...init, headers });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data && (data.message || data.error_description || data.hint)) || `HTTP ${res.status}`;
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data;
}

/* ---------------- المفتاح ---------------- */
async function getKey(): Promise<{ key: string; source: string }> {
  const env = (Deno.env.get("GEMINI_API_KEY") ?? "").trim();
  if (env) return { key: env, source: "secret" };
  try {
    const rows = await sb(`/rest/v1/ai_config?key=eq.gemini_api_key&select=value`, { service: true });
    const v = Array.isArray(rows) && rows[0] ? String(rows[0].value ?? "").trim() : "";
    if (v) return { key: v, source: "table" };
  } catch { /* ignore */ }
  return { key: "", source: "" };
}

/* ---------------- نداء Gemini ---------------- */
type Turn = { role: "user" | "model"; text: string };

type GenOpts = { maxTokens?: number; temperature?: number; json?: boolean; schema?: unknown };

async function gemini(key: string, system: string, turns: Turn[], opts: GenOpts = {}) {
  const cfg: Record<string, unknown> = {
    temperature: opts.temperature ?? 0.7,
    maxOutputTokens: opts.maxTokens ?? 1024,
  };
  if (opts.json) {
    cfg.responseMimeType = "application/json";
    if (opts.schema) cfg.responseSchema = opts.schema;
  }
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: turns.map((t) => ({ role: t.role === "model" ? "model" : "user", parts: [{ text: t.text }] })),
    generationConfig: cfg,
  };

  async function call(payload: unknown) {
    const res = await fetch(GEMINI, {
      method: "POST",
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
    return { res, data };
  }

  let { res, data } = await call(body);

  // لو الموديل رفض المخطط، جرّب من غير مخطط (وبنفس طلب JSON)
  if (!res.ok && opts.schema) {
    const msg = String(data?.error?.message ?? "");
    if (res.status === 400 && /schema/i.test(msg)) {
      const retryCfg = { ...cfg };
      delete (retryCfg as Record<string, unknown>).responseSchema;
      ({ res, data } = await call({ ...body, generationConfig: retryCfg }));
    }
  }

  if (!res.ok) {
    const code = res.status;
    const msg = String(data?.error?.message ?? `HTTP ${code}`);
    const e = new Error(msg) as Error & { status?: number; reason?: string };
    e.status = code;
    e.reason = String(data?.error?.status ?? "");
    throw e;
  }

  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  const out = parts.map((p: any) => (p?.text ?? "")).join("").trim();
  const block = data?.promptFeedback?.blockReason;
  if (!out && block) throw Object.assign(new Error("اترفض السؤال من فلتر المحتوى"), { status: 422 });
  return out;
}

function parseJson(text: string) {
  const clean = String(text || "")
    .replace(/^\s*```(?:json)?/i, "")
    .replace(/```\s*$/, "")
    .trim();
  try { return JSON.parse(clean); } catch { /* continue */ }
  const a = clean.indexOf("{");
  const b = clean.lastIndexOf("}");
  if (a >= 0 && b > a) {
    try { return JSON.parse(clean.slice(a, b + 1)); } catch { /* continue */ }
  }
  throw Object.assign(new Error("الرد مش JSON صالح"), { status: 502 });
}

/* ---------------- مين اللي بيسأل ---------------- */
async function whoami(token: string) {
  try {
    return await sb(`/rest/v1/rpc/whoami`, { method: "POST", body: "{}", token });
  } catch {
    return { kind: "anon" };
  }
}

/* ---------------- مسارات الطالب ---------------- */
async function handleAsk(me: any, body: any) {
  const question = String(body.question ?? "").trim().slice(0, 600);
  const lessonId = String(body.lesson_id ?? "").trim();
  if (!question) return fail("اكتب سؤالك الأول", 400, "empty");
  if (!/^[0-9a-f-]{36}$/i.test(lessonId)) return fail("الدرس غير معروف", 400, "lesson");

  // الدرس لازم يكون منشور وتبع صف الطالب
  const lessons = await sb(
    `/rest/v1/lessons?id=eq.${lessonId}&select=id,title,description,is_published,unit_id`,
    { service: true },
  );
  const lesson = Array.isArray(lessons) ? lessons[0] : null;
  if (!lesson || lesson.is_published === false) return fail("الدرس مش موجود", 404, "lesson");

  const units = await sb(`/rest/v1/units?id=eq.${lesson.unit_id}&select=grade_id,title`, { service: true });
  const unit = Array.isArray(units) ? units[0] : null;
  if (!unit || String(unit.grade_id) !== String(me.grade_id)) {
    return fail("الدرس ده مش لصفك", 403, "grade");
  }

  // الحصة اليومية
  const quota = await sb(`/rest/v1/rpc/ai_take_quota`, {
    method: "POST",
    body: JSON.stringify({ p_student_id: me.student_id }),
    service: true,
  });
  if (!quota?.ok) {
    if (quota?.reason === "global") {
      return fail("أسئلة المنصة كلها وصلت حدها النهاردة. جرّب تاني بكرة.", 429, "global_limit");
    }
    return json({
      ok: false,
      code: "daily_limit",
      error: `خلصت أسئلتك النهاردة (${quota?.limit ?? 15} سؤال). ترجع بكرة إن شاء الله.`,
      limit: quota?.limit ?? 15,
      remaining: 0,
    }, 429);
  }

  const { key, source } = await getKey();
  if (!key) {
    await sb(`/rest/v1/rpc/ai_refund`, {
      method: "POST", body: JSON.stringify({ p_id: quota.id }), service: true,
    }).catch(() => {});
    return fail("المساعد لسه مش جاهز — المدرس لازم يضيف مفتاح Gemini من الإعدادات.", 503, "no_key");
  }

  const system = [
    `أنت مساعد تعليمي داخل ${SITE} لمادة العلوم.`,
    `الطالب في: ${me.grade_name || "مرحلة غير محددة"}.`,
    `الدرس الحالي: «${lesson.title}».`,
    lesson.description ? `وصف الدرس من المدرس: ${String(lesson.description).slice(0, 800)}` : "",
    "قواعد الرد:",
    "1) عربي مصري بسيط على قد مستوى الطالب، من غير كلام متكلف.",
    "2) الرد ٣ إلى ٦ جمل قصيرة، ولو محتاج خطوات اكتبها كنقط.",
    "3) التزم بموضوع الدرس. لو السؤال مالوش علاقة بالدرس، اعتذر في جملة واحدة واقترح يسأل عن الدرس.",
    "4) متكتبش رموز ماركداون زي ** أو ###، واكتب المعادلات بكلمات بسيطة.",
    "5) متقولش إنك ذكاء اصطناعي ولا تذكر أي تفاصيل تقنية.",
    "6) لو السؤال غامض، اسأله يوضح قصده في جملة.",
  ].filter(Boolean).join("\n");

  const history: Turn[] = Array.isArray(body.history)
    ? body.history.slice(-6).filter((h: any) => h && h.text).map((h: any) => ({
      role: h.role === "model" ? "model" : "user",
      text: String(h.text).slice(0, 600),
    }))
    : [];

  try {
    const answer = await gemini(key, system, [...history, { role: "user", text: question }], {
      maxTokens: 900,
      temperature: 0.6,
    });
    if (!answer) throw Object.assign(new Error("مفيش رد"), { status: 502 });
    return json({
      ok: true,
      answer,
      remaining: quota.remaining ?? 0,
      limit: quota.limit ?? 15,
      model: MODEL,
      key_source: source,
    });
  } catch (e) {
    // النداء فشل: نرجّع الحصة للطالب
    await sb(`/rest/v1/rpc/ai_refund`, {
      method: "POST", body: JSON.stringify({ p_id: quota.id }), service: true,
    }).catch(() => {});
    return geminiError(e);
  }
}

function geminiError(e: unknown) {
  const err = e as Error & { status?: number; reason?: string };
  const s = err.status ?? 500;
  if (s === 400 || s === 401 || s === 403) {
    return fail("مفتاح Gemini مرفوض أو مش مفعّل. راجع المفتاح في الإعدادات.", 502, "bad_key");
  }
  if (s === 429) return fail("حد Gemini المجاني وصل حده دلوقتي. جرّب بعد شوية.", 429, "gemini_quota");
  if (s === 422) return fail("السؤال اترفض من فلتر المحتوى. جرّب صيغة تانية.", 422, "blocked");
  return fail("حصلت مشكلة في التوليد: " + (err.message || "خطأ غير معروف"), 502, "gemini");
}

/* ---------------- مسارات المدرس ---------------- */
const EXAM_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    instructions: { type: "STRING" },
    questions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          type: { type: "STRING", enum: ["mcq", "truefalse", "essay"] },
          text: { type: "STRING" },
          options: { type: "ARRAY", items: { type: "STRING" } },
          answer: { type: "STRING" },
          points: { type: "INTEGER" },
        },
        required: ["type", "text", "answer"],
      },
    },
  },
  required: ["title", "questions"],
};

const MEMO_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    objectives: { type: "ARRAY", items: { type: "STRING" } },
    sections: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { heading: { type: "STRING" }, body: { type: "STRING" } },
        required: ["heading", "body"],
      },
    },
    examples: { type: "ARRAY", items: { type: "STRING" } },
    quick_questions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { q: { type: "STRING" }, a: { type: "STRING" } },
        required: ["q", "a"],
      },
    },
  },
  required: ["title", "objectives", "sections"],
};

async function handleExam(body: any, key: string) {
  const grade = String(body.grade ?? "").slice(0, 80) || "مرحلة غير محددة";
  const lesson = String(body.lesson ?? "").slice(0, 160);
  const count = Math.max(3, Math.min(20, Number(body.count) || 10));
  const difficulty: string = ["easy", "medium", "hard"].includes(body.difficulty) ? String(body.difficulty) : "medium";
  const types: string[] = Array.isArray(body.types) && body.types.length ? body.types : ["mcq"];
  const allowed = types.filter((t) => ["mcq", "truefalse", "essay"].includes(t));
  if (!lesson) return fail("اختار الدرس أو اكتب الموضوع", 400, "lesson");

  const typeWords: Record<string, string> = {
    mcq: "اختيار من متعدد (٤ اختيارات، واحد صح)",
    truefalse: "صح وخطأ",
    essay: "مقالي (سؤال مفتوح بإجابة نموذجية)",
  };
  const diffWord = ({ easy: "سهل", medium: "متوسط", hard: "متقدم" } as Record<string, string>)[difficulty];

  const system = [
    "أنت مدرس علوم مصري خبير في إعداد الامتحانات المدرسية.",
    "بتكتب بالعربي الفصيح المبسط، ومناسب لمستوى الطالب.",
    "بترجع JSON فقط حسب المخطط، من غير أي كلام قبله أو بعده.",
  ].join("\n");

  const prompt = [
    `اعمل امتحان مادة العلوم عن «${lesson}» لطلبة ${grade}.`,
    `عدد الأسئلة: ${count}.`,
    `أنواع الأسئلة المطلوبة: ${(allowed.length ? allowed : ["mcq"]).map((t) => typeWords[t]).join(" · ")}.`,
    `مستوى الصعوبة: ${diffWord}.`,
    "قواعد:",
    "- كل سؤال يقيس فهم مش حفظ صم.",
    "- في سؤال الاختيار من متعدد: ٤ اختيارات في options، وواحد بس صح، وحط نص الاختيار الصح في answer.",
    "- في سؤال صح وخطأ: options تكون [\"صح\",\"خطأ\"], وanswer تكون \"صح\" أو \"خطأ\".",
    "- في السؤال المقالي: answer تكون الإجابة النموذجية في ٢-٤ جمل، ومن غير options.",
    "- points: درجة السؤال (١ لاختيار من متعدد وصح/خطأ، ٣ للمقالي).",
    "- عنوان الامتحان في title، وتعليمات قصيرة للطالب في instructions.",
    "- مفيش أسئلة مكررة، ومفيش إجابات بره المنهج.",
  ].join("\n");

  const text = await gemini(key, system, [{ role: "user", text: prompt }], {
    maxTokens: 6000, temperature: 0.8, json: true, schema: EXAM_SCHEMA,
  });
  const exam = parseJson(text);
  if (!exam || !Array.isArray(exam.questions) || !exam.questions.length) {
    throw Object.assign(new Error("الامتحان رجع فاضي"), { status: 502 });
  }
  return json({ ok: true, exam, model: MODEL });
}

async function handleMemo(body: any, key: string) {
  const grade = String(body.grade ?? "").slice(0, 80) || "مرحلة غير محددة";
  const topic = String(body.topic ?? "").slice(0, 160);
  const length: string = ["short", "medium", "long"].includes(body.length) ? String(body.length) : "medium";
  if (!topic) return fail("اكتب اسم الدرس أو الموضوع", 400, "topic");

  const lenWord = ({ short: "مختصرة (٣ عناوين فرعية)", medium: "متوسطة (٤-٥ عناوين فرعية)", long: "مفصلة (٦ عناوين فرعية)" } as Record<string, string>)[length];

  const system = [
    "أنت مدرس علوم مصري بيكتب مذكرات شرح لطلبته.",
    "أسلوبك بسيط ومرتب، وبتبدأ من اللي الطالب يعرفه.",
    "بترجع JSON فقط حسب المخطط، من غير أي كلام قبله أو بعده.",
  ].join("\n");

  const prompt = [
    `اكتب مذكرة شرح عن «${topic}» لمادة العلوم لطلبة ${grade}.`,
    `المذكرة تكون ${lenWord}.`,
    "المطلوب في JSON:",
    "- title: عنوان المذكرة.",
    "- objectives: من ٣ إلى ٤ أهداف تعليمية قصيرة.",
    "- sections: عناوين فرعية، وكل واحدة body من ٣-٦ جمل تشرح الفكرة بأسلوب مبسط.",
    "- examples: من ٢ إلى ٣ أمثلة من الحياة اليومية.",
    "- quick_questions: من ٣ إلى ٤ أسئلة تقييم سريعة، كل واحد بسؤال q وإجابة قصيرة a.",
    "ممنوع أي كلام خارج JSON، وممنوع رموز ماركداون.",
  ].join("\n");

  const text = await gemini(key, system, [{ role: "user", text: prompt }], {
    maxTokens: 6000, temperature: 0.8, json: true, schema: MEMO_SCHEMA,
  });
  const memo = parseJson(text);
  if (!memo || !Array.isArray(memo.sections) || !memo.sections.length) {
    throw Object.assign(new Error("المذكرة رجعت فاضية"), { status: 502 });
  }
  return json({ ok: true, memo, model: MODEL });
}

async function handleTeacher(body: any) {
  const action = String(body.action ?? "");

  if (action === "status") {
    const { key, source } = await getKey();
    let limit = 15;
    try {
      const rows = await sb(`/rest/v1/ai_config?key=eq.student_daily_limit&select=value`, { service: true });
      if (Array.isArray(rows) && rows[0]) limit = Number(rows[0].value) || 15;
    } catch { /* ignore */ }
    return json({
      ok: true,
      configured: !!key,
      last4: key ? key.slice(-4) : "",
      source: source || null,
      model: MODEL,
      student_limit: limit,
    });
  }

  const { key } = await getKey();
  if (!key) return fail("مفيش مفتاح Gemini متسجل. الصق المفتاح في الإعدادات الأول.", 503, "no_key");

  if (action === "test") {
    const text = await gemini(key, "رد بكلمة واحدة بس.", [{ role: "user", text: "اكتب: تم" }], {
      maxTokens: 300, temperature: 0,
    });
    await sb(`/rest/v1/rpc/ai_log_teacher`, {
      method: "POST", body: JSON.stringify({ p_kind: "test" }), service: true,
    }).catch(() => {});
    return json({ ok: true, text: text || "تم", model: MODEL });
  }

  if (action === "exam") {
    const r = await handleExam(body, key);
    await sb(`/rest/v1/rpc/ai_log_teacher`, {
      method: "POST", body: JSON.stringify({ p_kind: "exam" }), service: true,
    }).catch(() => {});
    return r;
  }

  if (action === "memo") {
    const r = await handleMemo(body, key);
    await sb(`/rest/v1/rpc/ai_log_teacher`, {
      method: "POST", body: JSON.stringify({ p_kind: "memo" }), service: true,
    }).catch(() => {});
    return r;
  }

  return fail("طلب غير معروف", 400, "action");
}

/* ---------------- المدخل ---------------- */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return fail("POST فقط", 405);

  let body: any = {};
  try { body = await req.json(); } catch { return fail("الطلب مش JSON", 400); }

  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token) return fail("محتاج تسجيل دخول", 401, "auth");

  const me = await whoami(token);
  const kind = String(me?.kind ?? "anon");

  try {
    if (kind === "teacher") return await handleTeacher(body);
    if (kind === "student") {
      if (me.status !== "active") return fail("الاشتراك مش مفعّل — كلّم المدرس.", 403, "inactive");
      if (String(body.action) !== "ask") return fail("الطالب يقدر يسأل بس", 403, "action");
      return await handleAsk(me, body);
    }
    return fail("الجلسة مش معتمدة", 401, "auth");
  } catch (e) {
    const err = e as Error & { status?: number };
    console.error("ai function error", err?.message ?? err);
    if (err?.status && err.status < 500) return geminiError(e);
    if (err?.status === 502) return fail(err.message || "رد غير متوقع من الموديل، جرّب تاني.", 502, "gemini");
    return fail("حصلت مشكلة غير متوقعة. جرّب تاني.", 500, "unexpected");
  }
});
