/* =========================================================
   استيراد كتاب الوزارة
   ---------------------------------------------------------
   EDU_BOOK.mount(view)  ← شاشة الاستيراد كاملة (للمدرس بس)

   الدفعات بتباعد بينها عشان حد Gemini المجاني (١٥ طلب/دقيقة لكل موديل)،
   والتحليل اللي بيقف بيحفظ اللي اتقرأ وبيكمّل من مكانه.

   الخطوات: رفع PDF ← تحليل (pdf.js + Gemini) ← مراجعة الشجرة
   ← (اختياري) استخراج نص الصفحات المصوّرة لكل درس ← اعتماد وكتابة
   في قاعدة البيانات ← مذكرة/امتحان لكل درس.

   مفيش مفتاح في المتصفح: النداء بيروح لدالة الحافة book،
   وهي اللي بتقرا مفتاح Gemini من الأسرار/ai_config.
   ========================================================= */
(function () {
  "use strict";
  var E = window.EDU, API = E.API, esc = E.esc, icon = E.icon, toast = E.toast;

  var PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
  var TEXT_MIN = 40;          /* أقل من كده الصفحة تعتبر صورة مسكانر */
  var TEXT_PER_CALL = 8;      /* صفحات نص في النداء الواحد */
  var IMG_PER_CALL = 2;       /* صفحات صور في النداء الواحد */
  var IMG_SCALE = 2.0;        /* دقة رسم صفحة المسكانر — ١.٦ كانت بتضيّع عناوين الدروس */
  var IMG_QUALITY = 0.82;
  var IMG_BYTES_MAX = 1200000; /* أقصى حجم صور في النداء الواحد (حروف base64) */

  /* حد Gemini المجاني ١٥ طلب في الدقيقة لكل موديل. الدفعات كانت بتتبعت ورا
     بعض على طول، فكتاب ٣٣ دفعة كان بيخبط في الحد عند الدفعة ١٧ ويرجع خطأ.
     بقى فيه فاصل بين النداءات، والنداء اللي الدالة تقول عليه «استنى» بيستنى
     المدة اللي جوجل بيقولها ويعيد نفس الدفعة بدل ما التحليل كله يفشل. */
  var PACE_GAP_MS = 4300;        /* أقل فاصل بين بداية نداء وبداية اللي بعده */
  var PACE_WINDOW_MS = 60000;
  var PACE_MAX_IN_WINDOW = 13;   /* أقل من ١٥ بهامش أمان */
  var PACE_MAX_WAIT_MS = 120000;
  var QUOTA_TRIES = 3;           /* كام مرة نستنى ونعيد نفس الدفعة قبل ما نوقف */

  var S = {
    step: 1,
    file: null,
    pdf: null,
    title: "",
    gradeId: "",
    term: "term1",
    chapters: [],
    pages: [],
    busy: false,
    msg: "",
    err: "",
    result: null,
    importId: null,
    memos: {},
    memoBusy: false,
    memoDone: {},
    examBusy: false,
    examStopped: false,
    gradeLabel: "",
    examDone: {},
    examCount: 3,
    examQ: 20,
    examEssay: 3,
    examDiagram: 2,
    unitDone: {},
    unitBusy: false,
    unitExamCount: 2,
    unitExamQ: 20,
    unitEssay: 4,
    unitDiagram: 2,
    pageNote: null,
    ocrBusy: false,
    restored: false, /* الحالة دي مكمّلة من حفظ على الجهاز */
    stop: null,      /* الدفعة اللي التحليل وقف عندها — الباقي منها بيكمّل */
    orphans: []
  };

  var TERMS = { term1: "الفصل الدراسي الأول", term2: "الفصل الدراسي الثاني" };

  function sampleTree() {
    return [
      { title: "الطبيعة من حولنا", page: 6, page_to: 25, lessons: [
        { number: "١-١", title: "نبحث عن الكائنات الحية", page: 7 },
        { number: "١-٢", title: "البيئة والكائنات الحية", page: 13 }
      ] },
      { title: "كيف تنمو الحشرات؟", page: 26, page_to: 35, lessons: [
        { number: "٢-١", title: "مراحل نمو الحشرات", page: 27 }
      ] },
      { title: "كيف تنمو النباتات؟", page: 36, page_to: 49, lessons: [
        { number: "٣-١", title: "مراحل نمو النبات", page: 37 }
      ] },
      { title: "خصائص الضوء", page: 50, page_to: 67, lessons: [
        { number: "٤-١", title: "مصادر الضوء", page: 51 }
      ] },
      { title: "خصائص الصوت", page: 68, page_to: 77, lessons: [
        { number: "٥-١", title: "مصادر الصوت", page: 69 }
      ] },
      { title: "قوة الرياح", page: 78, page_to: 83, lessons: [
        { number: "٦-١", title: "الرياح والقوارب", page: 79 }
      ] },
      { title: "قوة المطاط", page: 84, page_to: 91, lessons: [
        { number: "٧-١", title: "المطاط والقوة", page: 85 }
      ] },
      { title: "التربة والماء والحياة في مصر", page: 92, page_to: 105, lessons: [
        { number: "٨-١", title: "أنواع التربة", page: 93 }
      ] }
    ];
  }

  /* ---------------- أدوات ---------------- */
  function grades() {
    if (E.LIVE) return API.listGrades().catch(function () { return []; });
    return API.listGrades();
  }
  function termLabel(t) { return TERMS[t] || TERMS.term1; }
  var AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
  var FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

  /* أرقام الصفحات اللي جاية من الكتاب بتيجي عربي-هندي كتير (٥١)، وparseInt
     لوحده بيرجّع null عليها — فالدرس كان بيتحسب «من غير صفحة» ويتزق في أول
     الكتاب. بنوحّد الأرقام الأول وبعدين نقرا. */
  function toLatinDigits(s) {
    return String(s == null ? "" : s)
      .replace(/[٠-٩]/g, function (d) { return String(AR_DIGITS.indexOf(d)); })
      .replace(/[۰-۹]/g, function (d) { return String(FA_DIGITS.indexOf(d)); });
  }

  /* رقم صفحة من أي شكل: ٥١ أو "٥١" أو "صفحة ٥١" أو "51" */
  function num(v) {
    if (v == null || v === "") return null;
    if (typeof v === "number") return isFinite(v) ? Math.round(v) : null;
    var m = toLatinDigits(v).match(/[0-9]+/);
    if (!m) return null;
    var x = parseInt(m[0], 10);
    return isFinite(x) ? x : null;
  }

  function setMsg(m, bad) { S.msg = m || ""; S.err = bad ? m || "" : ""; paintMsg(); }
  function paintMsg() {
    var b = document.getElementById("bkMsg");
    if (!b) return;
    b.innerHTML = S.msg ? '<div class="bk-note' + (S.err ? " bad" : "") + '">' +
      (S.busy ? '<span class="spinner sm"></span>' : "") + esc(S.msg) + "</div>" : "";
  }

  /* ---------------- تنظيم سرعة النداءات ----------------
     كل نداء للذكاء الاصطناعي بيعدّي من هنا. الفاصل بيمنع الخبط في حد
     Gemini المجاني، والانتظار بيتكتب في سطر بيعدّ الثواني عشان مايبقاش
     شبه التعليق. */
  var callStarts = [];

  function paceWaitMs() {
    var now = Date.now();
    callStarts = callStarts.filter(function (t) { return now - t < PACE_WINDOW_MS; });
    var wait = 0;
    if (callStarts.length) {
      wait = Math.max(wait, callStarts[callStarts.length - 1] + PACE_GAP_MS - now);
    }
    if (callStarts.length >= PACE_MAX_IN_WINDOW) {
      wait = Math.max(wait, callStarts[0] + PACE_WINDOW_MS + 400 - now);
    }
    return Math.min(Math.max(0, wait), PACE_MAX_WAIT_MS);
  }

  function pause(label, ms) {
    if (!(ms > 0)) return Promise.resolve();
    var end = Date.now() + ms;
    return new Promise(function (res) {
      (function tick() {
        var left = end - Date.now();
        if (left <= 0) { res(); return; }
        setMsg(label + " (" + Math.ceil(left / 1000) + " ثانية)…");
        setTimeout(tick, Math.min(500, left));
      })();
    });
  }

  function rateStop(r) {
    var e = new Error((r && r.error) || "حد استخدام Gemini قفل دلوقتي");
    e.rate = true;
    e.retry_after = num(r && r.retry_after) || 30;
    return e;
  }

  /* بيفصل بين النداءات، ولو الحد قفل بيستنى المدة اللي الدالة رجّعتها
     ويعيد نفس الدفعة (مش الكتاب من الأول) */
  function aiCall(action, payload, head, tries) {
    var left = tries == null ? QUOTA_TRIES : tries;
    function again(r) {
      if (left <= 0) throw rateStop(r);
      left--;
      var secs = Math.max(5, Math.min(num(r && r.retry_after) || 15, 120));
      return pause(head + " · حد الاستخدام قفل، بستنى", secs * 1000).then(once);
    }
    function once() {
      var w = paceWaitMs();
      return pause(w ? head + " · بستنى شوية عشان حد الاستخدام" : "", w).then(function () {
        setMsg(head);
        callStarts.push(Date.now());
        return API.bookAI(action, payload);
      }).then(function (r) {
        if (r && r.ok === false && r.code === "rate_limited") return again(r);
        return r;
      }, function (e) {
        var d = e && e.data;
        if (d && d.code === "rate_limited") return again(d);
        throw e;
      });
    }
    return once();
  }

  /* ---------------- الشاشة ---------------- */
  /* على الموبايل صف الدرس بيلفّ بدل ما حقل العنوان يتزقّ ويبقى مش مقروء.
     الستايل ده للشاشة دي بس ومش بيلمس باقي المنصة. */
  function ensureCss() {
    if (!document.head || document.getElementById("bkCss")) return;
    var st = document.createElement("style");
    st.id = "bkCss";
    st.textContent = "@media (max-width:560px){" +
      ".bk-lessons{padding-inline-start:6px}" +
      ".bk-lesson{flex-wrap:wrap;row-gap:6px}" +
      ".bk-lesson > .bk-in:not(.sm):not(.num){flex:1 1 120px;min-width:120px}" +
      ".bk-ch-head{flex-wrap:wrap}" +
      "}";
    document.head.appendChild(st);
  }

  /* ---------------- حفظ حالة الاستيراد ----------------
     الاستيراد كله كان في الذاكرة: لو الصفحة اتقفلت أو النت فصل بعد التحليل،
     المدرس كان لازم يرفع الكتاب ويحلله من أول وجديد (ونداءات الذكاء
     الاصطناعي بتتحسب عليه). دلوقتي الشجرة ونصوص الصفحات واللي اتولد
     بيتحفظوا في المتصفح (IndexedDB، مش localStorage عشان الكتب الكبيرة)،
     وبيتعرض «استكمل» لما يرجع. الملف نفسه مش بيتحفظ — للـOCR وللصور
     بيرفع الكتاب تاني، والباقي بيكمّل من المحفوظ. */
  var IDB_NAME = "edu_book_import";
  var IDB_STORE = "state";
  var IDB_KEY = "current";

  function idbOpen() {
    return new Promise(function (res, rej) {
      if (!window.indexedDB) return rej(new Error("مفيش IndexedDB"));
      var r = window.indexedDB.open(IDB_NAME, 1);
      r.onupgradeneeded = function () {
        try { r.result.createObjectStore(IDB_STORE); } catch (e) {}
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error || new Error("IDB")); };
    });
  }

  function idbPut(key, val) {
    return idbOpen().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(val, key);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { rej(tx.error); };
      });
    }).catch(function () { return false; });
  }

  function idbGet(key) {
    return idbOpen().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction(IDB_STORE, "readonly");
        var rq = tx.objectStore(IDB_STORE).get(key);
        rq.onsuccess = function () { res(rq.result || null); };
        rq.onerror = function () { rej(rq.error); };
      });
    }).catch(function () { return null; });
  }

  function idbDel(key) {
    return idbOpen().then(function (db) {
      return new Promise(function (res) {
        var tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).delete(key);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { res(false); };
      });
    }).catch(function () { return false; });
  }

  var saveTimer = null;

  function snapshot() {
    return {
      v: 1,
      at: new Date().toISOString(),
      title: S.title || "",
      gradeId: S.gradeId || "",
      gradeLabel: S.gradeLabel || "",
      term: S.term || "term1",
      step: S.step,
      importId: S.importId || null,
      chapters: S.chapters || [],
      pages: S.pages || [],
      pageCount: S.pageCount || 0,
      result: S.result || null,
      memoDone: S.memoDone || {},
      examDone: S.examDone || {},
      unitDone: S.unitDone || {},
      savedIds: S.savedIds || null,
      cleared: S.cleared || 0,
      pageNote: S.pageNote || null,
      fileName: (S.file && S.file.name) || ""
    };
  }

  /* بنحفظ بعد كل خطوة كبيرة — مش بعد كل حرف */
  function saveState(now) {
    if (!S.chapters || !S.chapters.length) return Promise.resolve(false);
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    if (!now) {
      return new Promise(function (res) {
        saveTimer = setTimeout(function () {
          saveTimer = null;
          idbPut(IDB_KEY, snapshot()).then(res);
        }, 1200);
      });
    }
    return idbPut(IDB_KEY, snapshot());
  }

  function dropState() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    return idbDel(IDB_KEY);
  }

  function restoreState(snap) {
    S.title = snap.title || "";
    S.gradeId = snap.gradeId || "";
    S.gradeLabel = snap.gradeLabel || "";
    S.term = snap.term || "term1";
    S.importId = snap.importId || null;
    S.chapters = snap.chapters || [];
    S.pages = snap.pages || [];
    S.pageCount = snap.pageCount || 0;
    S.result = snap.result || null;
    S.memoDone = snap.memoDone || {};
    S.examDone = snap.examDone || {};
    S.unitDone = snap.unitDone || {};
    S.savedIds = snap.savedIds || null;
    S.cleared = snap.cleared || 0;
    S.pageNote = snap.pageNote || null;
    S.pdf = null;              /* الملف نفسه مش محفوظ */
    S.restored = true;
    S.busy = false;
    S.stop = null;
    S.step = snap.step === 4 ? 4 : 3;
  }

  /* سطر «فيه استيراد محفوظ» فوق شاشة الرفع */
  function resumeHtml(snap) {
    var d = "";
    try {
      d = new Date(snap.at).toLocaleString("ar-EG", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
    } catch (e) { d = String(snap.at || ""); }
    var lessons = 0;
    (snap.chapters || []).forEach(function (c) { lessons += (c.lessons || []).length; });
    return '<div class="bk-card" id="bkResume" style="border-color:var(--brand)">' +
      '<div class="bk-review-head"><div><b>فيه استيراد محفوظ</b><span>' +
        esc(snap.title || "كتاب") + " · " + esc(d) + "</span></div>" +
        '<span class="bk-pill ok">' + (snap.chapters || []).length + " فصل · " + lessons + " درس</span></div>" +
      '<p class="small muted" style="line-height:1.9;margin:8px 0">التحليل اللي عملته قبل كده محفوظ على الجهاز — تقدر تكمّل من مكانه من غير ما تحلل الكتاب تاني.</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="btn btn-primary" id="bkResumeGo" style="flex:1">استكمل الاستيراد</button>' +
        '<button class="btn btn-ghost" id="bkResumeDrop">ابدأ من جديد</button>' +
      "</div></div>";
  }

  function bindResume(snap) {
    var go = document.getElementById("bkResumeGo");
    if (go) go.onclick = function () {
      restoreState(snap);
      var box = document.getElementById("bkResume");
      if (box) box.remove();
      drawStep();
      toast("كمّلنا من الاستيراد المحفوظ");
    };
    var drop = document.getElementById("bkResumeDrop");
    if (drop) drop.onclick = function () {
      if (!confirm("تمسح الاستيراد المحفوظ وتبدأ من الأول؟")) return;
      dropState().then(function () {
        var box = document.getElementById("bkResume");
        if (box) box.remove();
        toast("اتمسح");
      });
    };
  }

  function mount(view) {
    ensureCss();
    S.step = 1; S.chapters = []; S.result = null; S.msg = ""; S.err = ""; S.pages = [];
    S.chunkStats = []; S.chunksTotal = 0; S.pagesRead = 0; S.pageCount = 0; S.ocrBusy = false;
    S.stop = null; S.orphans = []; callStarts = []; S.restored = false;
    S.memoBusy = false; S.memoDone = {}; S.pageNote = null; S.pdf = null;
    S.examBusy = false; S.examStopped = false; S.examDone = {};
    S.unitDone = {}; S.unitBusy = false;
    view.innerHTML = '<div class="bk-wrap"><div class="bk-head">' +
      '<div><b>استيراد كتاب الوزارة</b><span>ارفع الكتاب ← نقرا الفصول والدروس ← تراجعها ← تدخلها المنصة</span></div>' +
      '<span class="bk-pill">للمدرس فقط</span></div>' +
      '<div id="bkBody"></div><div id="bkMsg"></div></div>';
    drawStep();
    /* استيراد محفوظ من مرة قبل كده؟ بنعرضه ونخلي المدرس يختار */
    idbGet(IDB_KEY).then(function (snap) {
      if (!snap || !snap.chapters || !snap.chapters.length) return;
      if (S.chapters.length) return;
      var body = document.getElementById("bkBody");
      if (!body || S.step !== 1) return;
      body.insertAdjacentHTML("afterbegin", resumeHtml(snap));
      bindResume(snap);
    });
  }

  function drawStep() {
    var body = document.getElementById("bkBody");
    if (!body) return;
    if (S.step === 1) return drawUpload(body);
    if (S.step === 3) return drawReview(body);
    if (S.step === 4) return drawResult(body);
    drawUpload(body);
  }

  /* ---------------- ١) الرفع ---------------- */
  function drawUpload(body) {
    body.innerHTML = '<div class="bk-card">' +
      '<div class="field"><label>ملف الكتاب (PDF)</label>' +
        '<div class="up-box"><input type="file" id="bkFile" accept="application/pdf,.pdf">' +
        '<label for="bkFile"><span class="ic">' + icon("upload", 22) + "</span>اختار ملف الـPDF</label></div>" +
        '<div class="hint" id="bkFileName">' + (S.file ? esc(S.file.name) : "أي حجم — الملف بيتقرا في المتصفح على دفعات، مش بيتبعت مرة واحدة.") + "</div>" +
      "</div>" +
      '<div class="field-row"><div class="field"><label>الصف</label><select id="bkGrade"><option value="">— اختار —</option></select></div>' +
      '<div class="field"><label>الفصل الدراسي</label><select id="bkTerm">' +
        '<option value="term1">الفصل الدراسي الأول</option><option value="term2">الفصل الدراسي الثاني</option>' +
      "</select></div></div>" +
      '<button class="btn btn-primary btn-block" id="bkGo">' + icon("upload", 18) + " ابدأ التحليل</button>" +
      (!E.LIVE ? '<button class="btn btn-ghost btn-block" id="bkDemo" style="margin-top:8px">تجربة ببنية جاهزة (وضع المعاينة)</button>' : "") +
      '<p class="small muted" style="margin-top:10px;line-height:1.9">المتصفح بيستخرج نص كل صفحة، ولو الصفحة صورة (كتاب مسكانر) بتبعت صورة للذكاء الاصطناعي. ' +
      "النتيجة بتظهر لك للمراجعة قبل أي كتابة في قاعدة البيانات.</p>" +
      "</div>";

    grades().then(function (list) {
      var sel = document.getElementById("bkGrade");
      if (!sel) return;
      (list || []).forEach(function (g) {
        var o = document.createElement("option");
        o.value = g.id; o.textContent = g.name;
        if (S.gradeId === g.id) o.selected = true;
        sel.appendChild(o);
      });
    }).catch(function () {});

    var f = document.getElementById("bkFile");
    if (f) f.onchange = function () {
      S.file = f.files && f.files[0] ? f.files[0] : null;
      var n = document.getElementById("bkFileName");
      if (n) n.textContent = S.file ? S.file.name + " · " + Math.round(S.file.size / 1024 / 1024 * 10) / 10 + " م.ب" : "";
    };
    document.getElementById("bkGo").onclick = function () {
      var gsel = document.getElementById("bkGrade");
      S.gradeId = gsel.value;
      S.gradeLabel = (gsel.selectedOptions && gsel.selectedOptions[0]) ? gsel.selectedOptions[0].textContent : "";
      S.term = document.getElementById("bkTerm").value;
      if (!S.gradeId) { toast("اختار الصف الأول"); return; }
      if (!S.file) { toast("اختار ملف الكتاب"); return; }
      S.title = S.file.name.replace(/\.pdf$/i, "");
      analyse();
    };
    var dm = document.getElementById("bkDemo");
    if (dm) dm.onclick = function () {
      var gsel2 = document.getElementById("bkGrade");
      S.gradeId = gsel2.value;
      S.gradeLabel = (gsel2.selectedOptions && gsel2.selectedOptions[0]) ? gsel2.selectedOptions[0].textContent : "";
      S.term = document.getElementById("bkTerm").value;
      if (!S.gradeId) { toast("اختار الصف الأول"); return; }
      S.title = "العلوم — ابتدائي ٣";
      S.chapters = sampleTree();
      S.step = 3;
      drawStep();
      saveState(true);
    };
  }

  /* ---------------- ٢) التحليل ---------------- */
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    return new Promise(function (res, rej) {
      var s = document.createElement("script");
      s.src = PDFJS + "pdf.min.js";
      s.onload = function () {
        if (!window.pdfjsLib) return rej(new Error("مكتبة قراءة الـPDF مش اشتغلت"));
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js";
        res(window.pdfjsLib);
      };
      s.onerror = function () { rej(new Error("مش قادر أحمّل مكتبة قراءة الـPDF — اتأكد من الإنترنت")); };
      document.head.appendChild(s);
    });
  }

  function pageImage(page) {
    var vp = page.getViewport({ scale: IMG_SCALE });
    var c = document.createElement("canvas");
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    return page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise.then(function () {
      var b64 = c.toDataURL("image/jpeg", IMG_QUALITY).split(",")[1];
      /* لو الصفحة طلعت تخينة أوي ننزّل الجودة شوية بدل ما النداء يترفض */
      if (b64.length > 900000) b64 = c.toDataURL("image/jpeg", 0.66).split(",")[1];
      return b64;
    });
  }

  function analyse() {
    S.busy = true;
    setMsg("جاري قراءة الملف…");
    loadPdfJs().then(function (lib) {
      return S.file.arrayBuffer().then(function (buf) {
        return lib.getDocument({ data: buf }).promise;
      });
    }).then(function (pdf) {
      S.pdf = pdf;   /* بيفضل محمّل عشان أشكال المذكرة ترسم منه */
      S.pages = [];
      var chain = Promise.resolve();
      for (var i = 1; i <= pdf.numPages; i++) {
        (function (n) {
          chain = chain.then(function () {
            return pdf.getPage(n).then(function (page) {
              return page.getTextContent().then(function (tc) {
                var text = (tc.items || []).map(function (it) { return it.str; }).join(" ").replace(/\s+/g, " ").trim();
                if (text.length >= TEXT_MIN) {
                  S.pages.push({ n: n, text: text });
                  return null;
                }
                return pageImage(page).then(function (b64) {
                  S.pages.push({ n: n, image: b64 });
                });
              });
            });
          });
        })(i);
        if (i % 5 === 0) setMsg("بنقرا الصفحات… " + i + " من " + pdf.numPages);
      }
      return chain.then(function () { return pdf.numPages; });
    }).then(function (count) {
      S.pageCount = count;
      S.pagesRead = S.pages.length;
      setMsg("بنستخرج الفصول والدروس… (الملف " + count + " صفحة · اتقرأ " + S.pagesRead + ")");
      return aiStructure();
    }).then(function (res) {
      S.chapters = (res && res.chapters) || [];
      S.busy = false;
      S.msg = "";
      if (!S.chapters.length) {
        if (res && res.stopped) throw (res.stopped.err || new Error("التحليل وقف"));
        throw new Error("الذكاء الاصطناعي مرجّعش أي فصول — جرّب ملف أوضح");
      }
      S.step = 3;
      drawStep();
      if (res && res.stopped) noteStop(res.stopped);
      saveState(true);
    }).catch(function (e) {
      S.busy = false;
      setMsg("مشكلة: " + ((e && e.message) || "جرّب تاني"), true);
    });
  }

  /* ---------------- تقسيم الصفحات على دفعات ---------------- */
  /* كل دفعة صفحات متتالية من نوع واحد (نص أو صورة)، وحجم صورها محدود عشان
     النداء ما يترفضش. صفحة النص بتتقري ٨ مع بعض، وصفحة المسكانر ٢ بس. */
  function buildChunks() {
    var chunks = [], cur = [];
    function flush() { if (cur.length) { chunks.push(cur); cur = []; } }
    S.pages.forEach(function (p) {
      var isImg = !!p.image;
      var last = cur[cur.length - 1];
      if (last && (!!last.image) !== isImg) flush();
      if (isImg) {
        if (cur.length >= IMG_PER_CALL) flush();
        var size = cur.reduce(function (a, x) { return a + (x.image ? x.image.length : 0); }, 0);
        if (cur.length && size + p.image.length > IMG_BYTES_MAX) flush();
      } else if (cur.length >= TEXT_PER_CALL) {
        flush();
      }
      cur.push(p);
    });
    flush();
    return chunks;
  }

  function pageSpan(chunk) {
    if (!chunk || !chunk.length) return "";
    var a = chunk[0].n, b = chunk[chunk.length - 1].n;
    return a === b ? ("صفحة " + a) : ("صفحات " + a + "–" + b);
  }

  function gradeName() {
    var sel = document.getElementById("bkGrade");
    if (sel && sel.selectedOptions && sel.selectedOptions[0]) return sel.selectedOptions[0].textContent || "";
    return "";
  }

  /* ---------------- توحيد العناوين قبل الدمج ---------------- */
  /* نشيل التشكيل والتطويل، نوحّد الألف والياء والتاء المربوطة والأرقام العربية،
     ونشيل «الفصل» ورقمه من الأول — عشان «الفصل الأول: الطبيعة من حولنا»
     و«الطبيعة من حولنا» يتحسبوا فصل واحد مش اتنين. */
  function normTitle(s) {
    var t = String(s == null ? "" : s);
    t = t.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "");
    t = t.replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي");
    t = t.replace(/[٠-٩]/g, function (d) { return String(AR_DIGITS.indexOf(d)); });
    t = t.replace(/[۰-۹]/g, function (d) { return String(FA_DIGITS.indexOf(d)); });
    t = t.replace(/[«»"'’“”()\[\]{}<>،.,:;!?؟\-–—_\/\\|*+]/g, " ");
    t = t.replace(/\s+/g, " ").trim();
    t = t.replace(/^(الوحده|الوحدة|الفصل|الباب)\s+[0-9]+\s*/, "");
    t = t.replace(/^(الوحده|الوحدة|الفصل|الباب)\s+(الاول|الاولي|الثاني|الثانيه|الثالث|الثالثه|الرابع|الرابعه|الخامس|الخامسه|السادس|السادسه|السابع|السابعه|الثامن|الثامنه|التاسع|التاسعه|العاشر|العاشره)\s*/, "");
    return t.replace(/\s+/g, " ").trim();
  }

  /* بيدمج فصل جاي من دفعة في القائمة: نفس الفصل بيتلم في مكانه، والدروس
     بتتضاف من غير تكرار، ومفيش درس بيتشال. بيرجع عدد الدروس اللي اتضافت. */
  function mergeChapter(found, c) {
    if (!c) return 0;
    var title = String(c.title || "").trim();
    var key = normTitle(title);
    if (!key) return 0;
    var ex = null, i;
    for (i = 0; i < found.length; i++) {
      if (normTitle(found[i].title) === key) { ex = found[i]; break; }
    }
    if (!ex) {
      /* نفس الفصل مكتوب بشكل قريب: زيادة كلمة، أو واحد عنوانه جوّه التاني */
      for (i = 0; i < found.length; i++) {
        var k2 = normTitle(found[i].title);
        if (!k2) continue;
        if ((k2.indexOf(key) === 0 || key.indexOf(k2) === 0) &&
            Math.abs((num(found[i].page) || 0) - (num(c.page) || 0)) <= 8) { ex = found[i]; break; }
      }
    }
    if (!ex) {
      ex = { title: title, page: num(c.page), page_to: num(c.page_to), lessons: [] };
      found.push(ex);
    } else {
      if (title.length > String(ex.title || "").length) ex.title = title;
      if (!num(ex.page) && num(c.page)) ex.page = num(c.page);
      if (num(c.page_to)) ex.page_to = Math.max(num(ex.page_to) || 0, num(c.page_to));
    }
    return addLessons(ex, c.lessons);
  }

  function addLessons(chapter, lessons) {
    var added = 0;
    (lessons || []).forEach(function (l) {
      var lt = String((l && l.title) || "").trim();
      if (!lt) return;
      var lk = normTitle(lt);
      var ln = normTitle(l && l.number);
      var lp = num(l && l.page);
      var dup = (chapter.lessons || []).some(function (y) {
        if (normTitle(y.title) === lk) return true;
        if (ln && y.number && normTitle(y.number) === ln) {
          var yp = num(y.page);
          return lp == null || yp == null || Math.abs(yp - lp) <= 2;
        }
        return false;
      });
      if (dup) return;
      chapter.lessons.push({ number: String((l && l.number) || "").trim(), title: lt, page: lp });
      added++;
    });
    return added;
  }

  /* دروس اتلقيت من غير عنوان فصل: بتتحط في أقرب فصل قبلها بالصفحة، ومش بتتشال */
  function mergeOrphans(found, orphans) {
    if (!orphans || !orphans.length) return 0;
    if (!found.length) found.push({ title: "دروس من غير فصل", page: null, page_to: null, lessons: [] });
    var byPage = found.slice().sort(function (a, b) { return (num(a.page) || 0) - (num(b.page) || 0); });
    var added = 0;
    orphans.forEach(function (l) {
      var lt = String((l && l.title) || "").trim();
      if (!lt) return;
      var p = num(l && l.page);
      var target = byPage[byPage.length - 1];
      if (p != null) {
        target = byPage[0];
        for (var i = 0; i < byPage.length; i++) {
          if ((num(byPage[i].page) || 0) <= p) target = byPage[i];
        }
      }
      if (addLessons(target, [l])) {
        target.lessons[target.lessons.length - 1].orphan = true;
        added++;
      }
    });
    return added;
  }

  /* بنبعت الصفحات على دفعات، وكل دفعة بترجّع الفصول والدروس اللي فيها، وبنلمّهم.
     كل دفعة بترجّع عدّادها، والدفعة اللي ردها يتقطع بتتقسم نصين وبتتعاد. */
  function aiStructure(startIdx, seed) {
    var chunks = buildChunks();
    var from = startIdx || 0;
    var found = (seed && seed.found) ? seed.found : [];
    var orphans = (seed && seed.orphans) ? seed.orphans : [];
    if (!seed) S.chunkStats = [];
    S.chunksTotal = chunks.length;
    S.stop = null;
    S.orphans = orphans;

    var chain = Promise.resolve();
    chunks.slice(from).forEach(function (chunk, i) {
      var idx = from + i;
      chain = chain.then(function () {
        if (S.stop) return null;
        /* الدفعة اللي بتفشل مش بتضيّع اللي قبلها: بنحفظ اللي اتقرأ،
           والمدرس بيكمّل من الدفعة دي بدل ما يعيد الكتاب كله */
        return analyseChunk(chunk, idx, chunks.length, found, orphans, 0).catch(function (e) {
          S.stop = { idx: idx, page: chunk[0].n, err: e };
          return null;
        });
      });
    });
    return chain.then(function () {
      mergeOrphans(found, orphans);
      return { chapters: attachBodies(found), stopped: S.stop };
    });
  }

  /* سطر التحليل اللي وقف + زرار يكمّل من نفس الدفعة */
  function noteStop(st) {
    var e = st.err || {};
    var why = e.rate ? "حد استخدام Gemini قفل" : (e.message || "التحليل وقف");
    var left = Math.max(0, (S.chunksTotal || 0) - (st.idx + 1));
    setMsg("التحليل وقف عند الدفعة " + (st.idx + 1) + " من " + (S.chunksTotal || "?") +
      " (" + why + "). الفصول اللي اتقرأت محفوظة، وفاضل " +
      (left === 1 ? "دفعة واحدة" : left + " دفعة") +
      " — دوس «كمّل تحليل الصفحات الباقية» تحت.", true);
  }

  function resumeAnalyse(btn) {
    if (S.busy || !S.stop) return;
    collectTree();
    var stop = S.stop;
    S.busy = true;
    if (btn) { btn.disabled = true; btn.textContent = "بنكمّل…"; }
    setMsg("بنكمّل التحليل من الدفعة " + (stop.idx + 1) + " من " + (S.chunksTotal || "?") + "…");
    aiStructure(stop.idx, { found: S.chapters, orphans: S.orphans }).then(function (res) {
      S.busy = false;
      S.chapters = (res && res.chapters) || S.chapters;
      S.step = 3;
      drawStep();
      if (res && res.stopped) noteStop(res.stopped);
      else setMsg("");
      saveState(true);
    }).catch(function (e) {
      S.busy = false;
      setMsg("مشكلة: " + ((e && e.message) || "جرّب تاني"), true);
    });
  }

  function analyseChunk(chunk, idx, total, found, orphans, depth) {
    var head = "بنحلّل الدفعة " + (idx + 1) + " من " + total + " (" + pageSpan(chunk) + ")… " +
      found.length + " فصل لحد دلوقتي";
    setMsg(head);
    return aiCall("structure", {
      term: S.term,
      book_title: S.title,
      grade: gradeName(),
      pages: chunk.map(function (p) {
        return p.image ? { n: p.n, image: p.image } : { n: p.n, text: p.text };
      }),
      page_from: chunk[0].n,
      page_to: chunk[chunk.length - 1].n,
      known: found.map(function (c) { return { title: c.title, page: c.page }; })
    }, head).then(function (r) {
      if (r && r.ok === false) {
        if (r.retry_split) return splitChunk(chunk, idx, total, found, orphans, depth, r.error);
        throw new Error(r.error || "التحليل وقف");
      }
      var got = (r && r.chapters) || [];
      var added = 0;
      got.forEach(function (c) { added += mergeChapter(found, c); });
      ((r && r.orphan_lessons) || []).forEach(function (l) { orphans.push(l); });
      var st = (r && r.stats) || {};
      S.chunkStats.push({
        from: chunk[0].n, to: chunk[chunk.length - 1].n,
        pages: chunk.length,
        chapters: got.length,
        lessons: added,
        model: st.model || ""
      });
      return null;
    }).catch(function (e) {
      /* الدالة بترجّع retry_split على 200، وبترجعه كمان مع خطأ ٥٠٠ */
      if (e && e.data && e.data.retry_split) {
        return splitChunk(chunk, idx, total, found, orphans, depth, e.data.error);
      }
      throw e;
    });
  }

  function splitChunk(chunk, idx, total, found, orphans, depth, why) {
    if (chunk.length < 2 || depth >= 4) {
      throw new Error("الدفعة " + (idx + 1) + " (" + pageSpan(chunk) + ") مش بتخلص" +
        (why ? ": " + why : "") + " — جرّب تحلّل الكتاب على جزئين");
    }
    var mid = Math.ceil(chunk.length / 2);
    return analyseChunk(chunk.slice(0, mid), idx, total, found, orphans, depth + 1)
      .then(function () {
        return analyseChunk(chunk.slice(mid), idx, total, found, orphans, depth + 1);
      });
  }

  /* ---------------- نص الدرس: يصلح للتوليد ولا لأ؟ ----------------
     صفحة حقوق الكتاب (المؤسسة المسؤولة عن الطبع، رقم الإيداع، ISBN) كانت
     بتتحسب نص درس، والامتحان كان بيتولّد منها. الدالة دي بتقول إن النص ده
     نص الدرس فعلًا ولا صفحة تانية. */
  var FRONT_HARD = ["رقم الايداع", "حقوق الطبع", "isbn", "المؤسسه المسووله عن طبع",
                    "المؤسسه المسووله عن الطبع", "جميع حقوق الطبع"];
  var FRONT_SOFT = ["الطبعه الاولي", "دار الكتب", "المحتويات", "قايمه المحتويات",
                    "دليل استخدام الكتاب", "مقدمه الكتاب"];
  var BODY_MIN = 200;         /* أقل من كده مفيش نص يتحلّل منه */
  var BODY_TITLE_MIN = 1500;  /* نص قصير ومفيهوش كلمة من العنوان = صفحة تانية */
  var SPAN_MAX = 24;          /* أقصى مدى معقول لدرس واحد */
  var FIG_MAX = 2;            /* أقصى عدد أشكال من الكتاب في المذكرة */
  var FIG_SCALE = 1.35;       /* دقة رسم صفحة الشكل — أوضح من كده بيكبّر الحجم */
  var FIG_QUALITY = 0.72;
  var PAGE_OFFSET_MAX = 16;   /* أقصى فرق معقول بين ترقيم الورقة وترقيم الملف */
  var TITLE_HEAD = 700;       /* أول قد إيه من نص الصفحة ندوّر فيه على العنوان */
  var TITLE_ACCEPT = 1;       /* أقل درجة نقبلها دليل إن الدرس بيبدأ في الصفحة دي */

  function normBody(s) {
    var t = String(s == null ? "" : s);
    t = t.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "");
    t = t.replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي");
    t = toLatinDigits(t).toLowerCase();
    return t.replace(/[^0-9a-z\u0600-\u06FF]+/g, " ").replace(/\s+/g, " ").trim();
  }

  /* كلمات عنوان الدرس اللي ندوّر عليها في نصه */
  function titleWords(title) {
    return normTitle(title).split(" ").filter(function (w) {
      return w.length >= 3 && ["في", "من", "علي", "عن", "مع", "هذا", "هذه", "درس", "الدرس"].indexOf(w) < 0;
    });
  }

  /* علامات صفحة حقوق الطبع/المحتويات — مستقلة عن طول النص */
  function frontMarks(raw) {
    var nb = normBody(raw);
    return {
      nb: nb,
      hard: FRONT_HARD.filter(function (m) { return nb.indexOf(m) >= 0; }).length,
      soft: FRONT_SOFT.filter(function (m) { return nb.indexOf(m) >= 0; }).length
    };
  }

  /* هل النص ده صفحة حقوق/محتويات؟ مش «فيه كلمة حقوق؟» — صفحة الحقوق
     الحقيقية علاماتها كثيفة والنص قصير، وسطر «حقوق الطبع محفوظة» أو ISBN
     في آخر درس سليم مش سبب يترمي الدرس. نفس القاعدة في دالة الحافة. */
  function frontPage(f, flat) {
    var n = String(flat || "").length;
    return (f.hard >= 2 && n < 3000) ||
      (f.hard >= 1 && f.soft >= 1 && n < 1200) ||
      (f.hard >= 1 && n < 600) ||
      (f.soft >= 2 && n < 2500) ||
      (f.soft >= 3 && n < 5000);
  }

  /* ---------------- ترقيم الصفحات: رقم الورقة مش رقم الملف ----------------
     الموديل بيرجّع رقم الصفحة اللي مكتوب على ورقة الكتاب (٧)، والكود بيقرا
     صفحات الملف بترقيم الـPDF (١٣) — وصفحات المقدمة (غلاف، حقوق، محتويات،
     دليل) بتزحزح كل درس بمقدار ثابت، فياخد نص الدرس اللي قبله. الدوال دي
     بتتأكد من صفحة الدرس بعنوانه بدل ما تاخد الرقم على عماه. */
  function pageText(n) {
    if (n == null) return "";
    for (var i = 0; i < S.pages.length; i++) {
      if (S.pages[i].n === n) return S.pages[i].text || "";
    }
    return "";
  }

  function hasPage(n) {
    if (n == null) return false;
    for (var i = 0; i < S.pages.length; i++) if (S.pages[i].n === n) return true;
    return false;
  }

  /* درجة وجود عنوان الدرس في صفحة: ٢ = العنوان كامل في أول الصفحة،
     ١ = كل كلمات العنوان في أولها، ٠٫٧٥ = أغلبها، ٠٫٥ = العنوان موجود
     بس مش في أول الصفحة، ٠ = مش موجود. صفحة المحتويات مستبعدة لأنها
     بتذكر كل عناوين الكتاب فتبان زي صفحة الدرس. */
  function titleScore(text, title) {
    var raw = String(text || "");
    if (!raw) return 0;
    var f = frontMarks(raw);
    if (f.hard >= 1 || f.soft >= 1) return 0;
    var nb = normBody(raw);
    if (!nb) return 0;
    var head = nb.slice(0, TITLE_HEAD);
    var full = normTitle(title);
    if (full && full.length >= 3) {
      if (head.indexOf(full) >= 0) return 2;
      if (nb.indexOf(full) >= 0) return 0.5;
    }
    var words = titleWords(title);
    if (!words.length) return 0;
    var hit = words.filter(function (w) { return head.indexOf(w) >= 0; }).length;
    if (hit === words.length) return 1;
    if (words.length >= 2 && hit >= Math.ceil(words.length * 0.6)) return 0.75;
    return 0;
  }

  /* الصفحة اللي عنوان الدرس بيبدأ فيها، حوالين الرقم اللي التحليل رجّعه */
  function findTitlePage(title, guess) {
    var best = null;
    var lo = Math.max(1, guess - PAGE_OFFSET_MAX);
    var hi = guess + PAGE_OFFSET_MAX;
    S.pages.forEach(function (p) {
      if (!p.text || p.n < lo || p.n > hi) return;
      var sc = titleScore(p.text, title);
      if (!sc) return;
      var d = Math.abs(p.n - guess);
      if (!best || sc > best.sc + 1e-9 || (Math.abs(sc - best.sc) < 1e-9 && d < best.d)) {
        best = { n: p.n, sc: sc, d: d };
      }
    });
    return best;
  }

  /* أكتر فرق متكرر بين ترقيم الورقة وترقيم الملف — لازم يتكرر مرتين على
     الأقل عشان يبقى دليل من الدروس نفسها مش صدفة */
  function modeDelta(list) {
    var counts = {}, best = null;
    (list || []).forEach(function (d) {
      if (!d) return;
      counts[d] = (counts[d] || 0) + 1;
    });
    Object.keys(counts).forEach(function (k) {
      var n = counts[k];
      if (n < 2) return;
      if (!best || n > best.n || (n === best.n && Math.abs(+k) < Math.abs(best.d))) best = { d: +k, n: n };
    });
    return best ? best.d : null;
  }

  /* "" = النص سليم · "empty" = مفيش نص · "front" = صفحة حقوق/محتويات
     · "other" = نص قصير مفيهوش كلمة من عنوان الدرس */
  function bodyIssue(l) {
    /* عنوان الدرس مش موجود في صفحته: مفيش نص، ومينفعش يتولّد منه حاجة */
    if (l && l.page_flag === "notfound") return "title";
    var raw = String((l && l.body) || "");
    var flat = raw.replace(/\s+/g, " ").trim();
    var f = frontMarks(raw);
    /* صفحة الحقوق بتتقري قبل طول النص: ممكن تكون قصيرة وبتبان «مفيش نص» */
    if (flat && frontPage(f, flat)) return "front";
    if (!flat || flat.length < BODY_MIN) return "empty";
    var nb = f.nb;
    var words = titleWords(l && l.title);
    if (words.length && flat.length < BODY_TITLE_MIN) {
      var hit = words.some(function (w) { return nb.indexOf(w) >= 0; });
      if (!hit) return "other";
    }
    return "";
  }

  /* سبب مختصر لسطر الدرس في شاشة النتيجة */
  function stateShort(l) {
    var i = bodyIssue(l);
    if (!i) return "";
    if (i === "front") return "نصه صفحة حقوق/محتويات";
    if (i === "other") return "نصه مش نص الدرس";
    if (i === "title") return "عنوانه مش موجود في صفحته";
    return rangeOf(l).from == null ? "صفحة الدرس مش معروفة" : "من غير نص";
  }

  var ISSUE_MSG = {
    empty: "الدرس ده مالوش نص من الكتاب لسه",
    front: "النص المتسجل للدرس ده صفحة حقوق الطبع/المحتويات، مش الدرس نفسه",
    other: "النص المتسجل للدرس ده مش نص الدرس",
    title: "عنوان الدرس مش موجود في صفحته، فالنص اتساب فاضي عشان مايتحطّش نص درس تاني"
  };

  /* ---------------- نص كل درس: صفحة الدرس وحدودها ----------------
     رقم الصفحة اللي التحليل بيرجّعه ممكن يكون الرقم المطبوع على ورقة الكتاب،
     والكود بيقرا صفحات الملف بترقيم الـPDF — وصفحات المقدمة (غلاف، حقوق،
     محتويات، دليل) بتزحزح كل درس بمقدار ثابت، فياخد نص الدرس اللي قبله.
     عشان كده مش بناخد الرقم على عماه:
       ١) بنشوف عنوان الدرس في أول صفحته. موجود؟ يبقى الصفحة صح.
       ٢) مش موجود؟ بندوّر عليه في الصفحات اللي حواليها وناخد الصفحة اللي
          عنوانه بيبدأ فيها — كده الفرق الثابت بيتصلح بدليل مش بتخمين.
       ٣) الفرق اللي بيتأكد من دروس كتير بيتطبّق على الدروس اللي صفحاتها صور
          (مفيش نص نتأكد بيه).
       ٤) عنوان مش موجود خالص؟ الدرس مالوش نص وبيتعلم للمدرس، بدل ما ياخد
          نص درس تاني.
     الدرس اللي مالوش رقم صفحة معروف مبياخدش نص خالص. */
  function attachBodies(chapters) {
    function textBetween(from, to) {
      return S.pages.filter(function (p) { return p.n >= from && p.n < to && p.text; })
        .map(function (p) { return p.text; }).join("\n").slice(0, 12000);
    }
    var lastBookPage = 0;
    S.pages.forEach(function (p) { if (p.n > lastBookPage) lastBookPage = p.n; });

    var flat = [], seq = 0;
    chapters.forEach(function (c) {
      (c.lessons || []).forEach(function (l) {
        flat.push({ l: l, ch: c, p: num(l.page), seq: seq++ });
      });
    });

    /* الترتيب بالصفحة، واللي مالوش صفحة بيطلع من الحساب ده خالص */
    var known = flat.filter(function (it) { return it.p != null; })
      .sort(function (a, b) { return a.p - b.p || a.seq - b.seq; });

    /* ١) صفحة كل درس — نتأكد منها بعنوان الدرس */
    var textPages = S.pages.filter(function (p) { return p.text; }).length;
    var canCheck = textPages >= 3;   /* كتاب كله صور: مفيش نص نتأكد بيه */
    var deltas = [], moved = 0, unknown = 0;

    known.forEach(function (it) {
      var title = String(it.l.title || "").trim();
      it.from = it.p;
      it.how = canCheck ? "unknown" : "nocheck";
      if (!canCheck) return;
      var here = pageText(it.p);
      /* صفحة مصوّرة (سكانر): مفيش نص هنا نتأكد بيه */
      if (!here) { it.how = "image"; return; }
      if (titleScore(here, title) >= 1) { it.how = "kept"; return; }
      var best = findTitlePage(title, it.p);
      if (best && best.sc >= TITLE_ACCEPT) {
        it.from = best.n;
        it.how = "moved";
        moved++;
        deltas.push(best.n - it.p);
      }
    });

    /* ٢) الفرق الثابت بين ترقيم الورقة وترقيم الملف — من الدروس اللي اتأكدت */
    var delta = modeDelta(deltas);

    known.forEach(function (it) {
      if (it.how === "kept" || it.how === "moved" || it.how === "nocheck") return;
      if (it.how === "image") {
        if (delta != null && hasPage(it.p + delta)) { it.from = it.p + delta; it.how = "shifted"; }
        return;
      }
      /* صفحته صفحة مصوّرة (سكانر) فمفيش نص ندور عليه، والفرق الثابت اللي
         اتأكد من باقي الدروس بيحطها في مكانها الصح */
      if (delta != null) {
        var cand = it.p + delta;
        if (hasPage(cand) && !pageText(cand)) { it.from = cand; it.how = "shifted"; return; }
      }
      /* عنوان مش موجود في صفحته ولا في اللي حواليها: مفيش نص */
      it.from = null;
      unknown++;
    });

    /* ٣) حدود كل درس: من صفحته لحد صفحة الدرس اللي بعده */
    function itPage(it) {
      if (it.from != null) return it.from;
      return delta != null ? it.p + delta : it.p;
    }
    var ordered = known.slice().sort(function (a, b) {
      return itPage(a) - itPage(b) || a.seq - b.seq;
    });
    var bounds = ordered.map(itPage);

    ordered.forEach(function (it, i) {
      var l = it.l;
      if (it.from == null) {
        l.page_flag = "notfound";
        l.page_from = null;
        l.page_to = null;
        l.pages = "";
        l.page_known = false;
        /* نص اتجمع تلقائي من صفحات مش بتاعة الدرس بيتشال. نص استخراج
           الصور اليدوي بيفضل، والدرس بيفضل متعلّم لحد ما صفحته تتصلح. */
        if (l.body_src !== "ocr") l.body = "";
        return;
      }
      l.page_flag = "";
      var from = it.from;
      var to = null;
      for (var j = i + 1; j < bounds.length; j++) {
        if (bounds[j] > from) { to = bounds[j]; break; }
      }
      /* الدرس ما يعديش آخر فصله */
      var chEnd = num(it.ch.page_to);
      if (chEnd != null && delta != null) chEnd += delta;
      if (chEnd != null && chEnd >= from && (to == null || to > chEnd + 1)) to = chEnd + 1;
      if (to == null) to = lastBookPage ? lastBookPage + 1 : from + 1;
      if (to > from + SPAN_MAX) to = from + SPAN_MAX;
      var span = from + "–" + (to - 1);
      /* النص بيتجمع من صفحات الدرس كل مرة، إلا نص استخراج الصور اليدوي
         فمش بنلمسه. كده النص القديم الغلط مبيبقاش مكانه. */
      if (l.body_src !== "ocr") {
        l.body = textBetween(from, to);
        l.body_src = "pages";
      }
      l.pages = span;
      /* مدى الدرس بالأرقام — استخراج النص بيقرا منه صور صفحات الدرس */
      l.page_from = from;
      l.page_to = to - 1;
      l.page_known = true;
    });

    /* اللي مالوش صفحة: مفيش نص، وبيظهر في المراجعة إن صفحته ناقصة */
    flat.forEach(function (it) {
      if (it.p != null) return;
      it.l.page_from = null;
      it.l.page_to = null;
      it.l.pages = "";
      it.l.page_known = false;
      if (it.l.body_src !== "ocr") { it.l.body = ""; it.l.body_src = "pages"; }
    });

    /* ملخص اللي حصل في الترقيم — بيتعرض للمدرس فوق شجرة المراجعة */
    S.pageNote = { checked: canCheck, delta: delta, moved: moved, unknown: unknown };
    return chapters;
  }

  /* ---------------- استخراج نص الصفحات المصوّرة ----------------
     كتاب مسكانر: التحليل بيطلّع أسماء الفصول والدروس بس، لأن نص الدرس
     بيتجمع من صفحات نص. الدوال دي بتقرا صور صفحات الدرس بموديل بيشوف
     الصور، وبتكتب النص في نفس l.body اللي المذكرة والامتحان بيقروا منه.
     كل ده بالطلب: مفيش ولا نداء بيتبعت لوحده وقت التحليل. */

  function rangeOf(l) {
    var from = num(l && l.page_from);
    if (from == null) from = num(l && l.page);
    return { from: from, to: num(l && l.page_to) };
  }

  function imagePagesIn(r) {
    if (!r || r.from == null) return [];
    return S.pages.filter(function (p) {
      return p.image && p.n >= r.from && (r.to == null || p.n <= r.to);
    });
  }

  /* الدرس محتاج نص؟ لما نصه فاضي أو صفحته غلط (حقوق الطبع/محتويات).
     الدرس اللي اتستخرج نصه خلاص مش بيتبعت تاني. */
  function needsText(l) {
    if (!l) return true;
    if (l.ocr) return false;
    if (rangeOf(l).from == null) return false;
    return bodyIssue(l) !== "";
  }

  /* صور الدرس على دفعات: صفحتين في النداء، وبحد أقصى لحجم الصور */
  function chunkImages(list) {
    var out = [], cur = [];
    (list || []).forEach(function (p) {
      var size = cur.reduce(function (a, x) { return a + (x.image ? x.image.length : 0); }, 0);
      if (cur.length >= IMG_PER_CALL || (cur.length && size + p.image.length > IMG_BYTES_MAX)) {
        out.push(cur); cur = [];
      }
      cur.push(p);
    });
    if (cur.length) out.push(cur);
    return out;
  }

  function lessonsWithImages() {
    var out = [];
    S.chapters.forEach(function (c, ci) {
      (c.lessons || []).forEach(function (l, li) {
        var imgs = imagePagesIn(rangeOf(l)).length;
        if (imgs) out.push({ ci: ci, li: li, l: l, imgs: imgs });
      });
    });
    return out;
  }

  /* دروس نصها مش صالح للتوليد (فاضي، أو صفحة غلط) */
  function noBodyCount() {
    var n = 0;
    S.chapters.forEach(function (c) {
      (c.lessons || []).forEach(function (l) { if (l && l.title && bodyIssue(l)) n++; });
    });
    return n;
  }

  function badLessons() {
    var out = [];
    S.chapters.forEach(function (c) {
      (c.lessons || []).forEach(function (l) { if (l && l.title && bodyIssue(l)) out.push(l); });
    });
    return out;
  }

  function ocrChunk(chunk, lesson, depth) {
    var head = "بنستخرج نص " + (lesson.title || "الدرس") + " (" + pageSpan(chunk) + ")";
    setMsg(head);
    return aiCall("ocr", {
      term: S.term,
      book_title: S.title,
      grade: gradeName(),
      title: lesson.title || "",
      pages: chunk.map(function (p) { return { n: p.n, image: p.image }; }),
      page_from: chunk[0].n,
      page_to: chunk[chunk.length - 1].n
    }, head).then(function (r) {
      if (r && r.ok === false) {
        if (r.retry_split) return splitOcr(chunk, lesson, depth, r.error);
        throw new Error(r.error || "استخراج النص وقف");
      }
      return (r && r.pages) || [];
    }).catch(function (e) {
      if (e && e.data && e.data.retry_split) return splitOcr(chunk, lesson, depth, e.data.error);
      throw e;
    });
  }

  /* الرد اتقطع أو الصفحة كبيرة: نقسمها نصين ونعيد، زي التحليل بالظبط */
  function splitOcr(chunk, lesson, depth, why) {
    if (chunk.length < 2 || depth >= 3) {
      throw new Error((why ? why : "الصفحة دي مش بتتقري") + " — جرّب تدوس تاني");
    }
    var mid = Math.ceil(chunk.length / 2);
    return ocrChunk(chunk.slice(0, mid), lesson, depth + 1).then(function (a) {
      return ocrChunk(chunk.slice(mid), lesson, depth + 1).then(function (b) { return a.concat(b); });
    });
  }

  /* بيرجع طول النص اللي اتكتب، أو 0 لو مفيش نص مقروء، أو -1 لو مفيش صور */
  function ocrLesson(ci, li) {
    var c = S.chapters[ci];
    var l = c && c.lessons && c.lessons[li];
    if (!l) return Promise.resolve(0);
    var imgs = imagePagesIn(rangeOf(l));
    if (!imgs.length) return Promise.resolve(-1);
    var chunks = chunkImages(imgs);
    var pages = [];
    var chain = Promise.resolve();
    chunks.forEach(function (ch) {
      chain = chain.then(function () {
        return ocrChunk(ch, l, 0).then(function (got) {
          (got || []).forEach(function (p) { if (p && p.text) pages.push(p); });
        });
      });
    });
    return chain.then(function () {
      pages.sort(function (a, b) { return (num(a.n) || 0) - (num(b.n) || 0); });
      var fresh = pages.map(function (p) { return String(p.text || "").trim(); })
        .filter(Boolean).join("\n").trim();
      if (!fresh) return 0;
      /* لو فيه نص قديم سليم بنضيف عليه. النص الغلط (حقوق الطبع/محتويات)
         بيتشال وبيتبدل بنص الصفحات الصح. */
      var old = bodyIssue(l) === "" ? String(l.body || "").trim() : "";
      l.body = (old ? old + "\n" + fresh : fresh).slice(0, 12000);
      l.ocr = true;
      l.body_src = "ocr";
      return l.body.length;
    });
  }

  function paintOcrProg(line) {
    var el = document.getElementById("bkOcrProg");
    if (!el) return;
    var all = lessonsWithImages();
    var have = all.filter(function (x) { return !needsText(x.l); }).length;
    el.innerHTML = (line ? esc(line) + " · " : "") +
      "الدروس اللي ليها نص: <b>" + have + "</b> من " + all.length;
  }

  function refreshOcrPanel() {
    var btn = document.getElementById("bkOcrAll");
    if (!btn) return;
    var empty = lessonsWithImages().filter(function (x) { return needsText(x.l); }).length;
    btn.disabled = !empty || !!S.ocrBusy;
    btn.textContent = !empty
      ? "كل الدروس اللي صفحاتها صور ليها نص"
      : (empty === 1 ? "استخرج نص الدرس اللي من غير نص"
        : empty === 2 ? "استخرج نص درسين لسه من غير نص"
        : "استخرج نص " + empty + " دروس لسه من غير نص");
    paintOcrProg();
  }

  function endOcr() {
    S.ocrBusy = false;
    S.busy = false;
    S.msg = ""; S.err = "";
    paintMsg();
  }

  function runOcrOne(ci, li, btn) {
    if (S.ocrBusy) { toast("مستني الاستخراج اللي شغال يخلص"); return; }
    collectTree();
    var l = S.chapters[ci] && S.chapters[ci].lessons[li];
    if (!l) return;
    S.ocrBusy = true;
    S.busy = true;
    if (btn) { btn.disabled = true; btn.textContent = "…"; }
    setMsg("بنستخرج نص الدرس: " + (l.title || ""));
    ocrLesson(ci, li).then(function (len) {
      endOcr();
      drawTree();
      refreshOcrPanel();
      if (len === -1) toast("الدرس ده صفحاته نص — النص موجود أصلًا");
      else if (!len) toast("مفيش نص مقروء في الصفحات دي");
      else toast("اتكتب نص الدرس (" + len + " حرف)");
      saveState();
    }).catch(function (e) {
      endOcr();
      drawTree();
      refreshOcrPanel();
      setMsg("مشكلة في استخراج النص: " + ((e && e.message) || "جرّب تاني"), true);
    });
  }

  function ocrAll() {
    if (S.ocrBusy) return;
    collectTree();
    var todo = lessonsWithImages().filter(function (x) { return needsText(x.l); });
    if (!todo.length) { toast("كل الدروس اللي صفحاتها صور عندها نص"); return; }
    S.ocrBusy = true;
    S.busy = true;
    var btn = document.getElementById("bkOcrAll");
    if (btn) { btn.disabled = true; btn.textContent = "بنستخرج…"; }
    var filled = 0, blank = 0, failed = 0, stopped = false;
    var chain = Promise.resolve();
    todo.forEach(function (x, i) {
      chain = chain.then(function () {
        if (stopped) return null;
        setMsg("بنستخرج نص الدرس " + (i + 1) + " من " + todo.length + ": " + (x.l.title || ""));
        paintOcrProg("بنستخرج " + (i + 1) + " من " + todo.length);
        return ocrLesson(x.ci, x.li).then(function (len) {
          if (len > 0) filled++;
          else if (len === 0) blank++;
          else failed++;
        }).catch(function (e) {
          /* الحد قفل: بنحفظ اللي اتكتب وبنكمّل عليه لما يدوس تاني */
          if (e && e.rate) { stopped = true; return null; }
          failed++;
        });
      });
    });
    return chain.then(function () {
      endOcr();
      drawTree();
      refreshOcrPanel();
      var msg = (stopped ? "وقفنا عند حد الاستخدام. اتكتب نص " : "خلص: اتكتب نص ") +
        (filled === 1 ? "درس واحد" : filled + " دروس");
      if (blank) msg += " · " + (blank === 1 ? "درس واحد" : blank + " دروس") + " مفيش فيهم نص مقروء";
      if (failed) msg += " · " + (failed === 1 ? "درس واحد" : failed + " دروس") + " مشيوا بخطأ";
      if (stopped) msg += " · دوس «استخرج» تاني بعد شوية وهو بيكمّل من الدروس اللي فاضلة";
      paintOcrProg(msg);
      toast(msg);
    });
  }

  /* ---------------- ٣) المراجعة ---------------- */
  function drawReview(body) {
    var html = '<div class="bk-card">' +
      '<div class="bk-review-head"><div><b>' + esc(S.title || "الكتاب") + "</b>" +
      "<span>" + esc(termLabel(S.term)) + " · " + S.chapters.length + " فصل · " +
      S.chapters.reduce(function (a, c) { return a + (c.lessons || []).length; }, 0) + " درس</span></div>" +
      '<span class="bk-pill ok">مراجعة قبل الإدخال</span></div>' +
      ((S.pdf || !S.restored) ? "" : '<div class="bk-note" style="margin-bottom:10px;line-height:1.9">الاستيراد ده مكمّل من حفظ على الجهاز، فملف الكتاب نفسه مش محمّل دلوقتي. ' +
        'اللي محتاج الملف هو استخراج نص الصفحات المصوّرة (OCR) وصور المذكرات — ' +
        '<button class="mini-btn" id="bkRePdf">ارفع الكتاب تاني</button></div>') +
      coverageHtml() +
      stopHtml() +
      bodyPanelHtml() +
      ocrPanelHtml() +
      '<p class="small muted" style="margin-bottom:10px">عدّل أي اسم، احذف أو ضيف، وبعد كده اعتمد. مفيش حاجة بتتكتب في المنصة غير لما تدوس «اعتماد وإدخال».</p>' +
      '<div id="bkTree"></div>' +
      '<button class="btn btn-ghost btn-block" id="bkAddCh" style="margin-top:8px">+ إضافة فصل</button>' +
      '<button class="btn btn-primary btn-block" id="bkApply" style="margin-top:10px">اعتماد وإدخال في المنصة</button>' +
      "</div>";
    body.innerHTML = html;
    drawTree();
    document.getElementById("bkAddCh").onclick = function () {
      S.chapters.push({ title: "", page: null, lessons: [] });
      drawTree();
    };
    document.getElementById("bkApply").onclick = function () { collectTree(); apply(); };
    var oa = document.getElementById("bkOcrAll");
    if (oa) oa.onclick = ocrAll;
    var rb = document.getElementById("bkResume");
    if (rb) rb.onclick = function () { resumeAnalyse(rb); };
    var rp = document.getElementById("bkRePdf");
    if (rp) rp.onclick = function () {
      var inp = document.createElement("input");
      inp.type = "file";
      inp.accept = "application/pdf,.pdf";
      inp.onchange = function () {
        var f = inp.files && inp.files[0];
        if (!f) return;
        setMsg("بنقرا الملف…");
        S.file = f;
        loadPdfJs().then(function (lib) {
          return f.arrayBuffer().then(function (buf) { return lib.getDocument({ data: buf }).promise; });
        }).then(function (pdf) {
          S.pdf = pdf;
          S.pageCount = pdf.numPages;
          setMsg("");
          drawStep();
          toast("الملف اتحمّل — OCR وصور المذكرات شغالة تاني");
        }).catch(function (e) {
          setMsg("مشكلة: " + ((e && e.message) || "الملف مش مقروء"), true);
        });
      };
      inp.click();
    };
    refreshOcrPanel();
  }

  /* عدد بالعربي: ١ / ٢ / ٣ واكتر */
  function arCount(n, one, two, many) {
    if (n === 1) return one;
    if (n === 2) return two;
    return "<b>" + n + "</b> " + many;
  }

  /* لوحة استخراج النص: بتظهر بس لو فيه صفحات مصوّرة، وبتقول التكلفة في سطر */
  function ocrPanelHtml() {
    var withImg = lessonsWithImages();
    var box = 'background:var(--card-2);border:1px solid var(--line);border-radius:12px;padding:8px 10px;margin-bottom:8px;line-height:1.9';
    if (!withImg.length) {
      return '<div class="small muted" style="' + box + '">صفحات الكتاب كلها نص عادي — مفيش صور محتاجة استخراج نص.</div>';
    }
    var pages = withImg.reduce(function (a, x) { return a + x.imgs; }, 0);
    var empty = withImg.filter(function (x) { return needsText(x.l); }).length;
    return '<div class="small" style="' + box + '">' +
      "فيه " + arCount(pages, "صفحة واحدة مصوّرة", "صفحتين مصوّرتين", "صفحة مصوّرة") +
      " (سكانر) في " + arCount(withImg.length, "درس واحد", "درسين", "دروس") +
      "، منهم " + arCount(empty, "درس واحد", "درسين", "دروس") + " من غير نص." +
      "<br>استخراج النص بيشتغل لما تدوس بس — مش وقت التحليل. كل نداء بياخد صفحتين مصوّرتين، فالدرس الطويل ممكن ياخد أكتر من نداء، وده بيتحسب على حد Gemini." +
      '<div id="bkOcrProg" class="small" style="margin-top:6px"></div>' +
      '<button class="mini-btn" id="bkOcrAll" style="margin-top:8px"></button>' +
      "</div>";
  }

  /* التحليل اللي وقف في النص: الفصول اللي اتقرأت محفوظة، والزرار بيكمّل من
     الدفعة اللي وقفت — مش بيعيد الكتاب من الأول. */
  function stopHtml() {
    if (!S.stop) return "";
    var left = Math.max(0, (S.chunksTotal || 0) - (S.stop.idx + 1));
    var why = (S.stop.err && S.stop.err.rate)
      ? "حد استخدام Gemini قفل"
      : ((S.stop.err && S.stop.err.message) || "التحليل وقف");
    return '<div class="small" style="background:var(--card-2);border:1px solid var(--line);border-radius:12px;padding:8px 10px;margin-bottom:8px;line-height:1.9">' +
      "التحليل وقف عند الدفعة <b>" + (S.stop.idx + 1) + "</b> من " + (S.chunksTotal || "?") +
      " (" + esc(why) + "). الفصول اللي فوق هي اللي اتقرأت لحد هنا، وفاضل " +
      (left === 1 ? "دفعة واحدة" : left + " دفعة") + "." +
      '<button class="btn btn-ghost btn-block" id="bkResume" style="margin-top:8px">كمّل تحليل الصفحات الباقية</button>' +
      "</div>";
  }

  /* كام صفحة اتقرأت وكام دفعة وكام درس رجعت من كل دفعة — عشان تشوف بنفسك
     لو التحليل فوّت حاجة قبل ما تعتمد. */
  function coverageHtml() {
    var stats = S.chunkStats || [];
    var lessons = stats.reduce(function (a, s) { return a + s.lessons; }, 0);
    var pages = stats.reduce(function (a, s) { return a + s.pages; }, 0);
    var line = "";
    if (stats.length) {
      line += '<div class="small" style="background:var(--card-2);border:1px solid var(--line);border-radius:12px;padding:8px 10px;margin-bottom:8px;line-height:1.9">' +
        'التحليل قرا <b>' + pages + '</b> صفحة من ' + (S.pageCount || pages) +
        ' · <b>' + stats.length + '</b> نداء · رجّع <b>' + lessons + '</b> درس' +
        (S.stop ? ' · <b style="color:#c0392b">وقف عند الدفعة ' + (S.stop.idx + 1) + '</b>' : "") +
        '</div>';
    }
    line += pageNoteHtml();
    if (stats.length > 1) {
      line += '<details class="small muted" style="margin-bottom:10px"><summary>تفاصيل النداءات</summary>' +
        stats.map(function (s) {
          return '<div>صفحات ' + s.from + '–' + s.to + ': ' + s.chapters + ' فصل · ' + s.lessons + ' درس</div>';
        }).join("") + "</details>";
    }
    return line;
  }

  /* سطر ترقيم الصفحات: بيقول للمدرس إن صفحة كل درس اتأكدت من عنوانه،
     والفرق بين ترقيم الورقة وترقيم الملف لو كان فيه، والدروس اللي عنوانها
     مش موجود خالص. */
  function pageNoteHtml() {
    var pn = S.pageNote;
    if (!pn || !pn.checked) return "";
    var bits = ["<b>صفحة كل درس اتأكدت من عنوانه</b>"];
    if (pn.moved) bits.push("اتنقل <b>" + pn.moved + "</b> درس لصفحته الصح");
    if (pn.delta) bits.push("الفرق بين ترقيم الورقة وترقيم الملف <b>" + (pn.delta > 0 ? "+" : "") + pn.delta + "</b> صفحة");
    if (pn.unknown) bits.push('<b style="color:#c0392b">' + pn.unknown + ' درس عنوانه مش موجود في صفحاته (نصه فاضي)</b>');
    return '<div class="small" style="background:var(--card-2);border:1px solid var(--line);border-radius:12px;padding:8px 10px;margin-bottom:8px;line-height:1.9">' +
      bits.join(" · ") + "</div>";
  }

  /* زر صغير جنب كل درس صفحاته صور: بيستخرج نصها ويكتبه في الدرس */
  function ocrBtnHtml(ci, li, l) {
    var imgs = imagePagesIn(rangeOf(l)).length;
    if (!imgs) return "";
    var need = needsText(l);
    var tip = need
      ? "استخرج نص " + imgs + " صفحة مصوّرة"
      : "الدرس ليه نص (" + (l.body || "").length + " حرف) — استخرجه تاني";
    return '<button class="mini" style="font-size:11px;font-weight:700" data-ocr="' + ci + ":" + li +
      '" title="' + esc(tip) + '">' + (need ? "نص" : "تم") + "</button>";
  }

  /* زر النص: بيفتح النص اللي المذكرة والامتحان هيقروا منه بالحرف، وبقول
     كام حرف. الدرس اللي صفحته ناقصة أو نصه صفحة غلط بيبان بالأحمر. */
  function bodyBtnHtml(ci, li, l) {
    var issue = bodyIssue(l);
    var n = String(l.body || "").replace(/\s+/g, " ").trim().length;
    var col = issue ? "color:#c0392b" : "color:#1e7d4f";
    var label = n ? (n + " حرف") : "نص ناقص";
    /* .mini عرضه ثابت ٣٤px، فبنفكّه هنا عشان النص يبان جوه الزرار مش بره */
    return '<button class="mini" style="width:auto;height:auto;padding:4px 8px;font-size:11px;font-weight:700;' +
      'white-space:nowrap;display:inline-flex;align-items:center;margin-inline-end:4px;' + col +
      '" data-view="' + ci + ":" + li +
      '" title="اعرض النص اللي المذكرة والامتحان هيقروا منه">' + label + "</button>";
  }

  function showBody(ci, li) {
    var l = S.chapters[ci] && S.chapters[ci].lessons[li];
    if (!l) return;
    var issue = bodyIssue(l);
    var body = String(l.body || "");
    var chars = body.replace(/\s+/g, " ").trim().length;
    var back = document.createElement("div");
    back.className = "modal-backdrop";
    var warn = issue
      ? '<div class="small" style="background:#fdecea;color:#c0392b;border-radius:10px;padding:8px 10px;margin-bottom:8px;line-height:1.9">' +
        esc(ISSUE_MSG[issue]) + ". " + esc(fixHint(l)) +
        " لحد ما تصلحه، مفيش مذكرة ولا امتحان هيتولّدوا من الدرس ده.</div>"
      : "";
    back.innerHTML = '<div class="modal">' +
      "<h3>" + esc(l.title || "درس") + "</h3>" +
      '<div class="small muted" style="margin-bottom:8px">' +
      (l.pages ? ("صفحات " + esc(l.pages)) : "صفحة الدرس مش معروفة") + " · " + chars + " حرف</div>" +
      warn +
      '<div class="bk-memo" style="max-height:52vh;overflow:auto;line-height:1.9">' +
      (chars ? esc(body).replace(/\n/g, "<br>") : '<span class="muted">مفيش نص متسجل للدرس ده.</span>') + "</div>" +
      '<div class="form-actions"><button class="btn btn-primary" id="bkVClose">تمام</button></div></div>';
    document.body.appendChild(back);
    back.querySelector("#bkVClose").onclick = function () { back.remove(); };
  }

  /* سطر فوق الشجرة: كام درس نصه مش صالح، وليه — قبل ما يدوس اعتماد */
  function bodyPanelHtml() {
    var bad = badLessons();
    var box = "background:var(--card-2);border:1px solid var(--line);border-radius:12px;padding:8px 10px;margin-bottom:8px;line-height:1.9";
    if (!bad.length) {
      return '<div class="small" style="' + box + '">كل درس ليه نص سليم (' +
        S.chapters.reduce(function (a, c) { return a + (c.lessons || []).length; }, 0) +
        " درس) — المذكرة والامتحان هيتولّدوا من نص الدرس نفسه.</div>";
    }
    var noPage = 0, front = 0, empty = 0, other = 0, title = 0;
    bad.forEach(function (l) {
      var i = bodyIssue(l);
      if (i === "title") title++;
      else if (i === "front") front++;
      else if (i === "other") other++;
      else if (rangeOf(l).from == null) noPage++;
      else empty++;
    });
    var parts = [];
    if (noPage) parts.push("<b>" + noPage + "</b> درس صفحته مش معروفة (اكتب رقم الصفحة)");
    if (title) parts.push("<b>" + title + "</b> درس عنوانه مش موجود في صفحاته (نصه فاضي)");
    if (front) parts.push("<b>" + front + "</b> نصه صفحة حقوق الطبع/المحتويات");
    if (empty) parts.push("<b>" + empty + "</b> من غير نص");
    if (other) parts.push("<b>" + other + "</b> نصه مش نص الدرس");
    return '<div class="small" style="' + box + ';border-color:#e6b0aa">' +
      "فيه " + parts.join(" · ") + "." +
      '<br>الأرقام الحمرا جنب كل درس بتفتح النص اللي المذكرة والامتحان هيقروا منه. ' +
      "الدرس اللي نصه مش سليم مش هيتولّد منه مذكرة ولا امتحان." +
      "</div>";
  }

  function drawTree() {
    var box = document.getElementById("bkTree");
    if (!box) return;
    var html = "";
    S.chapters.forEach(function (c, ci) {
      html += '<div class="bk-chapter" data-ch="' + ci + '">' +
        '<div class="bk-ch-head">' +
          '<span class="bk-num">' + (ci + 1) + "</span>" +
          '<input class="bk-in" data-k="title" data-ci="' + ci + '" value="' + esc(c.title || "") + '" placeholder="اسم الفصل">' +
          '<input class="bk-in sm" data-k="page" data-ci="' + ci + '" value="' + esc(c.page || "") + '" placeholder="صفحة" inputmode="numeric">' +
          '<button class="mini danger" data-delch="' + ci + '" aria-label="حذف الفصل">' + icon("trash", 15) + "</button>" +
        "</div>" +
        '<div class="bk-lessons">';
      (c.lessons || []).forEach(function (l, li) {
        html += '<div class="bk-lesson" data-ci="' + ci + '" data-li="' + li + '">' +
          '<input class="bk-in num" data-k="number" data-ci="' + ci + '" data-li="' + li + '" value="' + esc(l.number || "") + '" placeholder="١-١">' +
          '<input class="bk-in" data-k="title" data-ci="' + ci + '" data-li="' + li + '" value="' + esc(l.title || "") + '" placeholder="عنوان الدرس">' +
          '<input class="bk-in sm" data-k="page" data-ci="' + ci + '" data-li="' + li + '" value="' + esc(l.page || "") + '" placeholder="صفحة" inputmode="numeric">' +
          bodyBtnHtml(ci, li, l) +
          ocrBtnHtml(ci, li, l) +
          '<button class="mini danger" data-delles="' + ci + ':' + li + '" aria-label="حذف الدرس">' + icon("close", 14) + "</button>" +
          "</div>";
      });
      html += '<button class="bk-addles" data-addles="' + ci + '">+ درس</button></div></div>';
    });
    box.innerHTML = html || '<div class="empty">مفيش فصول — ضيف فصل.</div>';

    box.querySelectorAll("[data-delch]").forEach(function (b) {
      b.onclick = function () { S.chapters.splice(+b.getAttribute("data-delch"), 1); drawTree(); };
    });
    box.querySelectorAll("[data-delles]").forEach(function (b) {
      b.onclick = function () {
        var p = b.getAttribute("data-delles").split(":");
        S.chapters[+p[0]].lessons.splice(+p[1], 1);
        drawTree();
      };
    });
    box.querySelectorAll("[data-view]").forEach(function (b) {
      b.onclick = function () {
        var p = b.getAttribute("data-view").split(":");
        showBody(+p[0], +p[1]);
      };
    });
    box.querySelectorAll("[data-ocr]").forEach(function (b) {
      b.onclick = function () {
        var p = b.getAttribute("data-ocr").split(":");
        runOcrOne(+p[0], +p[1], b);
      };
    });
    box.querySelectorAll("[data-addles]").forEach(function (b) {
      b.onclick = function () {
        collectTree();
        S.chapters[+b.getAttribute("data-addles")].lessons.push({ number: "", title: "", page: null });
        drawTree();
      };
    });
  }

  function collectTree() {
    var out = _collectTree();
    saveState();
    return out;
  }

  function _collectTree() {
    var box = document.getElementById("bkTree");
    if (!box) return;
    box.querySelectorAll("input[data-k]").forEach(function (inp) {
      var ci = +inp.getAttribute("data-ci");
      var li = inp.getAttribute("data-li");
      var k = inp.getAttribute("data-k");
      if (!S.chapters[ci]) return;
      if (li === null) S.chapters[ci][k] = inp.value;
      else if (S.chapters[ci].lessons[li]) S.chapters[ci].lessons[li][k] = inp.value;
    });
  }

  function structure() {
    collectTree();
    return {
      book_title: S.title,
      term: S.term,
      chapters: S.chapters.map(function (c, i) {
        return {
          title: String(c.title || "").trim() || ("فصل " + (i + 1)),
          page: num(c.page), page_to: num(c.page_to),
          position: i + 1,
          lessons: (c.lessons || []).map(function (l, j) {
            return {
              number: l.number || "", title: String(l.title || "").trim(),
              page: num(l.page), position: j + 1,
              /* النص الغلط (حقوق الطبع/محتويات) مش بيتبعت للمنصة خالص */
              body: (function () { var i = bodyIssue(l); return (i === "front" || i === "other") ? "" : (l.body || ""); })(),
              pages: l.pages || ""
            };
          }).filter(function (l) { return l.title; })
        };
      })
    };
  }

  /* ---------------- ٤) الإدخال ---------------- */
  /* بعد الإدخال: بنجيب أرقام الوحدات والدروس اللي اتكتبت فعلًا، عشان
     التوليد والحفظ يتحددوا بالرقم مش بالاسم. قبل كده كان الحفظ بيدور على
     الدرس بالعنوان، ولو نفس الاسم موجود في صفين كان ممكن يتحفظ على الغلط.
     لو الاسم متكرر بنسيب الرقم فاضي والنداء بيرفض بدل ما يخمّن. */
  function mapSaved() {
    S.savedIds = { unit: {}, lesson: {} };
    if (!S.gradeId || !API.listUnits) return Promise.resolve(0);
    return API.listUnits(S.gradeId).then(function (units) {
      var list = units || [];
      list.forEach(function (u) {
        var k = normTitle(u.title);
        (S.savedIds.unit[k] = S.savedIds.unit[k] || []).push(u.id);
      });
      var ids = list.map(function (u) { return u.id; });
      if (!ids.length) return 0;
      return API.listLessonsForUnits(ids).then(function (lessons) {
        (lessons || []).forEach(function (l) {
          var k = normTitle(l.title);
          (S.savedIds.lesson[k] = S.savedIds.lesson[k] || []).push(l.id);
        });
        return (lessons || []).length;
      });
    }).catch(function () { return 0; });
  }

  /* رقم الوحدة/الدرس من الاسم — بس لو الاسم فريد في الصف */
  function idOf(kind, title) {
    var m = (S.savedIds && S.savedIds[kind]) || {};
    var a = m[normTitle(title)] || [];
    return a.length === 1 ? a[0] : null;
  }

  /* النص الغلط اللي اتخزن من استيراد قديم (صفحة حقوق الطبع) بيتشال من الدرس
     في المنصة، عشان الطالب ما يشوفهوش كإنه الدرس. مش بنمسح غير النص اللي فيه
     علامة صفحة حقوق/محتويات ومفيهوش ولا كلمة من عنوان الدرس. */
  function clearWrongBodies() {
    if (!API.bookClearBody) return Promise.resolve(0);
    var bad = [];
    S.chapters.forEach(function (c) {
      (c.lessons || []).forEach(function (l) {
        if (!l || !l.title || l.ocr) return;
        var f = frontMarks(l.body);
        if (!frontPage(f, l.body)) return;
        if (String(l.body || "").length > 4000) return;
        var hit = titleWords(l.title).some(function (w) { return f.nb.indexOf(w) >= 0; });
        if (!hit) bad.push(l);
      });
    });
    if (!bad.length) return Promise.resolve(0);
    var done = 0, chain = Promise.resolve();
    bad.forEach(function (l) {
      chain = chain.then(function () {
        /* الحارس: النص المخزّن في المنصة لسه هو النص الغلط؟ لو اتغيّر منمسحوش */
        var stillWrong = function (stored) {
          var f = frontMarks(stored);
          if (!frontPage(f, stored)) return false;
          return !titleWords(l.title).some(function (w) { return f.nb.indexOf(w) >= 0; });
        };
        return API.bookClearBody({ id: idOf("lesson", l.title), title: l.title }, stillWrong).then(function () { done++; }).catch(function () {});
      });
    });
    return chain.then(function () { return done; });
  }

  function apply() {
    collectTree();
    /* بعد ما المدرس يصحّح أرقام الصفحات: الدرس اللي كان من غير صفحة بياخد نصه */
    attachBodies(S.chapters);
    var st = structure();
    if (!st.chapters.length) { toast("مفيش فصول تدخلها"); return; }
    var btn = document.getElementById("bkApply");
    if (btn) { btn.disabled = true; btn.textContent = "جاري الإدخال…"; }
    API.bookSave({
      title: st.book_title, grade_id: S.gradeId, term: S.term,
      structure: st, page_count: S.pages.length
    }).then(function (row) {
      S.importId = row && row.id;
      return API.bookApply(S.importId);
    }).then(function (r) {
      if (r && r.ok === false) throw new Error(r.error || "الإدخال وقف");
      S.result = r || {};
      return mapSaved().then(function () {
        return clearWrongBodies();
      }).then(function (cleared) {
        S.cleared = cleared;
        return r;
      });
    }).then(function (r) {
      S.result = r || {};
      S.step = 4;
      drawStep();
      saveState(true);
      toast(S.cleared ? ("تم الإدخال · اتصلح نص " + S.cleared + " درس") : "تم الإدخال");
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = "اعتماد وإدخال في المنصة"; }
      setMsg("مشكلة: " + ((e && e.message) || "جرّب تاني"), true);
    });
  }

  function drawResult(body) {
    var r = S.result || {};
    var html = '<div class="bk-card">' +
      '<div class="bk-review-head"><div><b>اتضاف للمنصة</b><span>' + esc(termLabel(r.term || S.term)) + "</span></div>" +
      '<span class="bk-pill ok">تم</span></div>' +
      '<div class="bk-stats">' +
        '<div><b>' + (r.units_new || 0) + "</b><span>فصل جديد</span></div>" +
        '<div><b>' + (r.units_updated || 0) + "</b><span>فصل متحدّث</span></div>" +
        '<div><b>' + (r.lessons_new || 0) + "</b><span>درس جديد</span></div>" +
        '<div><b>' + (r.lessons_updated || 0) + "</b><span>درس متحدّث</span></div>" +
      "</div>" +
      '<p class="small muted" style="margin:10px 0">من كل درس تقدر تولّد مذكرة أو امتحان من نص الدرس اللي اتخزن وقت الاستيراد.' +
        (noBodyCount() ? " فيه " + (noBodyCount() === 1 ? "درس واحد" : noBodyCount() + " دروس") + " من غير نص — لو الكتاب مسكانر، اعمله استيراد تاني واستخدم «استخرج نص الدروس» في شاشة المراجعة قبل الاعتماد." : "") +
      "</p>" +
      memoPanelHtml() +
      examPanelHtml() +
      unitExamPanelHtml() +
      '<div class="bk-lesson-list">';
    S.chapters.forEach(function (c, ci) {
      (c.lessons || []).forEach(function (l) {
        if (!l.title) return;
        var issue = bodyIssue(l);
        var chars = String(l.body || "").replace(/\s+/g, " ").trim().length;
        var examDone = S.examDone[l.title] || 0;
        var state = issue
          ? ' · <b style="color:#c0392b">' + esc(stateShort(l)) + "</b>"
          : " · " + chars + " حرف" +
            (examDone ? " · " + (examDone === 1 ? "امتحان واحد" : examDone + " امتحانات") : "");
        html += '<div class="bk-gen" data-lesson="' + esc(l.title) + '">' +
          '<div class="bk-gen-t"><b>' + esc(l.title) + "</b><span>" + esc(c.title || "") + state + "</span></div>" +
          (issue
            ? '<button class="mini-btn" data-view="' + esc(l.title) + '" title="اعرض النص">' + icon("eye", 14) + " النص</button>"
            : "") +
          '<button class="mini-btn" data-memo="' + esc(l.title) + '"' + (issue ? " disabled" : "") +
            (issue ? ' style="opacity:.4;cursor:not-allowed" title="' + esc(ISSUE_MSG[issue]) + '"' : "") + ">" + icon("pen", 14) + " مذكرة</button>" +
          '<button class="mini-btn" data-exam="' + esc(l.title) + '"' + (issue ? " disabled" : "") +
            (issue ? ' style="opacity:.4;cursor:not-allowed" title="' + esc(ISSUE_MSG[issue]) + '"' : "") + ">" + icon("quiz", 14) + " امتحانات</button>" +
          "</div>";
      });
      html += unitRowHtml(c, ci);
    });
    html += "</div>" +
      (badLessons().length
        ? '<button class="btn btn-ghost btn-block" id="bkBack" style="margin-top:10px">رجوع للمراجعة وصلّح الدروس دي</button>'
        : "") +
      '<button class="btn btn-ghost btn-block" id="bkAgain" style="margin-top:10px">استيراد كتاب تاني</button>' +
      "</div>";
    body.innerHTML = html;

    document.getElementById("bkAgain").onclick = function () { mount(document.getElementById("view")); };
    var bk = document.getElementById("bkBack");
    if (bk) bk.onclick = function () { S.step = 3; drawStep(); };
    body.querySelectorAll("[data-view]").forEach(function (b) {
      b.onclick = function () {
        var t = b.getAttribute("data-view");
        S.chapters.forEach(function (c, ci) {
          (c.lessons || []).forEach(function (l, li) { if (l.title === t) showBody(ci, li); });
        });
      };
    });
    body.querySelectorAll("[data-memo]").forEach(function (b) {
      b.onclick = function () { gen("memo", b.getAttribute("data-memo")); };
    });
    body.querySelectorAll("[data-exam]").forEach(function (b) {
      b.onclick = function () {
        var l = findLesson(b.getAttribute("data-exam"));
        if (!l) return;
        var issue = bodyIssue(l);
        if (issue) {
          toast(ISSUE_MSG[issue] + " — مش هينفع نولّد امتحانات منه. " + fixHint(l));
          return;
        }
        genExams(l, false);
      };
    });
    body.querySelectorAll("[data-unitexam]").forEach(function (b) {
      b.onclick = function () {
        var t = b.getAttribute("data-unitexam");
        var c = null;
        S.chapters.forEach(function (x) { if (x.title === t) c = x; });
        genUnitFor(c);
      };
    });
    var mb = document.getElementById("bkMemoAll");
    if (mb) mb.onclick = memoAll;
    refreshMemoPanel();
    bindExamPanel();
    bindUnitPanel();
  }

  /* صف الوحدة في شاشة النتيجة: زرار امتحانات الوحدة + اللي اتكتب منها */
  function unitRowHtml(c, ci) {
    var lessons = unitLessonsOf(c);
    var done = S.unitDone[c.title] || 0;
    var title = String(c.title || "").trim() || ("فصل " + (ci + 1));
    return '<div class="bk-gen bk-unit" data-unit="' + esc(c.title) + '">' +
      '<div class="bk-gen-t"><b>' + esc(title) + "</b><span>" +
        (lessons.length
          ? lessons.length + (lessons.length === 1 ? " درس بنص" : " دروس بنص")
          : "مفيش دروس ليها نص") +
        (done ? " · " + (done === 1 ? "امتحان وحدة واحد" : done + " امتحانات وحدة") : "") +
      "</span></div>" +
      '<button class="mini-btn" data-unitexam="' + esc(c.title) + '"' +
        (lessons.length ? "" : ' disabled style="opacity:.4;cursor:not-allowed"') + ">" +
        icon("quiz", 14) + " امتحانات الوحدة</button>" +
      "</div>";
  }

  /* لوحة المذكرات في شاشة النتيجة: زرار واحد يكتب شرح لكل الدروس اللي
     ليها نص، وعدّاد بيتحرك مع كل مذكرة */
  function memoPanelHtml() {
    var total = lessonsWithText().length;
    var skipped = 0;
    S.chapters.forEach(function (c) {
      (c.lessons || []).forEach(function (l) {
        if (l && String(l.title || "").trim() && bodyIssue(l)) skipped++;
      });
    });
    var box = "background:var(--card-2);border:1px solid var(--line);border-radius:12px;padding:8px 10px;margin-bottom:8px;line-height:1.9";
    return '<div class="small" style="' + box + '">' +
      "مذكرة الشرح بتتكتب من نص الدرس نفسه: شرح كامل + أشكال من صفحات الكتاب + خريطة ذهنية، وبتبان للطالب جوه الدرس وبتنطبع." +
      (skipped ? "<br>فيه " + (skipped === 1 ? "درس واحد" : skipped + " دروس") + " من غير نص هيتخطى." : "") +
      '<div id="bkMemoProg" class="small" style="margin-top:6px"></div>' +
      '<button class="mini-btn" id="bkMemoAll" style="margin-top:8px"></button>' +
      "</div>";
  }

  function findLesson(title) {
    var out = null;
    S.chapters.forEach(function (c) {
      (c.lessons || []).forEach(function (l) { if (l.title === title) out = l; });
    });
    return out;
  }

  /* مش بنولّد من نص مش نص الدرس. الحاجز ده في العميل وفي الدالة الاتنين. */
  function fixHint(l) {
    if (l && l.page_flag === "notfound") return "اكتب رقم صفحة الدرس الصح في شاشة المراجعة، أو دوس «نص» لو صفحاته صور.";
    if (rangeOf(l).from == null) return "اكتب رقم صفحة الدرس في شاشة المراجعة الأول.";
    if (imagePagesIn(rangeOf(l)).length) return "دوس «نص» جنب الدرس في شاشة المراجعة.";
    return "راجع صفحة الدرس في شاشة المراجعة.";
  }

  function gen(kind, title) {
    var l = findLesson(title);
    if (!l) return;
    var issue = bodyIssue(l);
    if (issue) {
      toast(ISSUE_MSG[issue] + " — مش هينفع نولّد " + (kind === "memo" ? "مذكرة" : "امتحان") + " منه. " + fixHint(l));
      return;
    }
    var head = "بنكتب مذكرة شرح " + (l.title || "");
    toast("بنكتب المذكرة…");
    aiCall(kind, { title: l.title, body: l.body, grade: S.gradeId, term: S.term }, head)
      .then(function (r) {
        if (r && r.ok === false) throw new Error(r.error || "التوليد وقف");
        var text = String((r && r.memo) || "").trim();
        if (!text) throw new Error("المذكرة رجعت فاضية");
        if (r && r.cut_chars > 0) {
          toast("نص الدرس أطول من الحد — الشرح اتكتب من " + Math.round((r.text_chars - r.cut_chars) / 1000) +
            " ألف حرف من " + Math.round(r.text_chars / 1000));
        }
        setMsg(head + " · بنجهّز أشكال من الكتاب");
        return makeFigures(l).then(function (figs) {
          setMsg("");
          showMemo(l, attachFigures(text, figs), false);
        });
      })
      .catch(function (e) {
        setMsg("");
        toast((e && e.rate) ? "حد استخدام Gemini قفل — استنى شوية وجرّب تاني"
          : "مشكلة: " + ((e && e.message) || "جرّب تاني"));
      });
  }

  /* ---------------- أشكال المذكرة من صفحات الكتاب ----------------
     بنرسم صفحة من ملف الكتاب اللي اتحلّل (نفس pdf.js)، نرفعها على تخزين
     المنصة، ونحط مسارها في المذكرة في المكان اللي المفروض يبان فيه شكل.
     مفيش خدمة صور مدفوعة، ومفيش نداء ذكاء اصطناعي زيادة: الرسم محلي،
     والرفع مرة واحدة لكل شكل. */
  function renderPageBlob(n, scale, quality, doc) {
    var pdf = doc || S.pdf;
    if (!pdf) return Promise.reject(new Error("ملف الكتاب مش محمّل"));
    return pdf.getPage(n).then(function (page) {
      var vp = page.getViewport({ scale: scale });
      var c = document.createElement("canvas");
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      return page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise.then(function () {
        return new Promise(function (res, rej) {
          c.toBlob(function (b) { b ? res(b) : rej(new Error("الصفحة مش اترسمت")); }, "image/jpeg", quality);
        });
      });
    });
  }

  /* صور صفحات للذكاء الاصطناعي: أسئلة الرسم بتتاخد من الشكل اللي في
     الصفحة، فالموديل لازم يشوف الصفحة. مش بتترفع ولا بتتحفظ — بتتبعت في
     النداء بس، والأشكال اللي بتتحفظ هي اللي السؤال اختارها. */
  function renderPageImages(nums, doc) {
    var out = [];
    var chain = Promise.resolve();
    var maxN = doc ? doc.numPages : S.pageCount;
    (nums || []).forEach(function (n) {
      chain = chain.then(function () {
        if (n < 1 || (maxN && n > maxN)) return null;
        return renderPageBlob(n, 1.1, 0.72, doc).then(function (blob) {
          return new Promise(function (res) {
            var fr = new FileReader();
            fr.onload = function () {
              var b64 = String(fr.result || "").split(",")[1];
              if (b64) out.push({ n: n, image: b64 });
              res();
            };
            fr.onerror = function () { res(); };
            fr.readAsDataURL(blob);
          });
        }).catch(function () { return null; });
      });
    });
    return chain.then(function () { return out; });
  }

  /* صفحات ممكن يكون فيها شكل للدرس: أول صفحة وصفحة من نص الدرس */
  function diagramPages(l) {
    var r = rangeOf(l);
    if (r.from == null) return [];
    var to = r.to == null ? r.from : r.to;
    var out = [r.from];
    if (to > r.from + 1) out.push(r.from + Math.floor((to - r.from) / 2));
    return out.slice(0, 2);
  }

  function pageImages(l) {
    if (!S.pdf || !diagramPages(l).length) return Promise.resolve([]);
    return renderPageImages(diagramPages(l));
  }

  /* سؤال الرسم محتاج صورة الصفحة اللي فيها الشكل. بنرفعها مرة واحدة لكل
     صفحة، ولو الرفع فشل السؤال بيتشال — سؤال رسم من غير شكل مش سؤال. */
  function attachDiagramFigures(qs, doc) {
    var wanted = {};
    (qs || []).forEach(function (q) {
      if (q && q.type === "diagram" && q.page != null) wanted[q.page] = true;
    });
    var pages = Object.keys(wanted).map(Number);
    if (!pages.length) return Promise.resolve(qs);
    var src = doc || S.pdf;
    var maxN = doc ? doc.numPages : S.pageCount;
    if (!src || !API.upload) {
      return Promise.resolve((qs || []).filter(function (q) { return q.type !== "diagram"; }));
    }
    var cache = {};
    var chain = Promise.resolve();
    pages.forEach(function (n) {
      chain = chain.then(function () {
        if (n < 1 || (maxN && n > maxN)) return null;
        return renderPageBlob(n, FIG_SCALE, FIG_QUALITY, doc).then(function (blob) {
          var file = new File([blob], "book-figure-p" + n + ".jpg", { type: "image/jpeg" });
          return API.upload(file, "book-figures").then(function (path) {
            if (path) cache[n] = path;
          });
        }).catch(function () { return null; });
      });
    });
    return chain.then(function () {
      return (qs || []).map(function (q) {
        if (!q || q.type !== "diagram") return q;
        var path = cache[q.page];
        if (!path) return null;
        q.figure_path = path;
        q.figure_caption = q.caption || ("شكل من كتاب الوزارة — صفحة " + q.page);
        return q;
      }).filter(Boolean);
    });
  }

  /* الصفحات اللي بتتحوّل أشكال: أول صفحة في الدرس، وصفحة من وسطه */
  function figurePages(l) {
    var r = rangeOf(l);
    if (r.from == null) return [];
    var to = r.to == null ? r.from : r.to;
    var out = [r.from];
    if (to > r.from + 1) out.push(r.from + Math.floor((to - r.from) / 2));
    return out.slice(0, FIG_MAX);
  }

  function makeFigures(l) {
    var pages = figurePages(l);
    if (!pages.length || !S.pdf || !API.upload) return Promise.resolve([]);
    var out = [];
    var chain = Promise.resolve();
    pages.forEach(function (n) {
      chain = chain.then(function () {
        if (n < 1 || (S.pageCount && n > S.pageCount)) return null;
        return renderPageBlob(n, FIG_SCALE, FIG_QUALITY).then(function (blob) {
          var file = new File([blob], "book-page-" + n + ".jpg", { type: "image/jpeg" });
          return API.upload(file, "book-figures").then(function (path) {
            /* التعليق مش بيربط المذكرة بصفحة الكتاب: المذكرة وثيقة لوحدها */
            if (path) out.push({ path: path, caption: "شكل توضيحي من كتاب الوزارة" });
            return null;
          });
        }).catch(function () { return null; });
      });
    });
    return chain.then(function () { return out; });
  }

  function figMark(f) {
    return "[[شكل: " + f.path + " | " + String(f.caption || "").replace(/[|\]]/g, " ") + "]]";
  }

  /* بنحط الأشكال مكان علامة [شكل] اللي الموديل كتبها. لو مكتبهاش، الشكل
     الأول بيروح قبل الخريطة الذهنية (أو في آخر المذكرة). */
  function attachFigures(text, figs) {
    var t = String(text == null ? "" : text);
    if (!figs || !figs.length) {
      return t.replace(/^[ \t]*\[شكل\][ \t]*$/gm, "").replace(/\[شكل\]/g, "");
    }
    var i = 0;
    t = t.replace(/^[ \t]*\[شكل\][ \t]*$/gm, function () {
      if (i >= figs.length) return "";
      return figMark(figs[i++]);
    });
    if (!i) {
      var mark = figMark(figs[0]);
      var at = t.search(/^[ \t]*<<\s*(?:خريطة|خريطه|map)\s*>>/m);
      if (at >= 0) t = t.slice(0, at) + mark + "\n\n" + t.slice(at);
      else t = t + "\n\n" + mark;
    }
    return t.replace(/\[شكل\]/g, "");
  }

  /* سطر التعريف فوق المذكرة — من غير أرقام صفحات الكتاب: المذكرة وثيقة
     لوحدها وصفحاتها بتيجي من محتواها */
  function memoMeta(l) {
    var bits = [termLabel(S.term)];
    var g = gradeName();
    if (g) bits.push(g);
    return bits.join(" · ");
  }

  function memoDocHtml(text, l) {
    if (window.EDU_MEMO) return window.EDU_MEMO.html(text, { title: (l && l.title) || "", meta: memoMeta(l) });
    return '<div class="bk-memo" style="line-height:1.9">' +
      esc(String(text || "")).replace(/\n/g, "<br>") + "</div>";
  }

  /* المذكرة زي ما هتظهر للطالب: نص + أشكال + خريطة ذهنية، ومعاها طباعة */
  function showMemo(l, text, saved) {
    var back = document.createElement("div");
    back.className = "modal-backdrop";
    var figs = (String(text || "").match(/\[\[\s*شكل\s*:/g) || []).length;
    back.innerHTML = '<div class="modal" style="max-width:760px">' +
      "<h3 style=\"margin:0 0 6px\">" + esc(l.title || "مذكرة") + "</h3>" +
      '<div class="small muted" style="margin-bottom:8px">' +
        (l.pages ? "صفحات " + esc(l.pages) + " · " : "") +
        (figs ? (figs === 1 ? "شكل واحد من الكتاب · " : figs + " أشكال من الكتاب · ") : "") +
        "خريطة ذهنية</div>" +
      '<div id="bkMemoBody" style="max-height:58vh;overflow:auto;padding-inline-end:4px">' + memoDocHtml(text, l) + "</div>" +
      '<div class="form-actions" style="flex-wrap:wrap;gap:6px">' +
        '<button class="btn btn-ghost" id="bkMemoPrint">طباعة</button>' +
        (saved
          ? '<button class="btn btn-primary" id="bkMemoClose">تمام</button>'
          : '<button class="btn btn-ghost" id="bkMemoCancel">إلغاء</button>' +
            '<button class="btn btn-primary" id="bkMemoSave">حفظ في الدرس</button>') +
      "</div></div>";
    document.body.appendChild(back);
    if (window.EDU_MEMO) window.EDU_MEMO.hydrate(back);
    var close = function () { back.remove(); };
    var pr = back.querySelector("#bkMemoPrint");
    if (pr) pr.onclick = function () {
      if (!window.EDU_MEMO) { toast("الطباعة محتاجة تحميل صفحة المنصة من جديد"); return; }
      window.EDU_MEMO.print(text, { title: l.title, meta: memoMeta(l) });
    };
    var cc = back.querySelector("#bkMemoCancel");
    if (cc) cc.onclick = close;
    var cl = back.querySelector("#bkMemoClose");
    if (cl) cl.onclick = close;
    var sv = back.querySelector("#bkMemoSave");
    if (sv) sv.onclick = function () {
      sv.disabled = true;
      sv.textContent = "بنحفظ…";
      API.bookSaveGenerated("memo", { id: idOf("lesson", l.title), title: l.title }, { memo: text }, S.gradeId).then(function () {
        S.memoDone[l.title] = true;
        close();
        drawResult(document.getElementById("bkBody"));
        toast("اتحفظت المذكرة في الدرس");
      }).catch(function (e) {
        sv.disabled = false;
        sv.textContent = "حفظ في الدرس";
        toast("مشكلة: " + ((e && e.message) || "جرّب تاني"));
      });
    };
  }

  /* ---------------- مذكرة شرح كاملة لكل الدروس ----------------
     المذكرة بتتكتب من نص الدرس نفسه، وبنفس الحاجز اللي بيمنع التوليد من نص
     مش بتاع الدرس. الدفعات بتمشي بنفس تنظيم سرعة الاستيراد (فاصل بين
     النداءات + سطر بيقول بنعمل إيه وفي انتظار قد إيه)، والدرس اللي مالهوش
     نص بيتخطى وبيتعدّ — مش بيتولّد من غيره. */
  function lessonsWithText() {
    var out = [];
    S.chapters.forEach(function (c, ci) {
      (c.lessons || []).forEach(function (l, li) {
        if (!l || !String(l.title || "").trim()) return;
        if (bodyIssue(l)) return;
        out.push({ ci: ci, li: li, l: l });
      });
    });
    return out;
  }

  function memoCandidates() {
    return lessonsWithText().filter(function (x) { return !S.memoDone[x.l.title]; });
  }

  function paintMemoProg(line) {
    var el = document.getElementById("bkMemoProg");
    if (!el) return;
    var total = lessonsWithText().length;
    var done = Object.keys(S.memoDone || {}).length;
    el.innerHTML = (line ? esc(line) + " · " : "") +
      "المذكرات اللي اتكتبت: <b>" + done + "</b> من " + total;
  }

  function refreshMemoPanel() {
    var btn = document.getElementById("bkMemoAll");
    if (!btn) return;
    var total = lessonsWithText().length;
    var left = memoCandidates().length;
    btn.disabled = !left || !!S.memoBusy;
    btn.textContent = !total
      ? "مفيش دروس ليها نص تتكتب منها مذكرة"
      : (!left
        ? "كل الدروس اللي ليها نص ليها مذكرة"
        : (left === total ? "اكتب مذكرة شرح لكل الدروس (" + left + ")"
          : "كمّل المذكرات الفاضلة (" + left + ")"));
    paintMemoProg();
  }

  function memoAll() {
    if (S.memoBusy) return;
    collectTree();
    var todo = memoCandidates();
    var skipped = S.chapters.reduce(function (a, c) {
      return a + (c.lessons || []).filter(function (l) {
        return l && String(l.title || "").trim() && bodyIssue(l);
      }).length;
    }, 0);
    if (!todo.length) {
      toast("كل الدروس اللي ليها نص ليها مذكرة");
      return;
    }
    S.memoBusy = true;
    var btn = document.getElementById("bkMemoAll");
    if (btn) { btn.disabled = true; btn.textContent = "بنكتب المذكرات…"; }
    var done = 0, failed = 0, stopped = false, figsTotal = 0, cut = 0;
    var chain = Promise.resolve();
    todo.forEach(function (x, i) {
      chain = chain.then(function () {
        if (stopped) return null;
        var head = "بنكتب مذكرة " + (i + 1) + " من " + todo.length + " · " + (x.l.title || "");
        paintMemoProg(head);
        setMsg(head);
        return aiCall("memo", { title: x.l.title, body: x.l.body, grade: S.gradeId, term: S.term }, head)
          .then(function (r) {
            if (r && r.ok === false) throw new Error(r.error || "التوليد وقف");
            var text = String((r && r.memo) || "").trim();
            if (!text) throw new Error("المذكرة رجعت فاضية");
            if (r && r.cut_chars > 0) cut++;
            paintMemoProg(head + " · بنجهّز أشكال من الكتاب");
            return makeFigures(x.l).then(function (figs) {
              figsTotal += figs.length;
              return API.bookSaveGenerated("memo", { id: idOf("lesson", x.l.title), title: x.l.title }, { memo: attachFigures(text, figs) }, S.gradeId)
                .then(function () {
                  S.memoDone[x.l.title] = true;
                  done++;
                });
            });
          })
          .catch(function (e) {
            /* الحد قفل: بنوقف ونحفظ اللي اتكتب، والزرار بيكمّل من الفاضل */
            if (e && e.rate) { stopped = true; return null; }
            failed++;
          });
      });
    });
    return chain.then(function () {
      S.memoBusy = false;
      var left = memoCandidates().length;
      var msg = (stopped ? "وقفنا عند حد الاستخدام. اتكتبت " : "خلص: اتكتبت ") +
        (done === 1 ? "مذكرة درس واحد" : done + " مذكرة") +
        (skipped ? " · " + (skipped === 1 ? "درس واحد من غير نص اتخطى" : skipped + " دروس من غير نص اتخطّت") : "") +
        (failed ? " · " + (failed === 1 ? "درس واحد مشي بخطأ" : failed + " دروس مشيوا بخطأ") : "") +
        (figsTotal ? " · " + figsTotal + " شكل من الكتاب" : "") +
        (cut ? " · " + cut + " درس نصه أطول من الحد فالمذكرة اتكتبت من أوله" : "") +
        (left ? " · فاضل " + left + " — دوس الزرار تاني وهو بيكمّل من اللي فاضل" : "");
      drawResult(document.getElementById("bkBody"));
      setMsg(msg, stopped);
      toast(msg);
    });
  }


  /* ---------------- امتحانات الدرس ----------------
     امتحان واحد في النداء الواحد، وبين النداءات نفس الفاصل بتاع الاستيراد
     (paceWaitMs) عشان حد Gemini المجاني. كل امتحان بياخد زاوية مختلفة في
     الدرس، وبيتبعت له أسئلة الامتحانات اللي اتكتبت قبله عشان ما يكرّرهاش.
     الأسئلة صح/غلط + اختياري، وأكتر من ١٥ سؤال في الامتحان. */

  var EXAM_COUNTS = [2, 3, 4];
  var EXAM_QS = [16, 20, 25];
  var EXAM_ESSAY = [0, 2, 3, 4];
  var EXAM_DIAGRAM = [0, 1, 2, 3];
  var UNIT_EXAM_COUNTS = [1, 2, 3];
  var EXAM_MIN_Q = 16;

  function examSel(style) {
    return 'style="padding:6px 8px;border-radius:9px;border:1px solid var(--line);background:var(--card);font-family:inherit;font-size:13px;color:var(--ink);' + (style || "") + '"';
  }

  function pickHtml(id, list, cur, label) {
    return "<label>" + label + ' <select id="' + id + '" ' + examSel() + ">" +
      list.map(function (n) {
        return '<option value="' + n + '"' + (cur === n ? " selected" : "") + ">" + n + "</option>";
      }).join("") + "</select></label>";
  }

  function examPanelHtml() {
    var box = "background:var(--card-2);border:1px solid var(--line);border-radius:12px;padding:8px 10px;margin-bottom:8px;line-height:1.9";
    return '<div class="small" style="' + box + '">' +
      "الامتحان بيتكتب من نص الدرس: اختياري + صح وغلط + مقالي (علل / ماذا يحدث لو / صوب الخطأ / ما النتائج المترتبة على) + أسئلة رسم من صفحات الكتاب، وأكتر من امتحان على نفس الدرس في مرة واحدة — كل امتحان بيتحفظ لوحده والطالب بيعملهم ورا بعض." +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:6px">' +
        pickHtml("bkExamCount", EXAM_COUNTS, S.examCount, "عدد الامتحانات") +
        pickHtml("bkExamQ", EXAM_QS, S.examQ, "أسئلة لكل امتحان") +
        pickHtml("bkExamEssay", EXAM_ESSAY, S.examEssay, "مقالي") +
        pickHtml("bkExamDiagram", EXAM_DIAGRAM, S.examDiagram, "رسم") +
      "</div>" +
      '<div class="small muted" style="margin-top:4px">أسئلة الرسم بتتولد من صفحات الدرس في الكتاب، وبتتحفظ صورتها مع السؤال.</div>' +
      '<div id="bkExamProg" class="small" style="margin-top:6px"></div>' +
      '<button class="mini-btn" id="bkExamAll" style="margin-top:8px"></button>' +
      "</div>";
  }

  function paintExamProg(line) {
    var el = document.getElementById("bkExamProg");
    if (!el) return;
    el.textContent = line || "";
  }

  function refreshExamPanel() {
    var btn = document.getElementById("bkExamAll");
    if (!btn) return;
    var lessons = lessonsWithText();
    var left = lessons.filter(function (x) { return !S.examDone[x.l.title]; });
    var calls = left.length * (S.examCount || 3);
    btn.disabled = !left.length || !!S.examBusy;
    btn.textContent = !lessons.length
      ? "مفيش دروس ليها نص تتكتب منها امتحانات"
      : (!left.length
        ? "كل الدروس اللي ليها نص ليها امتحانات"
        : "اعمل امتحانات لكل الدروس اللي ليها نص (" + left.length + " درس × " + (S.examCount || 3) + " = " + calls + " نداء)");
  }

  function bindExamPanel() {
    var c = document.getElementById("bkExamCount");
    var q = document.getElementById("bkExamQ");
    var e = document.getElementById("bkExamEssay");
    var d = document.getElementById("bkExamDiagram");
    if (c) c.onchange = function () { S.examCount = num(c.value) || 3; refreshExamPanel(); };
    if (q) q.onchange = function () { S.examQ = num(q.value) || 20; };
    if (e) e.onchange = function () { S.examEssay = num(e.value) || 0; };
    if (d) d.onchange = function () { S.examDiagram = num(d.value) || 0; };
    var all = document.getElementById("bkExamAll");
    if (all) all.onclick = examAll;
    refreshExamPanel();
  }

  /* معاينة امتحان واحد جوه نافذة الحفظ */
  function examPreviewHtml(ex, i) {
    var qs = ex.questions || [];
    var counts = { mcq: 0, tf: 0, essay: 0, diagram: 0 };
    qs.forEach(function (q) {
      var k = q.kind || q.type || "mcq";
      if (counts[k] == null) k = "mcq";
      counts[k]++;
    });
    var bits = [];
    if (counts.mcq) bits.push(counts.mcq + " اختياري");
    if (counts.tf) bits.push(counts.tf + " صح/غلط");
    if (counts.essay) bits.push(counts.essay + " مقالي");
    if (counts.diagram) bits.push(counts.diagram + " رسم");
    var head = (ex.title || ("امتحان " + (i + 1))) + " · " + qs.length + " سؤال" + (bits.length ? " (" + bits.join(" و") + ")" : "");

    var body = qs.map(function (q, qi) {
      var kind = q.kind || q.type || "mcq";
      var line = "";
      if (kind === "essay") {
        line = '<div class="small" style="margin-top:4px"><b>الإجابة النموذجية:</b> ' + esc(q.answer || "—") +
          (Array.isArray(q.keywords) && q.keywords.length
            ? '<br><span class="muted">كلمات مفتاحية: ' + esc(q.keywords.join(" · ")) + "</span>" : "") + "</div>";
      } else if (kind === "diagram") {
        line = '<div class="small" style="margin-top:4px"><b>الشكل:</b> صفحة ' + esc(String(q.page || "—")) +
          (q.caption ? " — " + esc(q.caption) : "") +
          (Array.isArray(q.requirements) ? q.requirements.map(function (r, ri) {
            return '<div style="margin-top:4px">مطلوب ' + (ri + 1) + ": " + esc(r.prompt || "") +
              ' <span class="muted">→ ' + esc(r.answer || "") + "</span></div>";
          }).join("") : "") + "</div>";
      } else if (kind === "tf") {
        line = '<div class="small muted">صح / غلط — الإجابة: <b>' +
          ((q.answer === true || q.answer === 1 || q.answer === "صح") ? "صح" : "غلط") + "</b></div>";
      } else {
        line = "<ol>" + (q.options || []).map(function (o) {
          return "<li" + (o === q.answer ? ' style="font-weight:800"' : "") + ">" + esc(o) + "</li>";
        }).join("") + "</ol>";
      }
      return '<div class="bk-q"><b>' + (qi + 1) + ". " + esc(q.text || "") + "</b>" + line + "</div>";
    }).join("");

    return "<details" + (i === 0 ? " open" : "") + ' style="margin-bottom:8px;border:1px solid var(--line);border-radius:12px;padding:8px 10px">' +
      "<summary style=\"cursor:pointer;font-weight:700\">" + esc(head) + "</summary>" +
      (qs.length < EXAM_MIN_Q
        ? '<div class="small" style="color:#b45309;margin:6px 0">الامتحان ده ' + qs.length + " سؤال بس — أقل من ١٦. جرّب توليده تاني.</div>"
        : "") +
      '<div style="max-height:42vh;overflow:auto;margin-top:6px">' + body + "</div></details>";
  }

  /* owner = { kind: "lesson" | "unit", title } */
  function showExamSet(owner, exams, stopped, wanted) {
    var back = document.createElement("div");
    back.className = "modal-backdrop";
    var total = exams.reduce(function (a, e) { return a + (e.questions || []).length; }, 0);
    var short = exams.filter(function (e) { return (e.questions || []).length < EXAM_MIN_Q; }).length;
    var isUnit = owner.kind === "unit";
    back.innerHTML = '<div class="modal" style="max-width:760px">' +
      "<h3 style=\"margin:0 0 6px\">" + (isUnit ? "امتحانات الوحدة: " : "امتحانات: ") + esc(owner.title || "") + "</h3>" +
      '<div class="small muted" style="margin-bottom:10px">' +
        exams.length + (exams.length === 1 ? " امتحان" : " امتحانات") + " · " + total + " سؤال · " +
        (stopped ? "وقفنا عند حد الاستخدام قبل ما نكمل " + wanted : "اختياري + صح/غلط + مقالي + رسم") +
      "</div>" +
      (short ? '<div class="small" style="color:#b45309;margin-bottom:8px">فيه ' + short + " امتحان أقل من ١٦ سؤال — تقدر تحفظه زي ما هو أو تولّد تاني.</div>" : "") +
      (owner.note ? '<div class="small muted" style="margin-bottom:8px">' + esc(owner.note) + "</div>" : "") +
      '<div id="bkExamList">' + exams.map(examPreviewHtml).join("") + "</div>" +
      '<div class="form-actions" style="flex-wrap:wrap;gap:6px">' +
        '<button class="btn btn-ghost" id="bkExamCancel">إلغاء</button>' +
        '<button class="btn btn-primary" id="bkExamSave" style="flex:1 1 160px">حفظ الامتحانات</button>' +
      "</div></div>";
    document.body.appendChild(back);
    var close = function () { back.remove(); };
    back.querySelector("#bkExamCancel").onclick = close;
    back.querySelector("#bkExamSave").onclick = function () {
      var btn = this;
      btn.disabled = true;
      btn.textContent = "بنحفظ…";
      var save = isUnit
        ? API.bookSaveUnitExams(owner.title, exams, S.gradeId)
        : API.bookSaveExams(owner.title, exams, S.gradeId);
      save.then(function (saved) {
        if (isUnit) S.unitDone[owner.title] = (S.unitDone[owner.title] || 0) + (saved || []).length;
        else S.examDone[owner.title] = (S.examDone[owner.title] || 0) + (saved || []).length;
        close();
        var bkBody = document.getElementById("bkBody");
        if (bkBody) drawResult(bkBody);
        if (owner.after) owner.after(saved || []);
        var n = (saved || []).length;
        toast("اتحفظ " + n + (n === 1 ? " امتحان" : " امتحانات") + (isUnit ? " على الوحدة" : " على الدرس"));
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "حفظ الامتحانات";
        toast("مشكلة: " + ((e && e.message) || "جرّب تاني"));
      });
    };
  }

  /* سؤال صح/غلط: الاختيارين صح/غلط بالترتيب */
  function isTFQ(q) {
    if (q && q.type === "tf") return true;
    var o = (q && Array.isArray(q.options)) ? q.options : [];
    return o.length === 2 && /^(صح|صواب|صحيح)$/.test(String(o[0] || "").trim()) && /^(غلط|خطأ|خطا)$/.test(String(o[1] || "").trim());
  }
  function tfAnswer(q) {
    if (q.answer === true || q.answer === 1 || q.answer === "صح") return 0;
    if (q.answer === false || q.answer === 0 || q.answer === "غلط") return 1;
    var o = (q && Array.isArray(q.options)) ? q.options : [];
    var at = o.indexOf(q && q.answer);
    return at === 1 ? 1 : 0;
  }

  /* بيولّد مجموعة امتحانات لدرس واحد. auto = true معناها احفظ على طول
     (الكتابة لكل الدروس) بدل ما تفتح نافذة معاينة.
     الأسئلة: اختياري + صح/غلط + مقالي + رسم، وكل امتحان بياخد زاوية مختلفة. */
  function genExams(l, auto) {
    if (S.examBusy) { toast("فيه امتحانات بتتكتب دلوقتي — استنى تخلص"); return Promise.resolve(); }
    var count = S.examCount || 3;
    var want = S.examQ || 20;
    S.examBusy = true;
    S.examStopped = false;
    var exams = [];
    var avoid = [];
    var stopped = false;
    var chain = Promise.resolve();

    /* صور صفحات الدرس مرة واحدة: بتتبعت مع كل امتحان عشان أسئلة الرسم */
    var pagesP = S.examDiagram ? pageImages(l) : Promise.resolve([]);

    for (var i = 1; i <= count; i++) {
      (function (n) {
        chain = chain.then(function () {
          if (stopped) return null;
          var head = (auto ? "امتحانات " + (l.title || "") + " · " : "") + "بنكتب امتحان " + n + " من " + count;
          setMsg(head);
          paintExamProg(head);
          return pagesP.then(function (pages) {
            return aiCall("exam", {
              title: l.title, body: l.body, grade: S.gradeId, grade_name: S.gradeLabel || "",
              term: S.term, index: n, count: count, questions: want,
              essay: S.examEssay || 0,
              diagram: pages.length ? (S.examDiagram || 0) : 0,
              pages: pages,
              avoid: avoid
            }, head);
          }).then(function (r) {
            if (r && r.ok === false) throw new Error(r.error || "التوليد وقف");
            var ex = (r && r.exam) || { title: r && r.title, questions: (r && r.questions) || [] };
            var qs = (ex.questions || []).filter(function (q) { return q && q.text; });
            if (!qs.length) throw new Error("الامتحان رجع فاضي");
            return attachDiagramFigures(qs).then(function (qs2) {
              if (!qs2.length) throw new Error("الامتحان رجع فاضي");
              exams.push({ title: ex.title || ("امتحان " + n + " — " + (l.title || "")), questions: qs2 });
              qs2.forEach(function (q) { avoid.push(q.text); });
              return null;
            });
          }).catch(function (e) {
            if (e && e.rate) { stopped = true; return null; }
            throw e;
          });
        });
      })(i);
    }
    return chain.then(function () {
      S.examBusy = false;
      S.examStopped = stopped;
      setMsg("");
      paintExamProg("");
      if (!exams.length) {
        toast(stopped ? "حد استخدام Gemini قفل — استنى شوية وجرّب تاني" : "مفيش امتحان اتكتب — جرّب تاني");
        refreshExamPanel();
        return null;
      }
      if (!auto) {
        refreshExamPanel();
        showExamSet({ kind: "lesson", id: idOf("lesson", l.title), title: l.title }, exams, stopped, count);
        return null;
      }
      return API.bookSaveExams({ id: idOf("lesson", l.title), title: l.title }, exams, S.gradeId).then(function (saved) {
        S.examDone[l.title] = (S.examDone[l.title] || 0) + (saved || []).length;
        return (saved || []).length;
      });
    }).catch(function (e) {
      S.examBusy = false;
      setMsg("");
      paintExamProg("");
      refreshExamPanel();
      toast((e && e.rate) ? "حد استخدام Gemini قفل — استنى شوية وجرّب تاني" : "مشكلة: " + ((e && e.message) || "جرّب تاني"));
      return null;
    });
  }

  /* ---------------- امتحانات الوحدة ----------------
     نفس التوليد، بس من نص دروس الوحدة كلها. بيتحفظ على الوحدة نفسها،
     والطالب بيشوفه على صفحة الوحدة زي امتحانات الدرس على صفحة الدرس.
     الدرس اللي نصه مش نص درس بيتشال ومش بيتولّد منه حاجة (الحاجز في
     الدالة كمان، مش في الشاشة بس). */

  function unitLessonsOf(c) {
    return ((c && c.lessons) || []).filter(function (l) {
      return l && String(l.title || "").trim() && !bodyIssue(l);
    });
  }

  function pagesOfChapters(list) {
    var nums = [];
    (list || []).forEach(function (c) {
      (c.lessons || []).forEach(function (l) {
        var r = rangeOf(l);
        if (r.from == null) return;
        if (nums.indexOf(r.from) < 0) nums.push(r.from);
        var to = r.to == null ? r.from : r.to;
        if (to > r.from + 3) {
          var mid = r.from + Math.floor((to - r.from) / 2);
          if (nums.indexOf(mid) < 0) nums.push(mid);
        }
      });
    });
    return renderPageImages(nums.slice(0, 3));
  }

  /* count امتحانات لوحدة واحدة. بترجّع {exams, stopped} ومش بتحفظ —
     الحفظ في showExamSet عشان المدرس يشوف قبل ما يتكتب. */
  function genUnitExams(unitTitle, opts) {
    var o = opts || {};
    var lessons = o.lessons || [];
    if (!lessons.length) return Promise.reject(new Error("مفيش دروس ليها نص في الوحدة دي"));
    var count = o.count || 2;
    var want = o.questions || 20;
    var essay = o.essay != null ? o.essay : 4;
    var pages = o.pages || [];
    var doc = o.doc || null;
    var gradeId = o.gradeId || S.gradeId || null;
    var gradeName = o.gradeName || S.gradeLabel || "";
    var diagram = pages.length ? (o.diagram != null ? o.diagram : 2) : 0;
    var exams = [], avoid = [], stopped = false, note = "";
    var chain = Promise.resolve();

    for (var i = 1; i <= count; i++) {
      (function (n) {
        chain = chain.then(function () {
          if (stopped) return null;
          var head = "امتحانات " + unitTitle + " · بنكتب امتحان " + n + " من " + count;
          if (o.onProgress) o.onProgress(head);
          return aiCall("unit_exam", {
            unit_title: unitTitle, lessons: lessons,
            grade: gradeId, grade_name: gradeName, term: o.term || S.term,
            index: n, count: count, questions: want,
            essay: essay, diagram: diagram, pages: pages, avoid: avoid
          }, head).then(function (r) {
            if (r && r.ok === false) throw new Error(r.error || "التوليد وقف");
            var ex = (r && r.exam) || { title: r && r.title, questions: (r && r.questions) || [] };
            var qs = (ex.questions || []).filter(function (q) { return q && q.text; });
            if (!qs.length) throw new Error("الامتحان رجع فاضي");
            var nn = longNote(r && r.stats);
            if (nn && !note) note = nn;
            return attachDiagramFigures(qs, doc).then(function (qs2) {
              if (!qs2.length) throw new Error("الامتحان رجع فاضي");
              exams.push({ title: ex.title || ("امتحان الوحدة " + n), questions: qs2 });
              qs2.forEach(function (q) { avoid.push(q.text); });
              return null;
            });
          }).catch(function (e) {
            if (e && e.rate) { stopped = true; return null; }
            throw e;
          });
        });
      })(i);
    }
    return chain.then(function () { return { exams: exams, stopped: stopped, note: note }; });
  }

  function unitExamPanelHtml() {
    var box = "background:var(--card-2);border:1px solid var(--line);border-radius:12px;padding:8px 10px;margin-bottom:8px;line-height:1.9";
    return '<div class="small" style="' + box + '">' +
      "امتحانات الوحدة: نفس الامتحانات بس على دروس الوحدة كلها، وبتتحفظ على الوحدة والطالب بيشوفها في صفحة الوحدة." +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:6px">' +
        pickHtml("bkUnitCount", UNIT_EXAM_COUNTS, S.unitExamCount, "عدد الامتحانات") +
        pickHtml("bkUnitQ", EXAM_QS, S.unitExamQ, "أسئلة لكل امتحان") +
        pickHtml("bkUnitEssay", EXAM_ESSAY, S.unitEssay, "مقالي") +
        pickHtml("bkUnitDiagram", EXAM_DIAGRAM, S.unitDiagram, "رسم") +
      "</div>" +
      '<div id="bkUnitProg" class="small" style="margin-top:6px"></div>' +
      '<button class="mini-btn" id="bkUnitAll" style="margin-top:8px"></button>' +
      "</div>";
  }

  function paintUnitProg(line) {
    var el = document.getElementById("bkUnitProg");
    if (!el) return;
    el.textContent = line || "";
  }

  function unitCandidates() {
    var out = [];
    S.chapters.forEach(function (c) {
      if (!c || !String(c.title || "").trim()) return;
      if (!unitLessonsOf(c).length) return;
      if (S.unitDone[c.title]) return;
      out.push(c);
    });
    return out;
  }

  function refreshUnitPanel() {
    var btn = document.getElementById("bkUnitAll");
    if (!btn) return;
    var all = S.chapters.filter(function (c) { return c && String(c.title || "").trim() && unitLessonsOf(c).length; });
    var left = unitCandidates();
    btn.disabled = !left.length || !!S.unitBusy;
    btn.textContent = !all.length
      ? "مفيش وحدات فيها دروس ليها نص"
      : (!left.length
        ? "كل الوحدات اللي ليها دروس بنص ليها امتحانات"
        : "اعمل امتحانات الوحدات (" + left.length + " وحدة × " + (S.unitExamCount || 2) + " = " + (left.length * (S.unitExamCount || 2)) + " نداء)");
  }

  function bindUnitPanel() {
    var c = document.getElementById("bkUnitCount");
    var q = document.getElementById("bkUnitQ");
    var e = document.getElementById("bkUnitEssay");
    var d = document.getElementById("bkUnitDiagram");
    if (c) c.onchange = function () { S.unitExamCount = num(c.value) || 2; refreshUnitPanel(); };
    if (q) q.onchange = function () { S.unitExamQ = num(q.value) || 20; };
    if (e) e.onchange = function () { S.unitEssay = num(e.value) || 0; };
    if (d) d.onchange = function () { S.unitDiagram = num(d.value) || 0; };
    var all = document.getElementById("bkUnitAll");
    if (all) all.onclick = unitExamAll;
    refreshUnitPanel();
  }

  /* وحدة واحدة: توليد ← معاينة ← حفظ */
  function genUnitFor(c) {
    if (!c) return Promise.resolve(null);
    if (S.unitBusy) { toast("فيه امتحانات وحدة بتتكتب دلوقتي — استنى تخلص"); return Promise.resolve(null); }
    var lessons = unitLessonsOf(c).map(function (l) { return { title: l.title, body: l.body }; });
    if (!lessons.length) { toast("مفيش دروس ليها نص في الوحدة دي"); return Promise.resolve(null); }
    S.unitBusy = true;
    var want = S.unitExamCount || 2;
    setMsg("بنكتب امتحانات الوحدة…");
    return pagesOfChapters([c]).then(function (pages) {
      return genUnitExams(c.title, {
        count: want, questions: S.unitExamQ, essay: S.unitEssay, diagram: S.unitDiagram,
        lessons: lessons, pages: pages,
        onProgress: function (h) { setMsg(h); paintUnitProg(h); }
      });
    }).then(function (res) {
      S.unitBusy = false;
      setMsg("");
      paintUnitProg("");
      refreshUnitPanel();
      if (!res || !res.exams.length) {
        toast(res && res.stopped ? "حد استخدام Gemini قفل — استنى شوية وجرّب تاني" : "مفيش امتحان اتكتب — جرّب تاني");
        return null;
      }
      showExamSet({ kind: "unit", title: c.title }, res.exams, res.stopped, want);
      return null;
    }).catch(function (e) {
      S.unitBusy = false;
      setMsg("");
      paintUnitProg("");
      refreshUnitPanel();
      toast((e && e.rate) ? "حد استخدام Gemini قفل — استنى شوية وجرّب تاني" : "مشكلة: " + ((e && e.message) || "جرّب تاني"));
      return null;
    });
  }

  /* كل الوحدات اللي ليها دروس بنص، ورا بعض، ووقفة عند حد الاستخدام */
  function unitExamAll() {
    if (S.unitBusy) return;
    collectTree();
    S.unitBusy = true;
    var todo = unitCandidates();
    if (!todo.length) { toast("كل الوحدات اللي ليها دروس بنص ليها امتحانات"); return; }
    var btn = document.getElementById("bkUnitAll");
    if (btn) btn.disabled = true;
    var doneUnits = 0, doneExams = 0, stopped = false;
    var chain = Promise.resolve();
    todo.forEach(function (c, i) {
      chain = chain.then(function () {
        if (stopped) return null;
        var head = "امتحانات الوحدة " + (i + 1) + " من " + todo.length + " · " + (c.title || "");
        setMsg(head);
        paintUnitProg(head);
        var lessons = unitLessonsOf(c).map(function (l) { return { title: l.title, body: l.body }; });
        return pagesOfChapters([c]).then(function (pages) {
          return genUnitExams(c.title, {
            count: S.unitExamCount || 2, questions: S.unitExamQ, essay: S.unitEssay,
            diagram: S.unitDiagram, lessons: lessons, pages: pages,
            onProgress: function (h) { setMsg(h); paintUnitProg(h); }
          });
        }).then(function (res) {
          if (!res || !res.exams.length) {
            if (res && res.stopped) stopped = true;
            return null;
          }
          return API.bookSaveUnitExams(c.title, res.exams, S.gradeId).then(function (saved) {
            S.unitDone[c.title] = (S.unitDone[c.title] || 0) + (saved || []).length;
            doneUnits++;
            doneExams += (saved || []).length;
            return null;
          });
        });
      });
    });
    return chain.then(function () {
      S.unitBusy = false;
      setMsg("");
      paintUnitProg("");
      var left = unitCandidates().length;
      var msg = "خلص: " + doneExams + " امتحان وحدة على " + doneUnits + (doneUnits === 1 ? " وحدة" : " وحدات") +
        (left ? " · فاضل " + left + " — دوس الزرار تاني وهو بيكمّل" : "");
      drawResult(document.getElementById("bkBody"));
      setMsg(msg, stopped);
      toast(msg);
    });
  }

  /* امتحانات لكل الدروس اللي ليها نص — بنفس تنظيم المذكرات: وقفة عند الحد،
     وإعادة الزرار بتكمّل من اللي فاضل. */
  function examAll() {
    if (S.examBusy) return;
    collectTree();
    var todo = lessonsWithText().filter(function (x) { return !S.examDone[x.l.title]; });
    if (!todo.length) { toast("كل الدروس اللي ليها نص ليها امتحانات"); return; }
    var btn = document.getElementById("bkExamAll");
    if (btn) btn.disabled = true;
    var doneLessons = 0, doneExams = 0, stopped = false;
    var chain = Promise.resolve();
    todo.forEach(function (x, i) {
      chain = chain.then(function () {
        if (stopped) return null;
        var head = "امتحانات " + (i + 1) + " من " + todo.length + " · " + (x.l.title || "");
        setMsg(head);
        paintExamProg(head);
        return genExams(x.l, true).then(function (n) {
          if (n) { doneLessons++; doneExams += n; }
          else if (S.examStopped) stopped = true;
          return null;
        });
      });
    });
    return chain.then(function () {
      var left = lessonsWithText().filter(function (x) { return !S.examDone[x.l.title]; }).length;
      var msg = "خلص: " + doneExams + " امتحان على " + doneLessons + (doneLessons === 1 ? " درس" : " دروس") +
        (left ? " · فاضل " + left + (left === 1 ? " درس" : " دروس") + " — دوس الزرار تاني وهو بيكمّل" : "");
      drawResult(document.getElementById("bkBody"));
      setMsg(msg);
      toast(msg);
    });
  }

  /* ---------------- مذكرة PDF كمصدر ----------------
     قراءة نص المذكرة في المتصفح (نفس pdf.js بتاع الاستيراد)، ووسمها،
     وتوليد امتحان من نصها. مفيش مفتاح هنا: النداءات بتروح لدالة الحافة. */

  /* بيرجّع { text, pages, pageCount, pdf } — الـpdf بيفضل محمّل عشان
     لو احتجنا نرسم منه صور. */
  function readPdf(file) {
    return loadPdfJs().then(function (lib) {
      return file.arrayBuffer().then(function (buf) {
        return lib.getDocument({ data: buf }).promise;
      });
    }).then(function (pdf) {
      var pages = [];
      var chain = Promise.resolve();
      for (var i = 1; i <= pdf.numPages; i++) {
        (function (n) {
          chain = chain.then(function () {
            return pdf.getPage(n).then(function (page) {
              return page.getTextContent().then(function (tc) {
                var t = (tc.items || []).map(function (it) { return it.str || ""; }).join(" ");
                pages.push({ n: n, text: t.replace(/\s+/g, " ").trim() });
              });
            }).catch(function () { pages.push({ n: n, text: "" }); });
          });
        })(i);
      }
      return chain.then(function () {
        pages.sort(function (a, b) { return a.n - b.n; });
        var text = pages.filter(function (p) { return p.text; })
          .map(function (p) { return p.text; }).join("\n");
        return { text: text, pages: pages, pageCount: pdf.numPages, pdf: pdf };
      });
    });
  }

  /* صور العلامة المائية: المتصفح بيرسم الاسم بخط عربي سليم (canvas)،
     والدالة بتحطّ الصور على صفحات الـPDF — pdf-lib لوحده بيكتب العربي
     حروف مقطّعة، فالصور أضمن. */
  function stampImages(name, sub) {
    function draw(main, second, w, h, size) {
      var c = document.createElement("canvas");
      c.width = w; c.height = h;
      var g = c.getContext("2d");
      g.clearRect(0, 0, w, h);
      g.fillStyle = "#0f766e";
      g.textAlign = "center";
      g.textBaseline = "middle";
      try { g.direction = "rtl"; } catch (e) {}
      g.font = "700 " + size + "px Cairo, 'Segoe UI', Tahoma, Arial, sans-serif";
      g.fillText(main, w / 2, second ? h * 0.36 : h / 2);
      if (second) {
        g.font = "500 " + Math.round(size * 0.5) + "px Cairo, Tahoma, Arial, sans-serif";
        g.fillText(second, w / 2, h * 0.74);
      }
      return c.toDataURL("image/png").split(",")[1];
    }
    return {
      mark: draw(String(name || ""), String(sub || ""), 1400, 320, 92),
      footer: draw(String(name || ""), "", 1000, 90, 42)
    };
  }

  /* ---------------- صور صفحات المذكرة: أسئلة الرسم من مذكرة المدرس ----------------
     قبل كده أسئلة الرسم كانت بتتولد من شاشة الاستيراد بس، لأنها محتاجة صور
     صفحات. دلوقتي بنقرا مذكرة الـPDF اللي المدرس رفعها (من التخزين) ونختار
     الصفحات اللي فيها شكل/رسم، فالتوليد من المذكرة ومن الوحدة بقى فيه رسم. */
  function memoPdfDoc(path) {
    if (!path) return Promise.reject(new Error("مفيش ملف مذكرة"));
    return API.fileUrl(path).then(function (url) {
      if (!url) throw new Error("ملف المذكرة مش متاح");
      return fetch(url, { cache: "force-cache" }).then(function (r) {
        if (!r.ok) throw new Error("تعذّر تحميل المذكرة (" + r.status + ")");
        return r.blob();
      });
    }).then(function (blob) {
      return readPdf(new File([blob], "memo.pdf", { type: "application/pdf" }));
    });
  }

  var FIG_WORDS = /(شكل|رسم|يوضح|الشكل البياني|مقارنه|مقارنة)/;

  /* الصفحات اللي فيها شكل. لو مفيش، أول صفحة وصفحة من النص */
  function figurePagesOfDoc(doc, max) {
    var cap = max || 3;
    var picks = [];
    (doc.pages || []).forEach(function (p) {
      if (picks.length >= cap) return;
      if (FIG_WORDS.test(normBody(p.text || "")) && picks.indexOf(p.n) < 0) picks.push(p.n);
    });
    if (!picks.length) {
      picks.push(1);
      if (doc.pageCount > 2) picks.push(Math.max(2, Math.floor(doc.pageCount / 2)));
    }
    return picks.slice(0, cap);
  }

  /* صفحات صور جاهزة للنداء + مقبض الملف (بيرجع فاضي بهدوء لو الملف مش PDF) */
  function memoFigurePages(path, max) {
    if (!path) return Promise.resolve({ pages: [], doc: null });
    return memoPdfDoc(path).then(function (read) {
      /* readPdf بترجّع {text, pages, pageCount, pdf} — الرسم بيحتاج pdf نفسه */
      var handle = read.pdf || read;
      var nums = figurePagesOfDoc(read, max);
      return renderPageImages(nums, handle).then(function (pages) {
        return { pages: pages, doc: handle };
      });
    }).catch(function () { return { pages: [], doc: null }; });
  }

  /* سطر يوضّح للمدرس إيه اللي حصل مع النص الطويل — مش قص في السكوت */
  function longNote(st) {
    if (!st) return "";
    if (st.truncated_chars > 0) {
      return "النص أطول من الحد الأقصى — اتولّد من " + Math.round((st.used_chars || 0) / 1000) +
        " ألف حرف من " + Math.round((st.chars || 0) / 1000) + " ألف";
    }
    if (st.parts > 1) return "نص طويل (" + Math.round((st.chars || 0) / 1000) + " ألف حرف) — اتقسم على " + st.parts + " دفعات واتغطى كله";
    return "";
  }

  /* توليد امتحانات من نص مذكرة مرفوعة. نفس التنظيم ونفس المعاينة قبل الحفظ.
     الصف والمرحلة بيتاخدوا من اللي بينده (شاشة الوحدة/الدرس في اللوحة)
     مش من حالة شاشة الاستيراد — قبل كده كان بيتبعت صف فاضي فالموديل يكتب
     «المرحلة الابتدائية» على أي امتحان من اللوحة. */
  function examsFromSource(owner, source, opts) {
    var o = opts || {};
    var text = String(source && source.text || "");
    if (text.replace(/\s+/g, " ").trim().length < 200) {
      return Promise.reject(new Error("نص المذكرة قصير أوي — لو الملف صور من غير نص، محتاج نسخة نصية"));
    }
    var count = o.count || 2;
    var want = o.questions || 20;
    var essay = o.essay != null ? o.essay : 4;
    var diagram = Math.max(0, Math.min(4, o.diagram != null ? o.diagram : 0));
    var gradeId = o.gradeId || S.gradeId || null;
    var gradeName = o.gradeName || S.gradeLabel || "";
    var exams = [], avoid = [], stopped = false, note = "";
    var chain = Promise.resolve();

    var prep = (diagram && source && source.storage_path)
      ? memoFigurePages(source.storage_path, 3)
      : Promise.resolve({ pages: [], doc: null });

    return prep.then(function (pr) {
      var pages = pr.pages || [];
      var dg = pages.length ? diagram : 0;
      for (var i = 1; i <= count; i++) {
        (function (n) {
          chain = chain.then(function () {
            if (stopped) return null;
            var head = "امتحانات " + (source.title || "المذكرة") + " · بنكتب امتحان " + n + " من " + count;
            if (o.onProgress) o.onProgress(head);
            return aiCall("exam", {
              title: source.title || "مذكرة",
              body: text,
              source: true,
              grade: gradeId, grade_name: gradeName, term: o.term || S.term,
              index: n, count: count, questions: want,
              essay: essay, diagram: dg, pages: pages, avoid: avoid
            }, head).then(function (r) {
              if (r && r.ok === false) throw new Error(r.error || "التوليد وقف");
              var ex = (r && r.exam) || { title: r && r.title, questions: (r && r.questions) || [] };
              var qs = (ex.questions || []).filter(function (q) { return q && q.text; });
              if (!qs.length) throw new Error("الامتحان رجع فاضي");
              var n2 = longNote(r && r.stats);
              if (n2 && !note) note = n2;
              return attachDiagramFigures(qs, pr.doc).then(function (qs2) {
                if (!qs2.length) throw new Error("الامتحان رجع فاضي");
                exams.push({ title: ex.title || ("امتحان " + n + " — " + (source.title || "")), questions: qs2 });
                qs2.forEach(function (q) { avoid.push(q.text); });
                return null;
              });
            }).catch(function (e) {
              if (e && e.rate) { stopped = true; return null; }
              throw e;
            });
          });
        })(i);
      }
      return chain.then(function () {
        if (!exams.length) {
          throw new Error(stopped ? "حد استخدام Gemini قفل — استنى شوية وجرّب تاني" : "مفيش امتحان اتكتب — جرّب تاني");
        }
        showExamSet({ kind: owner.kind, id: owner.id || null, title: owner.title, note: note, after: o.after }, exams, stopped, count);
        return exams.length;
      });
    });
  }

  /* فصل الأسئلة عن الإجابات في مذكرة (نداء واحد) */
  function memoQuestions(title, text) {
    return aiCall("memo_questions", { title: title, text: text }, "بنفصل الأسئلة عن الإجابات…")
      .then(function (r) {
        if (r && r.ok === false) throw new Error(r.error || "الفصل وقف");
        return r;
      });
  }

  /* للمدرس من شاشة الوحدة في لوحة التحكم: نفس التوليد ونفس الحفظ، بس من
     غير شاشة الاستيراد. أسئلة الرسم بتتاخد من مذكرة PDF مرفوعة على الوحدة
     (sourcePath) لو المدرس طلب رسم ومعاه مذكرة. */
  function unitExamsFor(unitTitle, lessons, opts) {
    var o = opts || {};
    var list = (lessons || []).map(function (l) {
      return { title: String((l && l.title) || ""), body: String((l && l.body) || "") };
    }).filter(function (l) { return l.title && !bodyIssue(l); });
    if (!list.length) return Promise.reject(new Error("مفيش دروس ليها نص في الوحدة دي"));
    var diagram = Math.max(0, Math.min(4, o.diagram != null ? o.diagram : 0));
    var prep = (diagram && o.sourcePath)
      ? memoFigurePages(o.sourcePath, 3)
      : Promise.resolve({ pages: [], doc: null });
    return prep.then(function (pr) {
      var pages = pr.pages || [];
      return genUnitExams(unitTitle, {
        count: o.count || 2, questions: o.questions || 20,
        essay: o.essay != null ? o.essay : 4,
        diagram: pages.length ? diagram : 0,
        pages: pages, doc: pr.doc,
        gradeId: o.gradeId || null, gradeName: o.gradeName || "",
        lessons: list,
        onProgress: o.onProgress || function () {}
      });
    }).then(function (res) {
      if (!res || !res.exams.length) {
        throw new Error(res && res.stopped ? "حد استخدام Gemini قفل — استنى شوية وجرّب تاني" : "مفيش امتحان اتكتب — جرّب تاني");
      }
      showExamSet({ kind: "unit", id: o.unitId || null, title: unitTitle, note: res.note || "", after: o.after }, res.exams, res.stopped, o.count || 2);
      return res.exams.length;
    });
  }

  /* مذكرة شرح من نص درس موجود في المنصة — من غير ما المدرس يرفع الكتاب تاني.
     نفس نداء المذكرة اللي في شاشة الاستيراد، بس النص من الدرس نفسه. */
  function memoForLesson(opts) {
    var o = opts || {};
    var body = String(o.body || "").replace(/[ \t]+/g, " ").trim();
    if (body.length < 200) {
      return Promise.reject(new Error("الدرس ده مالوش نص في المنصة لسه — استورد الكتاب الأول أو اكتب نص الدرس"));
    }
    return aiCall("memo", {
      title: String(o.title || ""), body: body, grade_name: String(o.gradeName || "")
    }, "بنكتب مذكرة الشرح…").then(function (r) {
      if (r && r.ok === false) throw new Error(r.error || "التوليد وقف");
      var text = String((r && r.memo) || "").trim();
      if (text.length < 120) throw new Error("المذكرة رجعت فاضية — جرّب تاني");
      return { memo: text, cut_chars: (r && r.cut_chars) || 0, text_chars: (r && r.text_chars) || body.length };
    });
  }

  /* للاختبار المحلي بس: نفس الدوال النقية اللي بتشتغل في الشاشة */
  window.EDU_BOOK = {
    mount: mount, sampleTree: sampleTree,
    unitExamsFor: unitExamsFor,
    readPdf: readPdf,
    pageImages: renderPageImages,
    stampImages: stampImages,
    examsFromSource: examsFromSource,
    memoQuestions: memoQuestions,
    memoForLesson: memoForLesson,
    figurePagesFrom: memoFigurePages,
    _test: {
      normTitle: normTitle, mergeChapter: mergeChapter, mergeOrphans: mergeOrphans,
      addLessons: addLessons, attachBodies: attachBodies, buildChunks: buildChunks,
      pageSpan: pageSpan, aiStructure: aiStructure,
      paceWaitMs: paceWaitMs, aiCall: aiCall,
      callStarts: function () { return callStarts; },
      pace: { gap: PACE_GAP_MS, max: PACE_MAX_IN_WINDOW, window: PACE_WINDOW_MS },
      rangeOf: rangeOf, imagePagesIn: imagePagesIn, needsText: needsText,
      bodyIssue: bodyIssue, normBody: normBody, titleWords: titleWords, num: num,
      structure: structure, findLesson: findLesson, clearWrongBodies: clearWrongBodies,
      titleScore: titleScore, findTitlePage: findTitlePage, pageText: pageText, modeDelta: modeDelta,
      attachFigures: attachFigures, figMark: figMark, figurePages: figurePages,
      genExams: genExams, examAll: examAll, isTFQ: isTFQ, tfAnswer: tfAnswer,
      genUnitExams: genUnitExams, unitLessonsOf: unitLessonsOf, unitRowHtml: unitRowHtml,
      attachDiagramFigures: attachDiagramFigures, diagramPages: diagramPages,
      examPanelHtml: examPanelHtml, examPreviewHtml: examPreviewHtml, showExamSet: showExamSet,
      memoCandidates: memoCandidates, lessonsWithText: lessonsWithText, memoMeta: memoMeta,
      drawStep: drawStep, drawReview: drawReview, drawResult: drawResult, showBody: showBody,
      chunkImages: chunkImages, ocrLesson: ocrLesson, ocrAll: ocrAll,
      lessonsWithImages: lessonsWithImages, noBodyCount: noBodyCount, S: S
    }
  };
})();

