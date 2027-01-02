// =========================================================
//  دالة الحافة: book
//  -----------------------------------------------------
//  استيراد كتاب الوزارة + توليد المذكرات والامتحانات.
//
//    POST /functions/v1/book   { action: "structure", pages, known, term, grade }
//    POST /functions/v1/book   { action: "memo", title, body, grade }
//    POST /functions/v1/book   { action: "exam", title, body, grade, essay, diagram, pages }
//    POST /functions/v1/book   { action: "unit_exam", unit_title, lessons, essay, diagram, pages }
//    POST /functions/v1/book   { action: "memo_questions", title, text }   ← فصل الأسئلة عن الإجابات
//    POST /functions/v1/book   { action: "ocr", pages, title, grade, term }
//
//  المفتاح: GEMINI_API_KEY من أسرار الدالة، أو gemini_api_key من
//  جدول ai_config — ومش بيوصل للمتصفح في أي حالة. للمدرس بس.
//
//  النسخة دي = نسخة إعادة المحاولة والتبديل بين الموديلات زي ما هي،
//  + رقم صفحة الدرس بقى رقم صفحة الملف (اللي اتبعت في النداء) مش الرقم
//    المطبوع على الورقة — وصفحات المقدمة كانت بتزحزح كل درس لنص اللي قبله
//  + مذكرة شرح كاملة من نص الدرس (نص عادي فيه علامات أشكال وخريطة ذهنية)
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

/* صور الصفحات بتيجي مع رقم صفحة الملف قبلها. الرقم ده هو اللي المفروض
   الموديل يرجّعه — مش الرقم المطبوع على ورقة الكتاب (صفحات المقدمة بتزحزح
   الترقيم، وكان كل درس بياخد نص الدرس اللي قبله). */
function parts(text: string, images: any[]) {
  const out: any[] = [{ text: text }];
  (images || []).forEach(function (img) {
    const b64 = typeof img === "string" ? img : (img && img.image);
    if (!b64) return;
    const n = typeof img === "string" ? null : (img && img.n);
    if (n != null) out.push({ text: "— صفحة " + n + " (صورة) —" });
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
          /* المذكرة الطويلة ممكن توصل لسقف التوكينات. بنرجّع اللي اتكتب
             بدل ما نرمي النداء كله (اللي اتحرق من حد الاستخدام). */
          if (o.allowPartial && rep.text) {
            LAST_MODEL = model;
            return o.raw ? { text: rep.text, truncated: true } : parseReply(rep.text);
          }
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
  /* كل صورة بتروح مع رقم صفحتها في الملف */
  const images = pages.filter(function (p) { return p.image; }).map(function (p) { return { n: p.n, image: p.image }; });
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
    "٦) رقم الصفحة اللي ترجّعه هو رقم الصفحة اللي في النداء ده بالظبط — اللي مكتوب قبل نص الصفحة أو قبل صورتها «— صفحة N —» — مش الرقم المطبوع على ورقة الكتاب. مثال: الورقة مطبوع عليها ٧ وهي صفحة ١٣ في الملف؟ اكتب 13. والرقم لازم يكون واحد من دول: " + pageNums + ".",
    "٧) أرقام الصفحات بالأرقام اللاتينية (51) مش العربية (٥١). ورقم صفحة الدرس هو الصفحة اللي عنوان الدرس بيبدأ فيها. ولو مش عارف الصفحة سيبه null — متخمّنش رقم.",
    "٨) صفحة حقوق الطبع وصفحة المحتويات والمقدمة ودليل استخدام الكتاب مش فصل ولا درس. متحطهاش في chapters ولا في orphan_lessons، ومتعتبرش عنوانها عنوان درس."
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

/* "" = النص سليم · غير كده = سبب الرفض بالعربي للمدرس
   skipTitle: لمذكرة بيرفعها المدرس وبيحدد هو بتاعة أنهي درس — فمش منطقي
   نرفضها لأن عنوان الدرس مش مكتوب جواها. باقي الحاجز (نص حقيقي، مش صفحة
   حقوق/محتويات) بيفضل شغال زي ما هو.

   الحاجز بقى بيقيس «الصفحة دي صفحة حقوق/محتويات؟» مش «فيها كلمة حقوق؟»:
   قبل كده أي مذكرة سليمة فيها سطر «حقوق الطبع محفوظة» أو ISBN مرة واحدة
   كانت بتترفض كلها. صفحة الحقوق الحقيقية علامتها إن علامات المقدمة كثيفة
   والنص نفسه قصير، فده اللي بنقيسه. */
function bodyProblem(title: unknown, body: unknown, skipTitle?: boolean): string {
  const flat = String(body == null ? "" : body).replace(/\s+/g, " ").trim();
  if (flat.length < BODY_MIN) {
    return "الدرس ده مالوش نص كفاية في المنصة (" + flat.length + " حرف)";
  }
  const nb = normBody(flat);
  const hard = FRONT_HARD.filter(function (m) { return nb.indexOf(m) >= 0; }).length;
  const soft = FRONT_SOFT.filter(function (m) { return nb.indexOf(m) >= 0; }).length;
  const short = flat.length < 1200;
  /* صفحة حقوق/محتويات: علامتين صريحتين أو أكتر في نص قصير، أو علامة صريحة
     مع علامة ناعمة في نص قصير، أو نص قصير أوي فيه علامة صريحة،
     أو صفحة محتويات (علامتين ناعمتين وأقل من ٢٥٠٠ حرف). */
  const front = skipTitle
    ? (hard >= 2 && flat.length < 900)
    : ((hard >= 2 && flat.length < 3000) ||
       (hard >= 1 && soft >= 1 && short) ||
       (hard >= 1 && flat.length < 600) ||
       (soft >= 2 && flat.length < 2500) ||
       (soft >= 3 && flat.length < 5000));
  if (front) {
    return "النص المتسجل للدرس ده صفحة حقوق الطبع/المحتويات، مش الدرس نفسه";
  }
  const words = skipTitle ? [] : titleWords(title);
  if (words.length && flat.length < BODY_TITLE_MIN) {
    const hit = words.some(function (w) { return nb.indexOf(normBody(w)) >= 0; });
    if (!hit) return "النص المتسجل للدرس ده مش نص الدرس";
  }
  return "";
}

function refuseIfNoText(body: any) {
  const bad = bodyProblem(body.title, body.body, !!body.source);
  if (bad) {
    throw Object.assign(
      new Error(bad + ". افتح شاشة المراجعة في الاستيراد، وصحّح رقم صفحة الدرس أو دوس «نص» عليه، وبعدها ولّد."),
      { code: "no_text" }
    );
  }
}

/* حد نص المذكرة في النداء الواحد. المذكرة الطويلة بيتكتب شرحها من أول
   MEMO_TEXT_MAX حرف، والرد بيقول للمدرس إن النص اتقصّ وكام حرف — قبل كده
   كان بيقص في السكوت على ١٢ ألف حرف. */
const MEMO_TEXT_MAX = 30000;

async function memo(key: string, body: any) {
  refuseIfNoText(body);
  /* المذكرة نص عادي (مش JSON) عشان الشرح الطويل مايتكسرش على أقواس،
     والعلامات اللي جواه:
       ## عنوان قسم        ← قسم في المذكرة
       - نقطة              ← قايمة
       [شكل]               ← مكان شكل من صفحات الكتاب (العميل بيحط الصورة)
       <<خريطة>> ... <</خريطة>>  ← الخريطة الذهنية (العميل بيرسمها) */
  const prompt = [
    "إنت مدرس علوم مصري، وبتكتب مذكرة شرح كاملة لدرس من كتاب الوزارة لطلبتك.",
    "الدرس: " + (body.title || ""),
    "ده نص الدرس من الكتاب، وهو المرجع الوحيد اللي تكتب منه:",
    String(body.body || "").slice(0, MEMO_TEXT_MAX),
    "اكتب مذكرة شرح كاملة للدرس كله من النص ده بالظبط — مش ملخص، ومش أسماء وحدات ودروس. الطالب لازم يفهم الدرس من المذكرة لوحده.",
    "الشكل بالظبط كده:",
    "# عنوان الدرس",
    "## أهداف الدرس",
    "- ٢ إلى ٤ أهداف من نص الدرس",
    "## شرح الدرس",
    "لكل فكرة في الدرس عنوان فرعي «##» وتحته الشرح: التعريف زي ما هو في النص، وبعدين تفسير بالمصطلحات اللي في الدرس، وأمثلة من النص نفسه.",
    "حط العلامة [شكل] في سطر لوحدها في المكان اللي المفروض يبان فيه رسم أو صورة من صفحات الكتاب (مرة أو مرتين بالكتير) — الكود بيحط مكانها صورة من صفحات الدرس.",
    "## خريطة ذهنية",
    "<<خريطة>>",
    "عنوان الدرس",
    "- فرع من الدرس",
    "-- عنصر قصير",
    "-- عنصر قصير",
    "- فرع تاني",
    "-- عنصر قصير",
    "<</خريطة>>",
    "## نقاط مهمة",
    "- ٣ إلى ٦ نقاط من الدرس",
    "## أسئلة سريعة",
    "- سؤال قصير؟ (الإجابة: …)",
    "قواعد:",
    "١) اكتب بالعربي المصري المبسط اللي المدرس بيشرح بيه لطلابه، بجمل قصيرة وواضحة.",
    "٢) كل معلومة في المذكرة تكون من نص الدرس. مفيش معلومة من بره النص، ومفيش كلام عام عن أهمية المادة.",
    "٣) من غير أي رموز ماركداون غير اللي فوق (مفيش ** ولا جداول ولا أكواد)، وكل عنوان في سطر لوحده.",
    "٤) الطول من ٦٠٠ لـ ١٢٠٠ كلمة حسب طول الدرس، والشرح هو الجزء الأكبر.",
    "٥) اكتب المذكرة نفسها على طول: من غير أي كلام قبلها ولا بعدها، ومن غير JSON ولا أقواس."
  ].join("\n");

  const out = await gemini(key, prompt, null, { temperature: 0.45, maxTokens: 4096, raw: true, allowPartial: true });
  let text = String((out && out.text) || "").trim();
  /* لو رجّع JSON رغم إننا طالبين نص: بناخد حقل memo */
  if (text.charAt(0) === "{") {
    try { const j = JSON.parse(text); if (j && j.memo) text = String(j.memo); } catch (e) { /* نص عادي */ }
  }
  text = text.replace(/^```[a-zA-Z]*\s*/, "").replace(/```\s*$/, "").trim();
  if (text.length < 120) throw Object.assign(new Error("المذكرة رجعت فاضية — جرّب تاني"), { code: "empty_memo" });
  const fullChars = String(body.body || "").length;
  const usedChars = Math.min(fullChars, MEMO_TEXT_MAX);
  return {
    memo: text,
    chars: text.length,
    text_chars: fullChars,
    used_chars: usedChars,
    cut_chars: Math.max(0, fullChars - usedChars),
    truncated: !!(out && out.truncated)
  };
}

/* ---------------- امتحان من نص الدرس أو الوحدة ----------------
   امتحان واحد في النداء الواحد: العميل بينده لكل امتحان لوحده وبينهم فاصل زي
   الاستيراد، فحد Gemini المجاني مايتخبطش، والعدّاد بيتحرك امتحان ورا امتحان،
   واللي اتولد بيتحفظ قبل ما اللي بعده يبدأ.

   الأسئلة بقت أربع أنواع:
     mcq     اختيار من متعدد (٣-٤ اختيارات)
     tf      صح/غلط (بتتحوّل لاختيارين، فالتصحيح القديم بيشتغل عليها زي ما هو)
     essay   مقالي: علل / ماذا يحدث لو / صوب الخطأ / ما النتائج المترتبة على
             — إجابة الطالب نص حر، ومعاه إجابة نموذجية وكلمات مفتاحية
     diagram رسم من صفحات الكتاب: صورة الصفحة + متطلبات (مطلوب ١، مطلوب ٢…)
             كل مطلوب بيتجاوب ويتصحح لوحده

   صور صفحات الكتاب بتتبعت مع النداء لما نطلب أسئلة رسم بس.
   وامتحان الوحدة (action: unit_exam) بياخد دروس الوحدة كلها، بيعدّي كل درس
   على نفس الحاجز، وبيكتب من مجموع النص. */

const EXAM_MIN_Q = 16;      /* «أكبر من ١٥ سؤال» */
const EXAM_MAX_Q = 30;
const EXAM_DEF_Q = 20;
const EXAM_DEF_COUNT = 3;

/* زوايا مختلفة لكل امتحان: نفس الدرس، أسئلة مش نفسها */
const EXAM_FOCUS = [
  "التعريفات والمفاهيم والمصطلحات الأساسية في الدرس",
  "الأمثلة والتطبيقات والتصنيف والمقارنة بين الأشياء",
  "الأسباب والنتائج و«ليه» و«إيه اللي يحصل لو»",
  "الأرقام والوحدات والخطوات والترتيب",
  "المراجعة الشاملة: خليط من كل حاجة في الدرس"
];

/* صيغ السؤال المقالي اللي المدرس طلبها */
const ESSAY_STYLES = ["علل", "ماذا يحدث لو", "صوب الخطأ", "ما النتائج المترتبة على"];

/* كلمات مش مفيدة ككلمة مفتاحية */
const KW_STOP = ["اللي", "التي", "الذي", "عندما", "لان", "حتي", "لكن", "كذلك", "ايضا",
  "هذا", "هذه", "ذلك", "تلك", "يكون", "تكون", "يحدث", "الدرس", "الشكل", "الصفحه",
  "من", "في", "علي", "عن", "مع", "الي", "او", "ثم", "قد", "ما", "لا", "ان", "هو", "هي"];

function clampInt(v: any, lo: number, hi: number, def: number) {
  const n = parseInt(String(v == null ? "" : v), 10);
  if (!isFinite(n)) return def;
  return Math.min(Math.max(n, lo), hi);
}

/* ---------------- النص الطويل: تقسيم بدل القص -------------
   قبل كده كان النص بيتقص في السكوت (١٤ ألف للدرس، ٢٠ ألف للوحدة/المذكرة)،
   ومذكرة ٢٠ صفحة كان نص أسئلتها ما بيظهرش. دلوقتي:
   - النص لحد PART_CHARS بيتابعت كله في نداء واحد.
   - الأطول بيتقسم على دفعات (بحد أقصى PART_MAX دفعة)، كل دفعة بتاخد حصة
     من عدد الأسئلة، والنتايج بتتجمع من غير تكرار.
   - لو لسه فيه نص مش داخل (نص أكبر من ٤ دفعات)، العميل بياخد
     truncated_chars ويحذّر المدرس. */
const PART_CHARS = 60000;
const PART_MAX = 4;

function splitText(text: any, size: number, max: number) {
  const flat = String(text == null ? "" : text);
  if (flat.length <= size) return [flat];
  const parts: string[] = [];
  let rest = flat;
  while (rest.length && parts.length < max) {
    if (rest.length <= size) { parts.push(rest); break; }
    let cut = rest.lastIndexOf("\n", size);
    if (cut < size * 0.5) cut = rest.lastIndexOf(". ", size);
    if (cut < size * 0.5) cut = size;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return parts.length ? parts : [flat];
}

/* توحيد النص للمقارنة: تشكيل وحروف عربية وأرقام */
function arNorm(v: any) {
  return String(v == null ? "" : v)
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "")
    .replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/[٠-٩]/g, function (d) { return String("٠١٢٣٤٥٦٧٨٩".indexOf(d)); })
    .replace(/[۰-۹]/g, function (d) { return String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)); })
    .replace(/[^0-9a-z\u0600-\u06FF]+/g, " ")
    .replace(/\s+/g, " ").trim().toLowerCase();
}

function answerTF(v: any) {
  if (v === true || v === 1) return true;
  if (v === false || v === 0) return false;
  const s = arNorm(v);
  if (!s) return null;
  if (/^(صح|صحيح|صواب|true|yes|نعم|1)$/.test(s)) return true;
  if (/^(غلط|خطا|false|no|لا|0)$/.test(s)) return false;
  return null;
}

/* الإجابة لما تيجي حرف أو رقم بدل النص: أ/ب/ج/د أو 1..4 أو a..d */
function answerIndex(v: any, len: number) {
  const raw = String(v == null ? "" : v).trim();
  const letters = "ابجدهوز";
  const at = letters.indexOf(arNorm(raw).charAt(0));
  if (raw.length === 1 && at >= 0 && at < len) return at;
  const latin = "abcde".indexOf(raw.toLowerCase());
  if (raw.length === 1 && latin >= 0 && latin < len) return latin;
  const n = parseInt(arNorm(raw).replace(/[^0-9]/g, ""), 10);
  if (isFinite(n) && n >= 1 && n <= len) return n - 1;
  return -1;
}

/* كلمات مفتاحية: من مصفوفة أو نص مفصول بفاصلة */
function normKeywords(v: any): string[] {
  const arr = Array.isArray(v) ? v
    : (typeof v === "string" ? String(v).split(/[،,\n|؛;]+/) : []);
  const out: string[] = [];
  arr.forEach(function (k: any) {
    const t = String(k == null ? "" : k).replace(/\s+/g, " ").trim();
    if (t.length < 2 || t.length > 60) return;
    const n = arNorm(t);
    if (!n) return;
    if (out.some(function (x) { return arNorm(x) === n; })) return;
    out.push(t);
  });
  return out.slice(0, 8);
}

/* لو الموديل مكتبش كلمات مفتاحية: بناخد أهم كلمات الإجابة النموذجية.
   ده أحسن من سؤال من غير أي أساس للتصحيح الآلي. */
function autoKeywords(text: any): string[] {
  const words = String(text == null ? "" : text).split(/[^\u0621-\u064Aa-zA-Z0-9]+/);
  const out: string[] = [];
  words.forEach(function (w) {
    const t = w.trim();
    const n = arNorm(t);
    if (n.length < 4) return;
    if (KW_STOP.indexOf(n) >= 0) return;
    if (out.some(function (x) { return arNorm(x) === n; })) return;
    out.push(t);
  });
  return out.slice(0, 6);
}

/* بيرجّع أسئلة منظّمة:
     {type:"mcq",text,options,answer}
     {type:"tf",text,options,answer:true|false}
     {type:"essay",text,answer,keywords[]}
     {type:"diagram",text,answer,page,caption,requirements:[{prompt,answer,keywords[]}]}
   وأي سؤال مش مفهوم أو مكرر بيتشال — سؤال بإجابة غلط أسوأ من سؤال ناقص. */
function normExamQuestions(list: any, seen: Set<string>) {
  const out: any[] = [];
  (Array.isArray(list) ? list : []).forEach(function (q: any) {
    const text = String((q && (q.text != null ? q.text : (q.question != null ? q.question : q.q))) || "")
      .replace(/\s+/g, " ").trim();
    if (!text) return;
    const key = arNorm(text);
    if (!key || seen.has(key)) return;
    const type = arNorm(q && q.type);
    const rawAns = q && (q.answer != null ? q.answer : (q.correct != null ? q.correct : q.correct_index));

    /* مقالي */
    if (/essay|مقال|علل|صوب|نتائج|فسر|اشرح/.test(type)) {
      const answer = String((q && (q.model_answer != null ? q.model_answer : (q.answer != null ? q.answer : q.model))) || "")
        .replace(/\s+/g, " ").trim();
      if (answer.length < 4) return;
      let kws = normKeywords(q && (q.keywords != null ? q.keywords : (q.keys != null ? q.keys : q.terms)));
      if (kws.length < 2) kws = autoKeywords(answer);
      if (!kws.length) return;
      seen.add(key);
      out.push({ type: "essay", text: text, answer: answer, keywords: kws });
      return;
    }

    /* رسم */
    if (/diagram|figure|رسم|شكل|صور/.test(type)) {
      const reqs = Array.isArray(q && q.requirements) ? q.requirements
        : (Array.isArray(q && q.parts) ? q.parts : []);
      const parts: any[] = [];
      reqs.forEach(function (r: any) {
        const prompt = String((r && (r.prompt != null ? r.prompt : (r.text != null ? r.text : r.ask))) || "")
          .replace(/\s+/g, " ").trim();
        const answer = String((r && (r.answer != null ? r.answer : (r.model_answer != null ? r.model_answer : r.model))) || "")
          .replace(/\s+/g, " ").trim();
        if (!prompt || answer.length < 3) return;
        let kws = normKeywords(r && (r.keywords != null ? r.keywords : r.keys));
        if (!kws.length) kws = autoKeywords(answer);
        if (!kws.length) return;
        parts.push({ prompt: prompt, answer: answer, keywords: kws });
      });
      if (parts.length < 2) return;
      seen.add(key);
      out.push({
        type: "diagram",
        text: text,
        answer: String((q && (q.model_answer != null ? q.model_answer : (q.answer || ""))) || "").replace(/\s+/g, " ").trim(),
        page: arNum(q && (q.page != null ? q.page : (q.figure_page != null ? q.figure_page : q.p))),
        caption: String((q && (q.caption != null ? q.caption : (q.figure_caption || ""))) || "").replace(/\s+/g, " ").trim(),
        requirements: parts.slice(0, 4)
      });
      return;
    }

    /* صح / غلط */
    const isTF = /tf|true|صح|خطا/.test(type) || (Array.isArray(q && q.options) === false && answerTF(rawAns) != null);
    if (isTF) {
      const a = answerTF(rawAns);
      if (a == null) return;
      seen.add(key);
      out.push({ type: "tf", text: text, options: ["صح", "غلط"], answer: a });
      return;
    }

    /* اختيار من متعدد */
    const opts = (Array.isArray(q && q.options) ? q.options : [])
      .map(function (o: any) { return String(o == null ? "" : o).replace(/\s+/g, " ").trim(); })
      .filter(function (o: string) { return o.length > 0; })
      .slice(0, 4);
    if (opts.length < 2) return;
    const target = arNorm(rawAns);
    let ci = -1;
    for (let i = 0; i < opts.length; i++) {
      if (target && arNorm(opts[i]) === target) { ci = i; break; }
    }
    if (ci < 0) ci = answerIndex(rawAns, opts.length);
    if (ci < 0) return;
    seen.add(key);
    out.push({ type: "mcq", text: text, options: opts, answer: opts[ci] });
  });
  return out;
}

/* توزيع الأسئلة: مفيش أكتر من العدد المطلوب من المقالي والرسومات،
   وأسئلة الرسم لازم تكون من صفحة اتبعتت فعلًا. */
function cleanMix(list: any[], essayWant: number, diagramWant: number, pageNums: number[]) {
  const out: any[] = [];
  let e = 0, d = 0;
  list.forEach(function (q: any) {
    if (q.type === "essay") {
      if (e >= essayWant) return;
      e++;
    } else if (q.type === "diagram") {
      if (d >= diagramWant) return;
      if (q.page == null || pageNums.indexOf(q.page) < 0) return;
      d++;
    }
    out.push(q);
  });
  return out;
}

function examPrompt(body: any, index: number, count: number, want: number,
                    tfWant: number, essayWant: number, diagramWant: number,
                    avoid: string[], pageNums: number[], text?: string, partNote?: string) {
  const focus = EXAM_FOCUS[(index - 1) % EXAM_FOCUS.length];
  const isUnit = !!body.unit;
  const mcqWant = Math.max(4, want - tfWant - essayWant - diagramWant);
  const mix = "عدد الأسئلة: " + want + " سؤال بالظبط، والتوزيع: " +
    mcqWant + " اختيار من متعدد، " + tfWant + " صح/غلط" +
    (essayWant ? "، " + essayWant + " مقالي" : "") +
    (diagramWant ? "، " + diagramWant + " رسم" : "") + ".";
  return [
    "إنت مدرس علوم مصري، وبتعمل امتحان قصير على " + (isUnit ? "وحدة كاملة" : "درس واحد") + " من كتاب الوزارة.",
    (isUnit ? "الوحدة: " : "الدرس: ") + (body.title || ""),
    "الصف: " + (String(body.grade_name || "").trim() || "المرحلة الابتدائية") + ".",
    "الامتحان ده رقم " + index + " من " + count + " على نفس " + (isUnit ? "الوحدة" : "الدرس") +
      "، فلازم يكون مختلف عن التانيين: ركّز على " + focus + ".",
    isUnit
      ? "ده نص دروس الوحدة من الكتاب، وهو المرجع الوحيد اللي تكتب منه. وزّع الأسئلة على الدروس كلها، مش درس واحد بس:"
      : "ده نص الدرس من الكتاب، وهو المرجع الوحيد اللي تكتب منه:",
    String(text != null ? text : (body.body || "")),
    partNote || "",
    mix,
    avoid.length
      ? "أسئلة اتكتبت خلاص (في نفس الامتحان أو في امتحان تاني لنفس " + (isUnit ? "الوحدة" : "الدرس") + ") — ممنوع تتكرر ولا بمعنى قريب: " + avoid.slice(0, 40).join(" | ")
      : "",
    "رجّع JSON بالشكل ده بس:",
    '{"title":"عنوان قصير للامتحان","questions":[' +
      '{"type":"mcq","text":"نص السؤال","options":["أ","ب","ج","د"],"answer":"نص الإجابة الصح زي ما هو في options"},' +
      '{"type":"tf","text":"جملة تقريرية واضحة","answer":true}' +
      (essayWant ? ',{"type":"essay","style":"علل","text":"علل: ...","answer":"الإجابة النموذجية في جملة أو جملتين من النص","keywords":["كلمة","كلمة","كلمة"]}' : '') +
      (diagramWant ? ',{"type":"diagram","text":"الشكل يوضح ...","page":' + (pageNums[0] != null ? pageNums[0] : 1) + ',"caption":"وصف مختصر للشكل","answer":"ملخص الإجابة النموذجية","requirements":[{"prompt":"اكتب أسماء الأجزاء المرقمة (١، ٢، ٣)","answer":"١- ... ٢- ... ٣- ...","keywords":["...","..."]},{"prompt":"اذكر وظيفة الجزء رقم ٢","answer":"...","keywords":["...","..."]}]}' : '') +
      "]}",
    "قواعد:",
    "١) كل سؤال وجوابه من نص " + (isUnit ? "دروس الوحدة" : "الدرس") + " ده. مفيش معلومة من بره النص.",
    "٢) صح/غلط: جملة واحدة واضحة، والإجابة true أو false (بوليَن، مش نص).",
    "٣) اختياري: ٤ اختيارات (٣ لو مش ممكن)، إجابة واحدة صح، والباقي غلط بلا جدال.",
    "٤) ممنوع تكرار سؤال أو معنى سؤال، وممنوع «كل ما سبق» و«مفيش إجابة».",
    "٥) الأسئلة تغطي " + (isUnit ? "دروس الوحدة" : "الدرس") + " من أوله لآخره، مش أول صفحة بس.",
    "٦) الإجابة في answer بنص الاختيار بالحرف زي ما هو مكتوب في options — مش رقم ولا حرف.",
    "٧) من غير ترقيم جوه نص السؤال، ومن غير شرح أو تعليق.",
    essayWant
      ? "٨) المقالي: صيغة السؤال تكون واحدة من " + ESSAY_STYLES.join(" — ") +
        "، وكل سؤال ياخد صيغة مختلفة. الإجابة النموذجية من النص في ١-٣ جمل، والكلمات المفتاحية من ٣ لـ ٦ كلمات موجودة في الإجابة النموذجية."
      : "",
    essayWant
      ? "٩) السؤال المقالي بيقيس الفهم والسبب والنتيجة مش الحفظ: «علل» يعني اذكر السبب، و«صوب الخطأ» يعني اكتب التصحيح، و«ما النتائج المترتبة على» يعني اذكر النتيجة أو النتائج."
      : "",
    diagramWant
      ? "١٠) أسئلة الرسم من صور صفحات الكتاب المرفقة بس. رقم الصفحة في page لازم يكون واحد من: " +
        pageNums.join("، ") + "."
      : "",
    diagramWant
      ? "١١) كل سؤال رسم له requirements من ٢ لـ ٣ متطلبات: الأول تسمية الأجزاء المرقمة، والتاني وظيفة جزء معيّن أو استنتاج منه. الأرقام في المطلوب تكون نفس الأرقام اللي على الرسم بالظبط. لو الرسم مش مرقّم، اكتب «الأجزاء المشار إليها بالأسهم» واستخدم أسماءها."
      : "",
    diagramWant
      ? "١٢) متطلب الرسم يتجاوب في سطر أو سطرين، وإجابته النموذجية محددة (اسم الجزء، أو وظيفته) مش كلام عام."
      : "",
    "١٣) رجّع JSON بس، من غير أي كلام قبله ولا بعده."
  ].filter(Boolean).join("\n");
}

/* القلب المشترك: درس واحد أو وحدة كاملة — نفس الحاجز ونفس التنظيم */
async function examCore(key: string, body: any, mode: string) {
  const want = clampInt(body.questions, EXAM_MIN_Q, EXAM_MAX_Q, EXAM_DEF_Q);
  const count = clampInt(body.count, 2, 5, EXAM_DEF_COUNT);
  const index = clampInt(body.index, 1, count, 1);
  let tfWant = Math.max(5, Math.round(want * 0.35));
  let essayWant = clampInt(body.essay, 0, 8, 0);
  let diagramWant = clampInt(body.diagram, 0, 6, 0);

  /* لازم يفضل ٤ اختياري على الأقل */
  while (tfWant + essayWant + diagramWant > want - 4) {
    if (essayWant > 0) essayWant--;
    else if (diagramWant > 0) diagramWant--;
    else if (tfWant > 5) tfWant--;
    else break;
  }

  const pages = (Array.isArray(body.pages) ? body.pages : [])
    .filter(function (p: any) { return p && p.image; })
    .slice(0, 3);
  const pageNums = pages.map(function (p: any) { return arNum(p.n); })
    .filter(function (n: any) { return n != null; }) as number[];
  if (!pages.length || !pageNums.length) diagramWant = 0;

  const avoid = (Array.isArray(body.avoid) ? body.avoid : [])
    .map(function (s: any) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); })
    .filter(Boolean);

  const images = diagramWant ? pages.map(function (p: any) { return p.image; }) : null;

  /* النص الكامل: نداء واحد لحد PART_CHARS، وبعده دفعات — مش قص في السكوت */
  const fullText = String(body.body || "");
  const parts = splitText(fullText, PART_CHARS, PART_MAX);
  const partCount = parts.length;
  const usedChars = parts.reduce(function (a, p) { return a + p.length; }, 0);
  const fixed = essayWant + diagramWant;
  const perPart = partCount === 1
    ? want
    : Math.max(6, Math.ceil(Math.max(0, want - fixed) / partCount));

  const buckets: any[][] = [];
  for (let p = 0; p < partCount; p++) {
    /* المقالي والرسم في الدفعة الأولى بس: المقالي عشان تفضل صيغها متنوعة،
       والرسم عشان صور الصفحات بتتبعت مرة واحدة. */
    const pWant = perPart + (p === 0 ? fixed : 0);
    let pTf = Math.max(2, Math.round(pWant * 0.35));
    let pEssay = p === 0 ? essayWant : 0;
    let pDiagram = p === 0 ? diagramWant : 0;
    while (pTf + pEssay + pDiagram > pWant - 4) {
      if (pEssay > 0) pEssay--;
      else if (pDiagram > 0) pDiagram--;
      else if (pTf > 2) pTf--;
      else break;
    }
    const partBody = Object.assign({}, body, { body: parts[p] });
    const partNote = partCount > 1
      ? "ملاحظة: ده الجزء " + (p + 1) + " من " + partCount + " من نص " +
        (body.unit ? "دروس الوحدة" : "الدرس") + " — اكتب أسئلتك من الجزء ده بالظبط."
      : "";
    const partImages = p === 0 ? images : null;
    let got: any[] = [];
    /* لو الموديل رجّع أقل من المطلوب، محاولة تانية قبل ما نكمل */
    for (let attempt = 0; attempt < 2; attempt++) {
      const prompt = examPrompt(partBody, index, count, pWant, pTf, pEssay, pDiagram, avoid, pageNums, parts[p], partNote);
      const out = await gemini(key, prompt, partImages, { temperature: 0.55, maxTokens: 8192 });
      got = normExamQuestions(out && out.questions, new Set<string>());
      got = cleanMix(got, pEssay, pDiagram, pageNums);
      if (got.length >= Math.min(pWant, EXAM_MIN_Q)) break;
    }
    got.forEach(function (q: any) { if (q && q.text) avoid.push(q.text); });
    buckets.push(got);
  }

  /* دمج الدفعات من غير تكرار، وبتوزيع بالتناوب عشان كل جزء من النص يبقى
     له أسئلة في الامتحان حتى لو العدد الكلي أقل من المطلوب */
  const seen = new Set<string>();
  const questions: any[] = [];
  const maxLen = buckets.reduce(function (a, b) { return Math.max(a, b.length); }, 0);
  for (let i = 0; i < maxLen; i++) {
    for (let p = 0; p < buckets.length; p++) {
      const q = buckets[p][i];
      if (!q || !q.text) continue;
      const k = arNorm(q.text);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      questions.push(q);
    }
  }
  if (!questions.length) throw Object.assign(new Error("الامتحان رجع فاضي"), { code: "truncated" });

  const tf = questions.filter(function (q) { return q.type === "tf"; }).length;
  const es = questions.filter(function (q) { return q.type === "essay"; }).length;
  const dg = questions.filter(function (q) { return q.type === "diagram"; }).length;
  const title = String((body.title || "").trim());

  let examTitle: string;
  if (mode === "unit") {
    examTitle = count > 1
      ? "امتحان الوحدة " + index + " من " + count
      : "امتحان الوحدة — " + title;
  } else {
    examTitle = count > 1 ? "امتحان " + index + " من " + count : "امتحان " + title;
  }

  return {
    exam: { title: examTitle.slice(0, 120), questions: questions },
    stats: {
      index: index,
      count: count,
      questions: questions.length,
      mcq: questions.length - tf - es - dg,
      tf: tf,
      essay: es,
      diagram: dg,
      short: questions.length < EXAM_MIN_Q,
      parts: partCount,
      chars: fullText.length,
      used_chars: usedChars,
      truncated_chars: Math.max(0, fullText.length - usedChars),
      model: LAST_MODEL
    }
  };
}

async function exam(key: string, body: any) {
  refuseIfNoText(body);
  return examCore(key, body, "lesson");
}

/* امتحان الوحدة: نفس التوليد، بس من نص دروس الوحدة كلها.
   كل درس بيعدّي على نفس حاجز «ده نص الدرس فعلًا»، والدرس اللي نصه مش نص
   درس بيتشال ومش بيتولّد منه حاجة — والمدرس بيشوف في الإحصاءات كام درس اتشال. */
async function unitExam(key: string, body: any) {
  const lessons = (Array.isArray(body.lessons) ? body.lessons : [])
    .map(function (l: any) {
      return { title: String((l && l.title) || "").trim(), body: String((l && l.body) || "") };
    })
    .filter(function (l: any) { return l.title || l.body; });

  if (!lessons.length) {
    throw Object.assign(new Error("الوحدة دي ملهاش دروس بنص — افتح شاشة المراجعة وكمّل نص الدروس الأول"),
      { code: "no_text" });
  }

  const good: any[] = [];
  const skipped: any[] = [];
  lessons.forEach(function (l: any) {
    const bad = bodyProblem(l.title, l.body);
    if (bad) skipped.push({ title: l.title, why: bad });
    else good.push(l);
  });

  if (!good.length) {
    throw Object.assign(
      new Error("كل دروس الوحدة نصها مش نص درس (" + skipped.map(function (s) { return s.title; }).join("، ") + ")"),
      { code: "no_text" }
    );
  }

  const text = good.map(function (l: any) { return "— " + l.title + " —\n" + l.body; }).join("\n\n");
  const merged = Object.assign({}, body, {
    title: String(body.unit_title || body.title || "").trim(),
    body: text,
    unit: true
  });

  const res: any = await examCore(key, merged, "unit");
  res.stats.lessons = good.length;
  res.stats.skipped_lessons = skipped;
  return res;
}

/* ---------------- فصل الأسئلة عن الإجابات في مذكرة ----------------
   المدرس بيرفع مذكرة أسئلة (من كتاب أو من إعداده). النص بيتقرا في المتصفح،
   والنداء ده بيفصل الأسئلة عن إجاباتها: كل سؤال عنصر واحد، وإجابته من
   المذكرة بالحرف. الإجابات بتتحفظ للمدرس بس، والطالب بيشوف الأسئلة لوحدها.
   لو المذكرة مفيهاش إجابات، بنقول كده بصراحة بدل ما نخترع إجابات. */

const MEMO_MAX_Q = 200;

function normMemoQuestions(list: any) {
  const out: any[] = [];
  const seen = new Set<string>();
  (Array.isArray(list) ? list : []).forEach(function (q: any) {
    const text = String((q && (q.text != null ? q.text : (q.question != null ? q.question : q.q))) || "")
      .replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    if (text.length < 8) return;
    const key = arNorm(text);
    if (!key || seen.has(key)) return;
    seen.add(key);
    const answer = String((q && (q.answer != null ? q.answer : (q.a != null ? q.a : q.model_answer))) || "").trim();
    out.push({
      text: text.slice(0, 2000),
      answer: answer.slice(0, 4000),
      page: arNum(q && (q.page != null ? q.page : q.p))
    });
  });
  return out.slice(0, MEMO_MAX_Q);
}

async function memoQuestions(key: string, body: any) {
  const text = String(body.text || "").trim();
  if (text.length < 80) {
    throw Object.assign(new Error("نص المذكرة قصير أوي — يمكن الملف صور من غير نص مقروء"), { code: "no_text" });
  }
  /* مذكرة طويلة بتتقسم على دفعات بدل ما أول ٢٠ ألف حرف بس هو اللي يتقرا */
  const parts = splitText(text, PART_CHARS, PART_MAX);
  const all: any[] = [];
  const seen = new Set<string>();
  let answersFound = false;
  let truncatedFlag = false;
  for (let p = 0; p < parts.length; p++) {
    const prompt = [
      "إنت بتقرا مذكرة أسئلة مدرسية (من كتاب الوزارة أو من إعداد المدرس) عشان تفصل الأسئلة عن إجاباتها.",
      "المذكرة: " + (body.title || ""),
      parts.length > 1
        ? "ده الجزء " + (p + 1) + " من " + parts.length + " من نص المذكرة، وهو المرجع الوحيد في النداء ده:"
        : "ده نص المذكرة، وهو المرجع الوحيد:",
      parts[p],
      "رجّع JSON بالشكل ده بس:",
      '{"answers_found":true,"questions":[{"text":"نص السؤال زي ما هو","answer":"الإجابة زي ما هي في المذكرة","page":12}]}',
      "قواعد:",
      "١) كل سؤال في المذكرة يتحوّل لعنصر واحد. ممنوع تألّف أسئلة جديدة أو تحذف سؤال.",
      "٢) الإجابة تكون من المذكرة بالحرف — من «الإجابة:» أو «ج:» أو السطر اللي تحت السؤال.",
      "٣) لو المذكرة مفيهاش إجابات، رجّع answers_found:false و answer فاضي في كل سؤال. ممنوع تخترع إجابة.",
      "٤) الاختياري من متعدد: نص السؤال كامل بالاختيارات في text، والإجابة في answer بنص الاختيار الصح.",
      "٥) page = رقم الصفحة اللي السؤال فيها لو مكتوب في النص، وإلا null.",
      "٦) من غير أي شرح أو تعليق، وJSON بس."
    ].join("\n");
    const out = await gemini(key, prompt, null, { temperature: 0.2, maxTokens: 8192 });
    if (out && out.truncated) truncatedFlag = true;
    const got = normMemoQuestions(out && out.questions);
    got.forEach(function (q: any) {
      const k = arNorm(q.text);
      if (!k || seen.has(k)) return;
      seen.add(k);
      if (q.answer) answersFound = true;
      all.push(q);
    });
  }
  const questions = all.slice(0, MEMO_MAX_Q);
  if (!questions.length) {
    throw Object.assign(new Error("مفيش أسئلة اتقرأت من المذكرة — جرّب مذكرة أوضح أو ارفعها تاني"),
      { code: "no_questions" });
  }
  const withAnswers = questions.filter(function (q: any) { return q.answer.length > 0; }).length;
  const usedChars = parts.reduce(function (a, p) { return a + p.length; }, 0);
  return {
    questions: questions,
    answers_found: answersFound || withAnswers > 0,
    stats: {
      questions: questions.length,
      with_answers: withAnswers,
      model: LAST_MODEL,
      parts: parts.length,
      chars: text.length,
      used_chars: usedChars,
      truncated_chars: Math.max(0, text.length - usedChars),
      truncated: truncatedFlag
    }
  };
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
      /* امتحان واحد في النداء: exam للمهلة الجديدة، و title/questions فوق
         عشان أي نسخة قديمة من الصفحة تفضل شغالة. */
      const ex = await exam(key, body);
      return json({ ok: true, title: ex.exam.title, questions: ex.exam.questions, exam: ex.exam, stats: ex.stats });
    }
    if (action === "memo_questions") {
      return json(Object.assign({ ok: true }, await memoQuestions(key, body)));
    }
    if (action === "unit_exam") {
      /* امتحان وحدة: بياخد دروس الوحدة كلها، بيعدّي كل درس على الحاجز،
         وبيكتب من مجموع النص. نفس رد exam بالظبط. */
      const ex = await unitExam(key, body);
      return json({ ok: true, title: ex.exam.title, questions: ex.exam.questions, exam: ex.exam, stats: ex.stats });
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

