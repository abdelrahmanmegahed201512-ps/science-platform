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
    ocrBusy: false,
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
  function num(v) { var n = parseInt(v, 10); return isFinite(n) ? n : null; }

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
  function mount(view) {
    S.step = 1; S.chapters = []; S.result = null; S.msg = ""; S.err = ""; S.pages = [];
    S.chunkStats = []; S.chunksTotal = 0; S.pagesRead = 0; S.pageCount = 0; S.ocrBusy = false;
    S.stop = null; S.orphans = []; callStarts = [];
    view.innerHTML = '<div class="bk-wrap"><div class="bk-head">' +
      '<div><b>استيراد كتاب الوزارة</b><span>ارفع الكتاب ← نقرا الفصول والدروس ← تراجعها ← تدخلها المنصة</span></div>' +
      '<span class="bk-pill">للمدرس فقط</span></div>' +
      '<div id="bkBody"></div><div id="bkMsg"></div></div>';
    drawStep();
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
      S.gradeId = document.getElementById("bkGrade").value;
      S.term = document.getElementById("bkTerm").value;
      if (!S.gradeId) { toast("اختار الصف الأول"); return; }
      if (!S.file) { toast("اختار ملف الكتاب"); return; }
      S.title = S.file.name.replace(/\.pdf$/i, "");
      analyse();
    };
    var dm = document.getElementById("bkDemo");
    if (dm) dm.onclick = function () {
      S.gradeId = document.getElementById("bkGrade").value;
      S.term = document.getElementById("bkTerm").value;
      if (!S.gradeId) { toast("اختار الصف الأول"); return; }
      S.title = "العلوم — ابتدائي ٣";
      S.chapters = sampleTree();
      S.step = 3;
      drawStep();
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
  var AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
  var FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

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

  /* نص كل درس: من صفحة الدرس لحد صفحة الدرس اللي بعده (بالترتيب) */
  function attachBodies(chapters) {
    function textBetween(from, to) {
      return S.pages.filter(function (p) { return p.n >= from && p.n < to && p.text; })
        .map(function (p) { return p.text; }).join("\n").slice(0, 12000);
    }
    var flat = [], seq = 0;
    chapters.forEach(function (c) {
      (c.lessons || []).forEach(function (l) { flat.push({ l: l, ch: c, p: num(l.page), seq: seq++ }); });
    });
    /* الدرس اللي من غير صفحة بياخد صفحة اللي قبله بدل ما يتزقّ في الأول */
    flat.forEach(function (it) { if (it.p == null) it.p = num(it.ch.page); });
    var lastP = null;
    flat.forEach(function (it) {
      if (it.p == null) it.p = lastP == null ? 1 : lastP;
      lastP = it.p;
    });
    flat.sort(function (a, b) { return a.p - b.p || a.seq - b.seq; });
    flat.forEach(function (it, i) {
      var from = it.p || 1;
      var to = i + 1 < flat.length ? flat[i + 1].p : null;
      if (to != null && to <= from) to = from + 1;
      if (!it.l.body) it.l.body = textBetween(from, to == null ? 100000 : to);
      it.l.pages = from + (to == null ? "+" : "–" + (to - 1));
      /* مدى الدرس بالأرقام — استخراج النص بيقرا منه صور صفحات الدرس */
      it.l.page_from = from;
      it.l.page_to = to == null ? null : to - 1;
    });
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

  /* الدرس محتاج نص؟ نفس الحد اللي بيقوله زر المذكرة (٨٠ حرف)،
     والدرس اللي اتستخرج نصه خلاص مش بيتبعت تاني */
  function needsText(l) {
    if (!l) return true;
    if (l.ocr) return false;
    return String(l.body || "").replace(/\s+/g, " ").trim().length < 80;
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

  function noBodyCount() {
    var n = 0;
    S.chapters.forEach(function (c) {
      (c.lessons || []).forEach(function (l) { if (l && l.title && needsText(l)) n++; });
    });
    return n;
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
      var old = String(l.body || "").trim();
      /* لو فيه نص قديم (صفحات نص في نفس الدرس) بنضيف عليه بدل ما نمسحه */
      l.body = (old ? old + "\n" + fresh : fresh).slice(0, 12000);
      l.ocr = true;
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
      coverageHtml() +
      stopHtml() +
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
    if (!stats.length) return "";
    var lessons = stats.reduce(function (a, s) { return a + s.lessons; }, 0);
    var pages = stats.reduce(function (a, s) { return a + s.pages; }, 0);
    var line = '<div class="small" style="background:var(--card-2);border:1px solid var(--line);border-radius:12px;padding:8px 10px;margin-bottom:8px;line-height:1.9">' +
      'التحليل قرا <b>' + pages + '</b> صفحة من ' + (S.pageCount || pages) +
      ' · <b>' + stats.length + '</b> نداء · رجّع <b>' + lessons + '</b> درس' +
      (S.stop ? ' · <b style="color:#c0392b">وقف عند الدفعة ' + (S.stop.idx + 1) + '</b>' : "") +
      '</div>';
    if (stats.length > 1) {
      line += '<details class="small muted" style="margin-bottom:10px"><summary>تفاصيل النداءات</summary>' +
        stats.map(function (s) {
          return '<div>صفحات ' + s.from + '–' + s.to + ': ' + s.chapters + ' فصل · ' + s.lessons + ' درس</div>';
        }).join("") + "</details>";
    }
    return line;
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
              body: l.body || "", pages: l.pages || ""
            };
          }).filter(function (l) { return l.title; })
        };
      })
    };
  }

  /* ---------------- ٤) الإدخال ---------------- */
  function apply() {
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
      S.step = 4;
      drawStep();
      toast("تم الإدخال");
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
      '<div class="bk-lesson-list">';
    S.chapters.forEach(function (c) {
      (c.lessons || []).forEach(function (l) {
        if (!l.title) return;
        html += '<div class="bk-gen" data-lesson="' + esc(l.title) + '">' +
          '<div class="bk-gen-t"><b>' + esc(l.title) + "</b><span>" + esc(c.title || "") +
            (l.body ? " · " + l.body.length + " حرف" : " · مفيش نص") + "</span></div>" +
          '<button class="mini-btn" data-memo="' + esc(l.title) + '">' + icon("pen", 14) + " مذكرة</button>" +
          '<button class="mini-btn" data-exam="' + esc(l.title) + '">' + icon("quiz", 14) + " امتحان</button>" +
          "</div>";
      });
    });
    html += "</div>" +
      '<button class="btn btn-ghost btn-block" id="bkAgain" style="margin-top:10px">استيراد كتاب تاني</button>' +
      "</div>";
    body.innerHTML = html;

    document.getElementById("bkAgain").onclick = function () { mount(document.getElementById("view")); };
    body.querySelectorAll("[data-memo]").forEach(function (b) {
      b.onclick = function () { gen("memo", b.getAttribute("data-memo")); };
    });
    body.querySelectorAll("[data-exam]").forEach(function (b) {
      b.onclick = function () { gen("exam", b.getAttribute("data-exam")); };
    });
  }

  function findLesson(title) {
    var out = null;
    S.chapters.forEach(function (c) {
      (c.lessons || []).forEach(function (l) { if (l.title === title) out = l; });
    });
    return out;
  }

  function gen(kind, title) {
    var l = findLesson(title);
    if (!l) return;
    if (!l.body || l.body.length < 80) { toast("الدرس مالوش نص مستورد — مش هينفع نولّد منه"); return; }
    toast(kind === "memo" ? "بنكتب المذكرة…" : "بنكتب الامتحان…");
    API.bookAI(kind, { title: l.title, body: l.body, grade: S.gradeId, term: S.term })
      .then(function (r) {
        if (r && r.ok === false) throw new Error(r.error || "التوليد وقف");
        showResult(kind, l, r || {});
      })
      .catch(function (e) { toast("مشكلة: " + ((e && e.message) || "جرّب تاني")); });
  }

  function showResult(kind, lesson, r) {
    var back = document.createElement("div");
    back.className = "modal-backdrop";
    var inner = kind === "memo"
      ? '<h3>مذكرة: ' + esc(lesson.title) + "</h3><div class=\"bk-memo\">" + esc(r.memo || "").replace(/\n/g, "<br>") + "</div>"
      : '<h3>امتحان: ' + esc(lesson.title) + "</h3>" + (r.questions || []).map(function (q, i) {
          return '<div class="bk-q"><b>' + (i + 1) + ". " + esc(q.text || "") + "</b><ol>" +
            (q.options || []).map(function (o) { return "<li>" + esc(o) + "</li>"; }).join("") +
            "</ol></div>";
        }).join("");
    back.innerHTML = '<div class="modal">' + inner +
      '<div class="form-actions"><button class="btn btn-ghost" id="bkCancel">إلغاء</button>' +
      '<button class="btn btn-primary" id="bkSave">حفظ في الدرس</button></div></div>';
    document.body.appendChild(back);
    back.querySelector("#bkCancel").onclick = function () { back.remove(); };
    back.querySelector("#bkSave").onclick = function () {
      var btn = back.querySelector("#bkSave");
      btn.disabled = true;
      API.bookSaveGenerated(kind, lesson.title, r, S.gradeId).then(function () {
        back.remove();
        toast("اتحفظ في الدرس");
      }).catch(function (e) {
        btn.disabled = false;
        toast("مشكلة: " + ((e && e.message) || "جرّب تاني"));
      });
    };
  }

  /* للاختبار المحلي بس: نفس الدوال النقية اللي بتشتغل في الشاشة */
  window.EDU_BOOK = {
    mount: mount, sampleTree: sampleTree,
    _test: {
      normTitle: normTitle, mergeChapter: mergeChapter, mergeOrphans: mergeOrphans,
      addLessons: addLessons, attachBodies: attachBodies, buildChunks: buildChunks,
      pageSpan: pageSpan, aiStructure: aiStructure,
      paceWaitMs: paceWaitMs, aiCall: aiCall,
      callStarts: function () { return callStarts; },
      pace: { gap: PACE_GAP_MS, max: PACE_MAX_IN_WINDOW, window: PACE_WINDOW_MS },
      rangeOf: rangeOf, imagePagesIn: imagePagesIn, needsText: needsText,
      chunkImages: chunkImages, ocrLesson: ocrLesson, ocrAll: ocrAll,
      lessonsWithImages: lessonsWithImages, noBodyCount: noBodyCount, S: S
    }
  };
})();

