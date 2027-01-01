// =========================================================
//  دالة الحافة: book
//  -----------------------------------------------------
//  استيراد كتاب الوزارة + توليد المذكرات والامتحانات.
//
//    POST /functions/v1/book   { action: "structure", pages, known, term, grade }
//    POST /functions/v1/book   { action: "memo", title, body, grade }
//    POST /functions/v1/book   { action: "exam", title, body, grade }
//    POST /functions/v1/book   { action: "ocr", pages, title, grade, term }
//
//  المفتاح: GEMINI_API_KEY من أسرار الدالة، أو gemini_api_key من
//  جدول ai_config — ومش بيوصل للمتصفح في أي حالة. للمدرس بس.
//
//  النسخة دي = نسخة إعادة المحاولة والتبديل بين الموديلات زي ما هي،
//  + إصلاح تغطية الاستيراد (الفصول والدروس اللي كانت بتضيع)
//  + تنظيم حد الاستخدام: 429 بيحوّل على الموديل اللي بعده على طول،
//    ومدة الانتظار بتتقري من جسم الرد (RetryInfo) وبتترجع للعميل في
//    retry_after عشان يستنى ويعيد نفس الدفعة بدل ما يبدأ الكتاب من الأول.
// =========================================================

const SB_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
//  الموديلات: GEMINI_MODEL لو متسجل بيمشي لوحده (زي الأول)، وغير كده
//  GEMINI_MODELS (أسماء مفصولة بفواصل) أو السلسلة الافتراضية.
//  لو موديل عليه ضغط، بنجرب اللي بعده بدل ما النداء يفشل.
const MODEL_CHAIN = (function () {
  const single = (Deno.env.get("GEMINI_MODEL") ?? "").trim();
  if (single) return [single];
  const list = (Deno.env.get("GEMINI_MODELS") ?? "").trim();
  const names = list ? list.split(",") : ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash"];
  const out: string[] = [];
  names.forEach(function (n) {
    const t = n.trim();
    if (t && out.indexOf(t) < 0) out.push(t);
  });
  return out.length ? out : ["gemini-3.5-flash-lite"];
})();
const MODEL = MODEL_CHAIN[0];
let LAST_MODEL = MODEL;
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models/";
function geminiUrl(model) {
  return GEMINI_BASE + model + ":generateContent";
}

//  إعادة المحاولة: ٣ محاولات على نفس الموديل، وبعدها الموديل اللي بعده.
const BUSY = "موديل الذكاء الاصطناعي مشغول دلوقتي (ضغط على الخدمة). جرّب تاني بعد دقيقة.";
const QUOTA = "حد Gemini المجاني قفل دلوقتي. بنستنى المدة اللي جوجل طالبها ونكمّل.";
const MAX_TRIES = 3;
const BACKOFF_MS = [1000, 3000, 7000];
const WAIT_CAP_MS = 15000;
const DEADLINE_MS = 45000;
const COOL_CAP_MS = 120000;
const RETRY_CAP_S = 300;

/* حد Gemini المجاني بيتحسب لكل موديل في الدقيقة. لما موديل يرجع 429 بنحطه
   في تبريد بالمدة اللي جوجل بيقولها، وبنكمّل على الموديل اللي بعده على طول
   بدل ما نعيد على نفس الموديل ونحرق المحاولات. التبريد بيخلص لوحده، فأول
   دفعة بعد كده بترجع للأساسي. */
const COOLDOWN: { [k: string]: number } = {};
let LAST_RETRY_S = 15;

function sleep(ms) {
  return new Promise(function (r) { setTimeout(r, ms); });
}

/* جوجل بيبعت مدة الانتظار في جسم الرد نفسه (RetryInfo.retryDelay زي
   «10.94560125s») وفي نص الرسالة كمان («Please retry in 10.9s»).
   الهيدر لوحده مش كفاية — أغلب ردود 429 مش بتحطّه أصلًا. */
function parseDelay(v) {
  if (v == null) return 0;
  if (typeof v === "number") return v > 1000 ? v : v * 1000;
  const m = String(v).match(/([\d.]+)\s*(ms|s)?/i);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  if (!isFinite(n) || n <= 0) return 0;
  return String(m[2] || "s").toLowerCase() === "ms" ? n : n * 1000;
}

function delayFromBody(data, msg) {
  let ms = 0;
  const det = data && data.error && data.error.details;
  if (Array.isArray(det)) {
    det.forEach(function (d) {
      const v = parseDelay(d && (d.retryDelay != null ? d.retryDelay : d.retry_delay));
      if (v > ms) ms = v;
    });
  }
  const m = String(msg || "").match(/retry(?:\s+again)?\s+in\s+([\d.]+)\s*s/i);
  if (m) {
    const v = parseFloat(m[1]) * 1000;
    if (isFinite(v) && v > ms) ms = v;
  }
  return ms;
}

function retryAfterMs(res, data, msg) {
  let ms = 0;
  const h = res && res.headers ? res.headers.get("retry-after") : "";
  if (h) {
    const s = Number(h);
    if (isFinite(s) && s > 0) ms = s * 1000;
    else {
      const at = Date.parse(h);
      if (!isNaN(at)) ms = Math.max(0, at - Date.now());
    }
  }
  const b = delayFromBody(data, msg);
  return Math.max(ms, b);
}

/* تبريد الموديل: مدة الانتظار اللي جوجل طالبها، بحد أقصى عشان لو الحد يومي */
function cool(model, ms) {
  const w = Math.min(Math.max(ms || 0, 1000), COOL_CAP_MS);
  const until = Date.now() + w;
  if (until > (COOLDOWN[model] || 0)) COOLDOWN[model] = until;
  return w;
}

function waitLeft(model) {
  return Math.max(0, (COOLDOWN[model] || 0) - Date.now());
}

/* ترتيب الموديلات: الشغال الأول (الأساسي في الأول)، والمقفول آخره */
function modelOrder() {
  const free: string[] = [];
  const hot: string[] = [];
  MODEL_CHAIN.forEach(function (m) { (waitLeft(m) ? hot : free).push(m); });
  hot.sort(function (a, b) { return waitLeft(a) - waitLeft(b); });
  return free.concat(hot);
}

/* أقل مدة يستنىها العميل لحد ما أي موديل يفضى */
function quotaWaitS() {
  const left = MODEL_CHAIN.map(waitLeft).filter(function (n) { return n > 0; });
  const ms = left.length ? Math.min.apply(null, left) : LAST_RETRY_S * 1000;
  return Math.max(5, Math.min(Math.ceil(ms / 1000), RETRY_CAP_S));
}

function quotaError() {
  const e: any = new Error(QUOTA);
  e.status = 429;
  e.reason = "quota";
  e.code = "rate_limited";
  e.retry_after = quotaWaitS();
  return e;
}

function isBusy(status, msg) {
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) return true;
  return /high demand|overloaded|over capacity|temporarily|unavailable|try again|resource has been exhausted|rate limit/i.test(String(msg || ""));
}

function isMissingModel(status, msg) {
  if (status === 404) return true;
  return status === 400 && /not found|is not supported|does not support|not available|unknown name/i.test(String(msg || ""));
}

function isTooBig(status, msg) {
  if (status === 413) return true;
  return /too large|too long|exceeds|exceeded|token count|maximum.*token|payload|entity too large/i.test(String(msg || ""));
}

function waitMs(attempt, extra) {
  const base = BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)];
  const jitter = base * (0.8 + Math.random() * 0.4);
  return Math.min(Math.max(extra || 0, jitter), WAIT_CAP_MS);
}

function busyError(status, msg) {
  console.error("gemini busy", MODEL_CHAIN.join(" > "), status, msg);
  const quota = status === 429;
  return Object.assign(new Error(quota ? QUOTA : BUSY), { status: quota ? 429 : 503, reason: quota ? "quota" : "overloaded" });
}

function replyText(data) {
  const cand = data && data.candidates && data.candidates[0];
  return cand && cand.content && cand.content.parts
    ? cand.content.parts.map(function (p) { return p.text || ""; }).join("")
    : "";
}

function replyOf(data) {
  const cand = data && data.candidates && data.candidates[0];
  let finish = (cand && cand.finishReason) || "";
  if (!finish && data && data.promptFeedback && data.promptFeedback.blockReason) finish = "BLOCKED";
  return { text: replyText(data), finish: String(finish || "") };
}

function parseReply(t) {
  let parsed = null;
  try { parsed = JSON.parse(t); } catch (e) {
    const m = t.match(/\{[\s\S]*\}/);
    if (m) { try { parsed = JSON.parse(m[0]); } catch (e2) { parsed = null; } }
  }
  if (!parsed) throw Object.assign(new Error("رد الذكاء الاصطناعي مش JSON صالح"), { code: "bad_json" });
  return parsed;
}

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
      /* o.raw: نص عادي بدل JSON — بيستخدمه استخراج نص الصفحات المصوّرة
         عشان النص العربي الطويل مايتكسرش على أقواس JSON */
      ...(o.raw ? {} : { responseMimeType: "application/json" })
    }
  };
  const payload = JSON.stringify(body);
  const startedAt = Date.now();
  let lastStatus = 0;
  let lastMsg = "";
  let sawQuota = false;

  /* كل الموديلات في التبريد؟ مفيش فايدة نبعت دلوقتي — بنقول للعميل يستنى
     قد إيه ويرجع بنفس الدفعة بدل ما التحليل كله يفشل. */
  const order = modelOrder();
  if (!order.some(function (m) { return waitLeft(m) === 0; })) throw quotaError();

  for (let m = 0; m < order.length; m++) {
    const model = order[m];
    if (waitLeft(model) > 0) continue;
    // عدّى وقت كفاية؟ نوقف ونقول للمدرس إن الموديل مشغول بدل ما الطلب يعلّق
    if (m > 0 && Date.now() - startedAt > DEADLINE_MS) break;
    const url = geminiUrl(model) + "?key=" + encodeURIComponent(key);
    let nextModel = false;

    for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
      if (attempt > 1 && Date.now() - startedAt > DEADLINE_MS) break;
      let res: any = null;
      let data: any = null;
      let netErr = "";
      try {
        res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload
        });
        data = await res.json().catch(function () { return null; });
      } catch (e) {
        netErr = String((e as any)?.message ?? e);
      }

      // مشكلة شبكة: نعيد المحاولة على نفس الموديل
      if (!res) {
        lastStatus = 0;
        lastMsg = netErr || "network";
        if (attempt < MAX_TRIES && Date.now() - startedAt < DEADLINE_MS) {
          await sleep(waitMs(attempt, 0));
          continue;
        }
        break;
      }

      if (res.ok) {
        const rep = replyOf(data);
        // الرد اتقطع في النص: إعادة نفس الطلب هتقطع تاني، فالعميل بيقسّم الصفحات ويعيد
        if (rep.finish === "MAX_TOKENS") {
          throw Object.assign(new Error("رد الموديل اتقطع قبل ما يخلص"), { code: "truncated" });
        }
        if (rep.text) {
          LAST_MODEL = model;
          return o.raw ? { text: rep.text } : parseReply(rep.text);
        }
        // رد فاضي: بنعيد المحاولة زي الضغط
        lastStatus = 0;
        lastMsg = "empty reply";
        if (attempt < MAX_TRIES && Date.now() - startedAt < DEADLINE_MS) {
          await sleep(waitMs(attempt, 0));
          continue;
        }
        break;
      }

      const status = res.status;
      const msg = (data && data.error && data.error.message) || ("Gemini " + status);
      lastStatus = status;
      lastMsg = msg;

      /* ٤٢٩ = الحد خلص على الموديل ده، والحد لكل موديل لوحده. بنقرا مدة
         الانتظار من جسم الرد (RetryInfo) أو من نص الرسالة، بنحط الموديل في
         تبريد، وبنكمّل على الموديل اللي بعده على طول — مش بنعيد على نفس
         الموديل ونحرق المحاولات والمهلة. */
      if (status === 429) {
        const wait = retryAfterMs(res, data, msg);
        LAST_RETRY_S = Math.max(5, Math.ceil((wait || 60000) / 1000));
        cool(model, wait || 60000);
        sawQuota = true;
        /* موديل واحد بس في السلسلة (GEMINI_MODEL متسجل): نستنى المدة اللي
           جوجل طالبها ونعيد هنا بدل ما نرجع فاضي. لو فيه موديلات تانية
           بنحول عليها على طول، ولو كلهم مقفولين بنرجع للعميل يستنى ويعيد
           نفس الدفعة — أسرع من إننا نستنى جوه الطلب. */
        const single = order.length === 1;
        if (single && attempt < MAX_TRIES) {
          const w = Math.min(Math.max(wait || 1500, 1500), WAIT_CAP_MS);
          if (Date.now() - startedAt + w < DEADLINE_MS) { await sleep(w); continue; }
        }
        nextModel = true;
        break;
      }

      // الاسم مش موجود عند جوجل → اللي بعده على طول من غير انتظار
      if (isMissingModel(status, msg)) break;
      // الطلب أكبر من اللي الموديل يقبله: إعادة المحاولة مش هتفيد، لازم الصفحات تتقسم
      if (isTooBig(status, msg)) throw Object.assign(new Error(msg), { code: "too_large", status: status });
      // مشكلة مش مؤقتة (مفتاح مرفوض، طلب غلط): مفيش فايدة في إعادة المحاولة
      if (!isBusy(status, msg)) throw Object.assign(new Error(msg), { status: status });
      if (attempt < MAX_TRIES && Date.now() - startedAt < DEADLINE_MS) {
        await sleep(waitMs(attempt, retryAfterMs(res, data, msg)));
        continue;
      }
      break;
    }
    if (nextModel) continue;
  }

  if (sawQuota) throw quotaError();
  if (lastStatus === 0 && lastMsg === "empty reply") throw new Error("الذكاء الاصطناعي رجّع رد فاضي");
  throw busyError(lastStatus, lastMsg);
}

/* ---------------- استخراج الشجرة ---------------- */

function mapLessons(list) {
  return (Array.isArray(list) ? list : []).map(function (l) {
    return {
      number: String((l && l.number) || "").trim(),
      title: String((l && l.title) || "").trim(),
      /* الموديل بيرجّع الصفحة «٥١» عربي-هندي كتير؛ بنحوّلها رقم هنا كمان
         عشان العميل مايستقبلش نص مش رقم. arNum بيرجّع null لو مفيش رقم. */
      page: arNum(l && l.page)
    };
  }).filter(function (l) { return l.title; });
}

async function structure(key, body) {
  const pages = body.pages || [];
  const texts = pages.filter(function (p) { return p.text; })
    .map(function (p) { return "— صفحة " + p.n + " —\n" + p.text; }).join("\n\n");
  const images = pages.filter(function (p) { return p.image; }).map(function (p) { return p.image; });
  const nums = pages.map(function (p) { return p.n; });
  const pageNums = nums.join(", ");
  const from = body.page_from != null ? body.page_from : (nums.length ? Math.min.apply(null, nums) : null);
  const to = body.page_to != null ? body.page_to : (nums.length ? Math.max.apply(null, nums) : null);

  /* الفصول اللي اتلقت قبل كده: عنوان ورقم صفحة بس، ومكتوب صريح إنها مش كل الكتاب */
  const known = (body.known || []).map(function (c) {
    return { title: String(c.title || "").trim(), page: c.page || null };
  }).filter(function (c) { return c.title; });

  const prompt = [
    "إنت بتستخرج بنية كتاب مدرسي مصري من صفحاته.",
    "الكتاب: " + (body.book_title || "") + " — " + (body.grade || "") + " — " + (body.term === "term2" ? "الفصل الدراسي الثاني" : "الفصل الدراسي الأول") + ".",
    "الصفحات اللي في النداء ده: " + pageNums +
      (from != null && to != null ? " (من صفحة " + from + " لصفحة " + to + ")" : "") + ".",
    "الصفحات دي جزء من الكتاب مش كله: فيه صفحات قبلها وصفحات بعدها بتتحلل في نداءات تانية. إنت مسؤول عن الصفحات اللي في النداء ده بس، بس لازم تطلّع منها كل فصل وكل درس ظاهر فيها.",
    "لو فيه صورة صفحة مرفقة، اقرا عنوان الفصل وأرقام الدروس منها (زي «١-١»).",
    known.length
      ? "فصول ظهرت في نداءات سابقة (للمساعدة بس — دي مش قائمة فصول الكتاب): " + JSON.stringify(known) +
        ". لو واحد منهم بيبدأ أو بيكمل في الصفحات دي، اذكره تاني بنفس عنوانه بالظبط."
      : "",
    "رجّع JSON بالشكل ده بس:",
    '{"chapters":[{"title":"اسم الفصل","page":6,"page_to":25,"lessons":[{"number":"١-١","title":"عنوان الدرس","page":7}]}],"orphan_lessons":[{"number":"٢-٣","title":"عنوان الدرس","page":41}]}',
    "قواعد:",
    "١) اذكر كل فصل وكل درس ظاهر في الصفحات دي — متسيبش درس عشان شفته في نداء تاني، ولا عشان الفصل بدأ قبل كده.",
    "٢) عنوان الفصل زي ما هو في الكتاب من غير كلمة «الفصل الأول» في البداية، ورقم الدرس زي ما هو مكتوب (زي «١-١»).",
    "٣) لو صفحة فيها درس جديد وعنوان فصله مش ظاهر فيها، حط الدرس في orphan_lessons بدل ما تخترع فصل.",
    "٤) لو الصفحة فيها كلام شرح بس من غير أي عنوان فصل أو رقم درس، رجّع chapters و orphan_lessons فاضيين. ده مسموح، بس متعملهوش وانت شايف عنوان أو رقم درس.",
    "٥) متخترعش فصول أو دروس مش مكتوبة في الصفحات دي.",
    "٦) أرقام الصفحات بالأرقام اللاتينية (51) مش العربية (٥١). ولو رقم الصفحة مش مكتوب قدامك سيبه null — متخمّنش رقم.",
    "٧) صفحة حقوق الطبع وصفحة المحتويات والمقدمة ودليل استخدام الكتاب مش فصل ولا درس. متحطهاش في chapters ولا في orphan_lessons، ومتعتبرش عنوانها عنوان درس."
  ].filter(Boolean).join("\n");

  const out = await gemini(key, prompt, images, { temperature: 0.1, maxTokens: 8192 });
  const raw = Array.isArray(out.chapters) ? out.chapters : [];

  const chapters = [];
  const orphans = mapLessons(out.orphan_lessons);
  raw.forEach(function (c) {
    const title = String((c && c.title) || "").trim();
    const lessons = mapLessons(c && c.lessons);
    if (!title) {
      /* فصل من غير عنوان: دروسه بتتحفظ في orphan_lessons بدل ما تضيع */
      lessons.forEach(function (l) { orphans.push(l); });
      return;
    }
    chapters.push({
      title: title,
      page: arNum(c && c.page),
      page_to: arNum(c && c.page_to),
      lessons: lessons
    });
  });

  const lessonCount = chapters.reduce(function (a, c) { return a + c.lessons.length; }, 0) + orphans.length;
  return {
    chapters: chapters,
    orphan_lessons: orphans,
    stats: {
      pages: pages.length,
      text_pages: pages.filter(function (p) { return p.text; }).length,
      image_pages: images.length,
      chapters: chapters.length,
      lessons: lessonCount,
      model: LAST_MODEL
    }
  };
}

/* ---------------- مذكرة / امتحان من نص الدرس ----------------
   حاجز: مش بنولّد من نص مش نص الدرس. صفحة حقوق الطبع (المؤسسة المسؤولة عن
   الطبع، رقم الإيداع، ISBN) كانت بتتحسب نص درس، والامتحان كان بيتولّد منها
   بأسئلة عن رقم الإيداع بدل الدرس. نفس الحاجز موجود في العميل كمان. */

const FRONT_HARD = ["رقم الايداع", "حقوق الطبع", "isbn", "المؤسسه المسووله عن طبع",
                    "المؤسسه المسووله عن الطبع", "جميع حقوق الطبع"];
const FRONT_SOFT = ["الطبعه الاولي", "دار الكتب", "المحتويات", "قايمه المحتويات",
                    "دليل استخدام الكتاب", "مقدمه الكتاب"];
const BODY_MIN = 200;
const BODY_TITLE_MIN = 1500;

function normBody(v: unknown): string {
  let t = String(v == null ? "" : v);
  t = t.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "");
  t = t.replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي");
  t = t.replace(/[٠-٩]/g, function (d) { return String("٠١٢٣٤٥٦٧٨٩".indexOf(d)); })
       .replace(/[۰-۹]/g, function (d) { return String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)); })
       .toLowerCase();
  return t.replace(/[^0-9a-z\u0600-\u06FF]+/g, " ").replace(/\s+/g, " ").trim();
}

function titleWords(title: unknown): string[] {
  const stop = ["في", "من", "علي", "عن", "مع", "هذا", "هذه", "درس", "الدرس", "الوحدة", "الفصل"];
  return String(title == null ? "" : title).replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "")
    .replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .split(/\s+/).map(function (w) { return w.trim(); })
    .filter(function (w) { return w.length >= 3 && stop.indexOf(w) < 0; });
}

/* "" = النص سليم · غير كده = سبب الرفض بالعربي للمدرس */
function bodyProblem(title: unknown, body: unknown): string {
  const flat = String(body == null ? "" : body).replace(/\s+/g, " ").trim();
  if (flat.length < BODY_MIN) {
    return "الدرس ده مالوش نص كفاية في المنصة (" + flat.length + " حرف)";
  }
  const nb = normBody(flat);
  const hard = FRONT_HARD.filter(function (m) { return nb.indexOf(m) >= 0; }).length;
  const soft = FRONT_SOFT.filter(function (m) { return nb.indexOf(m) >= 0; }).length;
  if (hard >= 1 || soft >= 2) {
    return "النص المتسجل للدرس ده صفحة حقوق الطبع/المحتويات، مش الدرس نفسه";
  }
  const words = titleWords(title);
  if (words.length && flat.length < BODY_TITLE_MIN) {
    const hit = words.some(function (w) { return nb.indexOf(normBody(w)) >= 0; });
    if (!hit) return "النص المتسجل للدرس ده مش نص الدرس";
  }
  return "";
}

function refuseIfNoText(body: any) {
  const bad = bodyProblem(body.title, body.body);
  if (bad) {
    throw Object.assign(
      new Error(bad + ". افتح شاشة المراجعة في الاستيراد، وصحّح رقم صفحة الدرس أو دوس «نص» عليه، وبعدها ولّد."),
      { code: "no_text" }
    );
  }
}

async function memo(key, body) {
  refuseIfNoText(body);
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
  refuseIfNoText(body);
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
  if (!questions.length) throw Object.assign(new Error("الامتحان رجع فاضي"), { code: "truncated" });
  return { title: String(out.title || "").trim(), questions: questions };
}

/* ---------------- استخراج نص صفحات مصوّرة (كتاب مسكانر) ----------------
   بياخد صور صفحات درس واحد (أو مدى صفحات) ويرجّع النص العربي اللي عليها.
   نفس المفتاح ونفس سلسلة الموديلات ونفس المهلة ونفس إعادة المحاولة.
   النداء بيتبعت بس لما المدرس يدوس في شاشة المراجعة — مفيش نداء تلقائي. */

function arNum(v) {
  const s = String(v == null ? "" : v)
    .replace(/[٠-٩]/g, function (d) { return String("٠١٢٣٤٥٦٧٨٩".indexOf(d)); })
    .replace(/[۰-۹]/g, function (d) { return String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)); })
    .replace(/[^0-9]/g, "");
  if (!s) return null;
  const n = parseInt(s, 10);
  return isFinite(n) ? n : null;
}

/* الرد نص عادي، وكل صفحة تحت سطر فاصل === صفحة ٧ === */
function splitOcrPages(raw, fallbackN) {
  const text = String(raw || "").replace(/\r/g, "");
  const re = /[=\-–—_]{2,}\s*(?:صفحة|صفحه)\s*([0-9٠-٩۰-۹]+)\s*[=\-–—_]{2,}/g;
  const marks = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    marks.push({ at: m.index, end: re.lastIndex, n: arNum(m[1]) });
  }
  const out = [];
  function clean(t) {
    const x = String(t || "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    if (!x) return "";
    if (/^\(?\s*صفحة من غير نص\s*\)?$/.test(x)) return "";
    return x;
  }
  if (!marks.length) {
    const t = clean(text);
    if (t) out.push({ n: fallbackN == null ? null : fallbackN, text: t });
    return out;
  }
  const head = clean(text.slice(0, marks[0].at));
  if (head) out.push({ n: fallbackN == null ? null : fallbackN, text: head });
  for (let i = 0; i < marks.length; i++) {
    const from = marks[i].end;
    const to = i + 1 < marks.length ? marks[i + 1].at : text.length;
    const t = clean(text.slice(from, to));
    if (t) out.push({ n: marks[i].n, text: t });
  }
  return out;
}

async function ocr(key, body) {
  const pages = (body.pages || []).filter(function (p) { return p && p.image; });
  if (!pages.length) throw Object.assign(new Error("مفيش صفحات مصوّرة في الطلب"), { code: "no_images" });

  const nums = pages.map(function (p) { return arNum(p.n); });
  const have = nums.filter(function (n) { return n != null; });
  const from = body.page_from != null ? arNum(body.page_from) : (have.length ? Math.min.apply(null, have) : null);
  const to = body.page_to != null ? arNum(body.page_to) : (have.length ? Math.max.apply(null, have) : null);

  const prompt = [
    "إنت بتستخرج نص صفحات كتاب مدرسي مصري مصوّرة (سكانر) عشان يتحوّل لنص عادي يتقرا.",
    "الكتاب: " + (body.book_title || "") + " — " + (body.grade || "") + " — " + (body.term === "term2" ? "الفصل الدراسي الثاني" : "الفصل الدراسي الأول") + ".",
    "الدرس: " + (body.title || "") + ".",
    "صور الصفحات في النداء ده بالترتيب: " + (have.length ? have.join(", ") : "—") +
      (from != null && to != null ? " (من صفحة " + from + " لصفحة " + to + ")" : "") + ".",
    "اكتب نص كل صفحة تحت سطر فاصل بالشكل ده بالظبط: === صفحة 7 ===",
    "اكتب كل اللي مكتوب في الصفحة بالعربي زي ما هو: من غير ترجمة، ومن غير شرح أو تعليق أو تصحيح أو إضافة من عندك.",
    "سيب عناوين الدروس وأرقامها زي ما هي، وحافظ على ترتيب الفقرات والعناوين والقوايم سطر ورا سطر.",
    "لو فيه جدول أو كلام جوه رسم، اكتبه في سطور منفصلة.",
    "لو صفحة مفيهاش كلام مقروء، اكتب بعد سطرها «(صفحة من غير نص)» وخلاص.",
    "من غير أي كلام قبل أول سطر فاصل ولا بعده."
  ].join("\n");

  const out = await gemini(key, prompt, pages.map(function (p) { return p.image; }), { temperature: 0.1, maxTokens: 6000, raw: true });
  const parsed = splitOcrPages(out && out.text, have.length === 1 ? have[0] : null);
  const got = [];
  parsed.forEach(function (p, i) {
    let n = p.n;
    if (n == null && nums[i] != null) n = nums[i];
    got.push({ n: n, text: p.text });
  });
  got.sort(function (a, b) { return (a.n == null ? 0 : a.n) - (b.n == null ? 0 : b.n); });
  const text = got.map(function (p) { return p.text; }).join("\n").trim();
  return {
    text: text,
    pages: got,
    stats: { pages: pages.length, pages_with_text: got.length, chars: text.length, model: LAST_MODEL }
  };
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
      const st = await structure(key, body);
      return json({ ok: true, chapters: st.chapters, orphan_lessons: st.orphan_lessons, stats: st.stats });
    }
    if (action === "memo") {
      return json(Object.assign({ ok: true }, await memo(key, body)));
    }
    if (action === "exam") {
      return json(Object.assign({ ok: true }, await exam(key, body)));
    }
    if (action === "ocr") {
      return json(Object.assign({ ok: true }, await ocr(key, body)));
    }
    return json({ ok: false, error: "action غير معروف" }, 400);
  } catch (e) {
    /* الرد المقطوع أو الطلب الكبير: العميل بيقسّم الصفحات نصين ويعيد، فمش خطأ للمدرس */
    const code = String((e && e.code) || "");
    const split = code === "truncated" || code === "too_large" || code === "bad_json";
    const quota = code === "rate_limited" || String((e && e.reason) || "") === "quota";
    const busy = String((e && e.reason) || "") === "overloaded";
    const noText = code === "no_text";
    return json({
      ok: false,
      error: String((e && e.message) || e),
      code: code || (quota ? "rate_limited" : ""),
      /* العميل بيستنى المدة دي ويعيد نفس الدفعة، مش الكتاب من الأول */
      retry_after: quota ? ((e as any).retry_after || 15) : 0,
      retry_split: split
    }, split || busy || quota || noText ? 200 : 500);
  }
});

