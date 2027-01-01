/* =========================================================
   المنصة التعليمية — واجهة الطالب / الزائر
   ========================================================= */
(function () {
  "use strict";
  var E = window.EDU;
  var esc = E.esc, API = E.API, ytId = E.ytId, fmtSize = E.fmtSize, publicUrl = E.publicUrl, toast = E.toast, icon = E.icon;
  var view = document.getElementById("view");
  var topbar = document.getElementById("topbar");
  var settings = null;
  var ME = { kind: "anon" };
  var loginTab = "student";
  var ICON_BACK = E.icon("back", 19);
  var ICON_NEXT = E.icon("next", 18);

  function setTopbar(title, sub, backHash, right) {
    var html = "";
    if (backHash) {
      html += '<button class="icon-btn plain" id="tbBack" aria-label="رجوع">' + ICON_BACK + "</button>" +
        '<div class="titles"><div class="t1">' + esc(title || "") + "</div>" +
        (sub ? '<div class="t2">' + esc(sub) + "</div>" : "") + "</div>";
    } else {
      html += '<div class="brand"><div class="logo">' + icon("flask", 19) + '</div><div class="titles">' +
        '<div class="t1">' + esc((settings && settings.site_title) || "منصة التميز في العلوم") + '</div>' +
        '<div class="t2">' + esc(settings ? settings.headline : "") + "</div></div></div>";
    }
    html += '<div class="spacer"></div>';
    html += (window.EDU_NOTIFY ? window.EDU_NOTIFY.bellHtml() : "");
    html += right || "";
    topbar.innerHTML = html;
    var b = document.getElementById("tbBack");
    if (b) b.onclick = function () { location.hash = backHash; };
    var lo = document.getElementById("tbLogout");
    if (lo) lo.onclick = doLogout;
    if (window.EDU_NOTIFY) window.EDU_NOTIFY.bind({ teacher: ME.kind === "teacher", me: ME.kind + ":" + (ME.student_id || "") });
  }

  function doLogout() {
    if (!confirm("تسجيل الخروج؟")) return;
    API.logout().then(function () {
      ME = { kind: "anon" };
      location.hash = "#/";
      renderHome();
    });
  }

  var LOGOUT_BTN = '<button class="icon-btn" id="tbLogout" aria-label="خروج">' + E.icon("logout", 18) + "</button>";

  function fmtDate(iso) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" });
    } catch (e) { return String(iso).slice(0, 10); }
  }
  function daysLeft(iso) {
    if (!iso) return null;
    return Math.ceil((new Date(iso).getTime() - Date.now()) / 864e5);
  }
  function timeAgo(iso) {
    var d = (Date.now() - new Date(iso).getTime()) / 1000;
    if (!isFinite(d) || d < 0) d = 0;
    if (d < 90) return "الآن";
    if (d < 3600) return "من " + Math.round(d / 60) + " دقيقة";
    if (d < 86400) return "من " + Math.round(d / 3600) + " ساعة";
    if (d < 172800) return "امبارح";
    if (d < 604800) return "من " + Math.round(d / 86400) + " يوم";
    return fmtDate(iso);
  }
  function guardContent() {
    if (ME.kind === "teacher") return true;
    if ((ME.kind === "student" || ME.kind === "parent") && ME.status === "active") return true;
    if (ME.kind === "student" || ME.kind === "parent") { renderLocked(); return false; }
    location.hash = "#/login";
    return false;
  }
  function activeNow() { return ME.kind === "teacher" || ((ME.kind === "student" || ME.kind === "parent") && ME.status === "active"); }

  function loading() {
    view.innerHTML = '<div class="loading"><div class="spinner"></div>جاري التحميل…</div>';
  }
  function humanError(e) {
    var m = String((e && e.message) || e || "");
    if (location.protocol === "file:" && /fetch|network|cors|worker|blob|import/i.test(m)) {
      return "المتصفح بيمنع قراءة الملفات وانت فاتح الصفحة بالدبل كليك. المعاينة الكاملة للملفات بتبقى بعد رفع الموقع (أو من سيرفر محلي).";
    }
    if ((e && e.offline) || /failed to fetch|networkerror|load failed|network request failed|fetch/i.test(m)) {
      return "مفيش اتصال بالسيرفر. اتأكد من الإنترنت، أو من إعدادات Supabase في assets/config.js.";
    }
    if (/worker|importing a module|dynamic import|blob/i.test(m)) {
      return "معاينة الملفات محتاجة الموقع يكون مرفوع على الإنترنت (أو تشغّله من سيرفر محلي). في وضع المعاينة السريع بالدبل كليك، المتصفح بيمنع قراءة الملفات.";
    }
    return m;
  }
  function fail(e) {
    view.innerHTML = '<div class="error-box">حصلت مشكلة في تحميل البيانات.<br><span class="small">' +
      esc(humanError(e)) + "</span></div>";
  }
  function emptyBox(ic, text) {
    return '<div class="empty"><span class="e-ico">' + icon(ic, 30) + "</span>" + esc(text) + "</div>";
  }
  function initials(name) {
    var p = String(name || "").replace(/^[\u0600-\u06FF]{1,3}\.\s*/, "").trim();
    return p.charAt(0) || "ع";
  }
  function num(n) { return String(n); }

  /* ---------------- الفصل الدراسي داخل الصف ----------------
     الفصل اللي الطالب اختاره بيتفتكر لكل صف على جهازه، والوحدات
     بتتعرض لفصل واحد بس. لو الصف فيه وحدات في فصل واحد (أو لسه
     من غير وحدات) مفيش مفتاح أصلًا — بنعرض اللي موجود على طول. */
  function termMem(gradeId) {
    try { return localStorage.getItem("edu_term_" + gradeId) || ""; } catch (e) { return ""; }
  }
  function termRemember(gradeId, key) {
    try { localStorage.setItem("edu_term_" + gradeId, key); } catch (e) {}
  }
  function termPick(gradeId, list) {
    var terms = E.termsIn(list);
    var active = terms.length > 1 ? (termMem(gradeId) || terms[0]) : (terms[0] || "term1");
    if (terms.length > 1 && terms.indexOf(active) < 0) active = terms[0];
    return { terms: terms, active: active };
  }
  function termSwitchHtml(gradeId, list, active) {
    var terms = E.termsIn(list);
    if (terms.length < 2) return "";
    return '<div class="seg" style="margin-bottom:12px">' + terms.map(function (k) {
      return '<button type="button" data-term="' + k + '"' + (k === active ? ' class="on"' : "") + ">" +
        esc(E.termShort(k)) + " (" + E.termCount(list, k) + ")</button>";
    }).join("") + "</div>";
  }
  function bindTerm(gradeId, rerender) {
    view.querySelectorAll("[data-term]").forEach(function (b) {
      b.onclick = function () {
        termRemember(gradeId, b.getAttribute("data-term"));
        rerender();
      };
    });
  }

  /* ---------------- الصفحة العامة ---------------- */
  function homePublic(isTeacher) {
    setTopbar(null, null, null, ME.kind !== "anon" ? LOGOUT_BTN : "");
    loading();
    Promise.all([API.listStages(), API.listGrades(), API.countLessons()]).then(function (res) {
      var stages = res[0], grades = res[1], lessonsCount = res[2];
      var byStage = {};
      grades.forEach(function (g) { byStage[g.stage_id] = (byStage[g.stage_id] || 0) + 1; });
      var photo = settings.photo_path ? publicUrl(settings.photo_path) : "";
      var html = '<div class="hero"><div class="hero-top">' +
        (photo
          ? '<img class="avatar" src="' + esc(photo) + '" alt="">'
          : '<div class="avatar">' + esc(initials(settings.teacher_name)) + "</div>") +
        "<div><div class=\"greet\">أهلاً بيك</div><h1>" + esc(settings.teacher_name) + "</h1>" +
        '<div class="role">' + esc(settings.headline || "") + "</div></div></div>" +
        (settings.bio ? '<p class="bio">' + esc(settings.bio) + "</p>" : "") +
        '<div class="stats">' +
        '<div class="stat"><b>' + num(stages.length) + "</b><span>مراحل</span></div>" +
        '<div class="stat"><b>' + num(grades.length) + "</b><span>صفوف</span></div>" +
        '<div class="stat"><b>' + num(lessonsCount) + "</b><span>درس</span></div>" +
        "</div></div>";

      html += '<div class="section"><div class="section-title"><span class="dot"></span>المراحل الدراسية' +
        '<span class="count">' + stages.length + "</span></div><div class=\"stack\">";
      if (!stages.length) {
        html += emptyBox("book", "لسه مفيش مراحل مضافة. هتظهر هنا أول ما المدرس يضيفها من لوحة التحكم.");
      }
      stages.forEach(function (s, i) {
        html += '<div class="stage-card g' + ((i % 4) + 1) + '" data-go="' + (isTeacher ? "#/stage/" + esc(s.id) : "#/login") + '">' +
          '<div class="ico">' + icon(["book", "flask", "cap", "book"][i % 4], 22) + "</div>" +
          '<div class="txt"><b>' + esc(s.name) + "</b><span>" +
          (s.description ? esc(s.description) : (byStage[s.id] || 0) + " صفوف") + "</span></div>" +
          '<div class="arrow">' + ICON_NEXT + "</div></div>";
      });
      html += "</div></div>";

      if (ME.kind === "anon") {
        html += '<div class="section" style="margin-top:16px"><a class="cta-card" href="#/login">' +
          '<div class="ico">' + icon("user", 22) + "</div>" +
          '<div class="txt"><b>دخول الطلاب وأولياء الأمور</b><span>بالكود اللي خده من المدرس</span></div>' +
          '<div class="arrow">' + ICON_NEXT + "</div></a>" +
          '<a class="cta-ghost" href="#/subscribe">طالب جديد؟ اشترك من هنا</a></div>';
      }
      if (ME.kind === "teacher") {
        html += '<div class="section" style="margin-top:16px"><a class="cta-card" href="admin.html">' +
          '<div class="ico">' + icon("gear", 22) + "</div>" +
          '<div class="txt"><b>لوحة التحكم</b><span>إدارة المحتوى والطلبة</span></div>' +
          '<div class="arrow">' + ICON_NEXT + "</div></a></div>";
      } else {
        html += '<div class="foot">لوحة تحكم المدرس: <a href="admin.html">ادخل من هنا</a></div>';
      }
      view.innerHTML = html;
      bindGo();
    }).catch(fail);
  }

  function bindGo() {
    view.querySelectorAll("[data-go]").forEach(function (el) {
      el.onclick = function () { location.hash = el.getAttribute("data-go"); };
    });
  }

  /* ---------------- المرحلة ← الصفوف ---------------- */
  function renderStage(stageId) {
    if (!guardContent()) return;
    loading();
    Promise.all([API.getStage(stageId), API.listGrades(stageId)]).then(function (res) {
      var stage = res[0], grades = res[1];
      if (!stage) { view.innerHTML = emptyBox("inbox", "المرحلة مش موجودة"); return; }
      setTopbar(stage.name, "اختار الصف", "#/");
      return API.listUnitsForGrades(grades.map(function (g) { return g.id; })).then(function (units) {
        var cnt = {};
        units.forEach(function (u) { cnt[u.grade_id] = (cnt[u.grade_id] || 0) + 1; });
        var html = '<div class="section" style="padding-top:18px"><div class="section-title"><span class="dot"></span>الصفوف' +
          '<span class="count">' + grades.length + "</span></div><div class=\"list\">";
        if (!grades.length) html += emptyBox("book", "لسه مفيش صفوف في المرحلة دي.");
        grades.forEach(function (g) {
          html += '<div class="row" data-go="#/grade/' + esc(g.id) + '">' +
            '<div class="ico">' + (cnt[g.id] || 0) + "</div>" +
            '<div class="body"><b>' + esc(g.name) + "</b><span>" +
            ((cnt[g.id] || 0) ? (cnt[g.id] + " وحدات") : "لسه مفيش وحدات") + "</span></div>" +
            '<div class="arrow">' + ICON_NEXT + "</div></div>";
        });
        html += "</div></div>";
        view.innerHTML = html;
        bindGo();
      });
    }).catch(fail);
  }

  /* ---------------- الصف ← الوحدات (فصل دراسي واحد في المرة) ---------------- */
  function renderGrade(gradeId) {
    if (!guardContent()) return;
    loading();
    Promise.all([API.getGrade(gradeId), API.listUnits(gradeId)]).then(function (res) {
      var grade = res[0], all = res[1] || [];
      if (!grade) { view.innerHTML = emptyBox("inbox", "الصف مش موجود"); return; }
      var stageId = grade.stage_id;
      var pick = termPick(gradeId, all);
      var units = pick.terms.length > 1
        ? all.filter(function (u) { return E.termOf(u) === pick.active; })
        : all;
      setTopbar(grade.name, pick.terms.length > 1 ? E.termShort(pick.active) + " · الوحدات" : "الوحدات", "#/stage/" + stageId);
      return API.listLessonsForUnits(units.map(function (u) { return u.id; })).then(function (lessons) {
        var cnt = {};
        (lessons || []).forEach(function (l) { cnt[l.unit_id] = (cnt[l.unit_id] || 0) + 1; });
        var html = '<div class="section" style="padding-top:18px">' +
          '<div class="list" style="margin-bottom:14px"><a class="row" href="#/materials" style="text-decoration:none;color:inherit">' +
          '<div class="ico">' + icon("upload", 17) + '</div>' +
          '<div class="body"><b>مذكرات وامتحانات الصف</b><span>شرح · مراجعة · أسئلة · امتحانات</span></div>' +
          '<div class="arrow">' + ICON_NEXT + '</div></a></div>' +
          termSwitchHtml(gradeId, all, pick.active) +
          '<div class="section-title"><span class="dot"></span>الوحدات' +
          '<span class="count">' + units.length + "</span></div><div class=\"list\">";
        if (!units.length) {
          html += emptyBox("inbox", all.length
            ? "مفيش وحدات في " + E.termShort(pick.active) + " لسه."
            : "لسه مفيش وحدات في الصف ده.");
        }
        units.forEach(function (u, ui) {
          var draft = u.is_published === false;
          html += '<div class="row" ' + (draft ? "" : 'data-go="#/unit/' + esc(u.id) + '"') +
            ' style="' + (draft ? "opacity:.6" : "") + '">' +
            '<div class="ico">' + (draft ? icon("inbox", 18) : (ui + 1)) + "</div>" +
            '<div class="body"><b>' + esc(u.title) + "</b><span>" +
            (draft ? "قريبًا" : ((cnt[u.id] || 0) + " دروس" + (u.description ? " · " + esc(u.description) : ""))) +
            "</span></div>" + (draft ? "" : '<div class="arrow">' + ICON_NEXT + "</div>") + "</div>";
        });
        html += "</div></div>";
        view.innerHTML = html;
        bindGo();
        bindTerm(gradeId, function () { renderGrade(gradeId); });
      });
    }).catch(fail);
  }

  /* ---------------- الوحدة ← الدروس ---------------- */
  function renderUnit(unitId) {
    if (!guardContent()) return;
    loading();
    Promise.all([API.getUnit(unitId)]).then(function (res) {
      var unit = res[0];
      if (!unit) { view.innerHTML = emptyBox("inbox", "الوحدة مش موجودة"); return; }
      setTopbar(unit.title, E.termShort(unit.term) + " · الدروس", "#/grade/" + unit.grade_id);
      return API.listLessons(unitId).then(function (lessons) {
        var html = '<div class="section" style="padding-top:18px"><div class="section-title"><span class="dot"></span>دروس الوحدة' +
          '<span class="count">' + lessons.length + "</span></div><div class=\"list\">";
        if (!lessons.length) html += emptyBox("video", "لسه مفيش دروس في الوحدة دي.");
        lessons.forEach(function (l, i) {
          var draft = l.is_published === false;
          html += '<div class="row" ' + (draft ? "" : 'data-go="#/lesson/' + esc(l.id) + '"') +
            ' style="' + (draft ? "opacity:.6" : "") + '">' +
            '<div class="ico">' + (draft ? icon("inbox", 18) : (i + 1)) + "</div>" +
            '<div class="body"><b>' + esc(l.title) + "</b><span>" +
            (draft ? "قريبًا" : (l.video_source === "youtube" && l.youtube_url ? "فيديو يوتيوب" : l.video_source === "upload" && l.video_path ? "فيديو مرفوع" : "درس")) +
            "</span></div>" + (draft ? "" : '<div class="arrow">' + ICON_NEXT + "</div>") + "</div>";
        });
        html += "</div></div>";
        view.innerHTML = html;
        bindGo();
      });
    }).catch(fail);
  }

  /* ---------------- مذكرات وامتحانات الصف ----------------
     الملفات دي مربوطة بالصف نفسه مش بدرس، فبتظهر لكل طلبة
     الصف في مكان واحد: شرح / مراجعة / أسئلة / امتحانات. */
  var MAT = { kind: "all", term: "all" };

  function matCounts(list) {
    var out = [];
    window.EDU.MATERIAL_KINDS.forEach(function (k) {
      var n = list.filter(function (m) { return m.kind === k.key; }).length;
      if (n) out.push(n + " " + k.label);
    });
    return out.join(" · ");
  }

  function downloadMaterial(m) {
    toast("جاري تحضير الملف…");
    API.fileUrl(m.storage_path).then(function (url) {
      if (!url) throw new Error("الملف مش متاح");
      return fetch(url, { cache: "force-cache" }).then(function (r) {
        if (!r.ok) throw new Error("تعذّر تحميل الملف (" + r.status + ")");
        return r.blob();
      });
    }).then(function (blob) {
      var a = document.createElement("a");
      var u = URL.createObjectURL(blob);
      a.href = u;
      a.download = (m.title || "ملف").replace(/[\\/:*?"<>|]/g, " ") + ".pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 5000);
    }).catch(function (e) { toast("مشكلة: " + humanError(e)); });
  }

  function renderMaterials() {
    if (!guardContent()) return;
    var gid = ME.grade_id;
    if (!gid) {
      setTopbar("مذكرات وامتحانات الصف", "", "#/");
      view.innerHTML = emptyBox("inbox", "الصفحة دي بتفتح من صفّك.");
      return;
    }
    loading();
    API.listMaterials(gid).then(function (rows) {
      var mats = (rows || []).filter(function (m) { return m.is_published !== false; });
      var kinds = window.EDU.MATERIAL_KINDS;
      setTopbar("مذكرات وامتحانات الصف", ME.grade_name || "", "#/grade/" + gid);

      /* فلتر الفصل الدراسي — بيظهر بس لو الصف فيه ملفات في الفصلين */
      var terms = E.termsIn(mats);
      if (terms.length < 2) MAT.term = "all";
      else if (MAT.term !== "all" && terms.indexOf(MAT.term) < 0) MAT.term = "all";
      var inTerm = MAT.term === "all" ? mats : mats.filter(function (m) { return E.termOf(m) === MAT.term; });

      var termChips = "";
      if (terms.length > 1) {
        termChips = '<div class="chips" style="flex-wrap:wrap;overflow:visible;padding-bottom:8px">' +
          '<button class="chip' + (MAT.term === "all" ? " on" : "") + '" data-mterm="all">كل الفصول (' + mats.length + ")</button>" +
          terms.map(function (k) {
            return '<button class="chip' + (MAT.term === k ? " on" : "") + '" data-mterm="' + k + '">' +
              esc(E.termShort(k)) + " (" + E.termCount(mats, k) + ")</button>";
          }).join("") + "</div>";
      }

      var chips = '<button class="chip' + (MAT.kind === "all" ? " on" : "") + '" data-kind="all">الكل (' + inTerm.length + ")</button>";
      kinds.forEach(function (k) {
        var n = inTerm.filter(function (m) { return m.kind === k.key; }).length;
        chips += '<button class="chip' + (MAT.kind === k.key ? " on" : "") + '" data-kind="' + k.key + '">' +
          esc(k.label) + (n ? " (" + n + ")" : "") + "</button>";
      });

      var shown = MAT.kind === "all" ? inTerm : inTerm.filter(function (m) { return m.kind === MAT.kind; });
      var html = '<div class="section" style="padding-top:12px">' + termChips +
        '<div class="chips" style="flex-wrap:wrap;overflow:visible">' + chips + "</div>";
      if (!mats.length) {
        html += emptyBox("inbox", "المدرس لسه ما رفعش مذكرات للصف ده.");
      } else if (!shown.length) {
        html += emptyBox("inbox", "مفيش ملفات من النوع ده لسه.");
      } else {
        html += '<div class="list">';
        shown.forEach(function (m, i) {
          var k = E.materialKind(m.kind);
          html += '<div class="file-row mat-row" data-mat="' + i + '" role="button" tabindex="0">' +
            '<div class="ico">PDF</div>' +
            '<div class="body"><b>' + esc(m.title) + "</b><span>" +
            '<i class="mk ' + k.cls + '">' + esc(k.label) + "</i>" +
            (terms.length > 1 ? " · " + esc(E.termShort(m.term)) : "") +
            (m.size_bytes ? " · " + fmtSize(m.size_bytes) : "") +
            (m.created_at ? " · " + esc(fmtDate(m.created_at)) : "") + "</span></div>" +
            '<button class="dl-btn" data-dl="' + i + '" type="button">تحميل</button>' +
            "</div>";
        });
        html += "</div>";
      }
      html += "</div>";
      html += '<div class="foot">الملف بيتفتح جوه المنصة، أو تنزّله على جهازك.</div>';
      view.innerHTML = html;

      view.querySelectorAll("[data-mterm]").forEach(function (b) {
        b.onclick = function () { MAT.term = b.getAttribute("data-mterm"); renderMaterials(); };
      });
      view.querySelectorAll("[data-kind]").forEach(function (b) {
        b.onclick = function () { MAT.kind = b.getAttribute("data-kind"); renderMaterials(); };
      });
      view.querySelectorAll("[data-mat]").forEach(function (el) {
        el.onclick = function () { openFile(shown[+el.getAttribute("data-mat")]); };
      });
      view.querySelectorAll("[data-dl]").forEach(function (el) {
        el.onclick = function (ev) {
          ev.stopPropagation();
          downloadMaterial(shown[+el.getAttribute("data-dl")]);
        };
      });
    }).catch(fail);
  }

  /* ---------------- صندوق «اسأل عن الدرس» ---------------- */
  var ASK = { history: [], busy: false, remaining: null, lessonId: null };

  function askCardHtml() {
    var left = ASK.remaining != null ? "متبقي " + ASK.remaining + " سؤال النهاردة" : "";
    return '<div class="ask-card">' +
      '<div class="ask-head"><span class="ask-ico">' + icon("pen", 17) + "</span><b>اسأل عن الدرس</b>" +
      '<span class="ask-left" id="askLeft">' + esc(left) + "</span></div>" +
      '<p class="small muted">اكتب سؤالك عن الدرس، والمساعد هيرد عليك بالعربي على قد صفك.</p>' +
      '<div class="ask-log" id="askLog"></div>' +
      '<div class="ask-form"><textarea id="askBox" rows="2" placeholder="مثال: إيه الفرق بين التنفس والتمثيل الضوئي؟"></textarea>' +
      '<button class="btn btn-primary" id="askSend">اسأل</button></div></div>';
  }

  function bindAsk(lessonId) {
    var box = document.getElementById("askBox");
    var btn = document.getElementById("askSend");
    var log = document.getElementById("askLog");
    if (!box || !btn || !log) return;
    if (ASK.lessonId !== lessonId) { ASK.history = []; ASK.lessonId = lessonId; }

    function push(cls, text) {
      var d = document.createElement("div");
      d.className = "ask-msg " + cls;
      d.textContent = text;
      log.appendChild(d);
      log.scrollTop = log.scrollHeight;
      return d;
    }

    function send() {
      var q = box.value.trim();
      if (!q || ASK.busy) return;
      ASK.busy = true;
      btn.disabled = true;
      box.value = "";
      push("me", q);
      var wait = push("ai waiting", "بيفكر…");
      API.askAI(lessonId, q, ASK.history).then(function (r) {
        if (wait.parentNode) wait.remove();
        push("ai", r.answer || "");
        ASK.history.push({ role: "user", text: q }, { role: "model", text: r.answer || "" });
        ASK.history = ASK.history.slice(-6);
        if (r.remaining != null) {
          ASK.remaining = r.remaining;
          var l = document.getElementById("askLeft");
          if (l) l.textContent = "متبقي " + r.remaining + " سؤال النهاردة";
        }
      }).catch(function (e) {
        if (wait.parentNode) wait.remove();
        push("ai err", (e && e.message) ? e.message : "حصلت مشكلة، جرّب تاني");
      }).then(function () {
        ASK.busy = false;
        btn.disabled = false;
      });
    }

    btn.onclick = send;
    box.onkeydown = function (e) {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
    };
  }

  /* ---------------- الدرس ---------------- */
  function videoBlock(lesson) {
    var id = ytId(lesson.youtube_url);
    if (lesson.video_source === "youtube" && id) {
      return '<iframe src="https://www.youtube-nocookie.com/embed/' + esc(id) +
        '?rel=0" title="' + esc(lesson.title) + '" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen loading="lazy"></iframe>';
    }
    if (lesson.video_source === "upload" && lesson.video_path) {
      return '<video controls playsinline preload="metadata" data-vpath="' + esc(lesson.video_path) + '"></video>';
    }
    return '<div class="video-ph"><div class="play">' + icon("play", 22) + '</div><p>فيديو الدرس هيتحط هنا</p></div>';
  }

  function renderLesson(lessonId) {
    if (!guardContent()) return;
    loading();
    API.getLessonFull(lessonId).then(function (ctx) {
      if (!ctx) { view.innerHTML = emptyBox("inbox", "الدرس مش موجود"); return; }
      var l = ctx.lesson, unit = ctx.unit, grade = ctx.grade, stage = ctx.stage;
      setTopbar(l.title, grade ? grade.name : "", unit ? "#/unit/" + unit.id : "#/");
      if (ME.kind === "student") API.logView(l.id);
      return Promise.all([API.listFiles(lessonId), API.getQuiz(lessonId)]).then(function (res) {
        var files = res[0], quiz = res[1];
        var crumbs = '<div class="crumbs">' +
          '<a href="#/">الرئيسية</a><span class="sep">/</span>' +
          (stage ? '<a href="#/stage/' + esc(stage.id) + '">' + esc(stage.name) + "</a><span class=\"sep\">/</span>" : "") +
          (grade ? '<a href="#/grade/' + esc(grade.id) + '">' + esc(grade.name) + "</a><span class=\"sep\">/</span>" : "") +
          (unit ? '<a href="#/unit/' + esc(unit.id) + '">' + esc(unit.title) + "</a>" : "") +
          "</div>";

        var html = crumbs +
          '<div class="lesson-head"><h2>' + esc(l.title) + "</h2>" +
          '<div class="meta">' + esc(unit ? unit.title : "") + (grade ? " · " + esc(grade.name) : "") + "</div></div>" +
          '<div class="video-wrap">' + videoBlock(l) + '<div class="wm-overlay" aria-hidden="true"></div></div>';

        if (l.description) html += '<div class="lesson-body">' + esc(l.description) + "</div>";
        if (l.memo) {
          html += '<div class="lesson-body lesson-memo"><div class="lm-h">' + icon("pen", 16) + " مذكرة الدرس</div>" +
            esc(l.memo).replace(/\n/g, "<br>") + "</div>";
        }

        if (files.length) {
          html += '<div class="section"><div class="section-title"><span class="dot"></span>ملفات الدرس' +
            '<span class="count">' + files.length + "</span></div><div class=\"list\">";
          files.forEach(function (f, fi) {
            html += '<div class="file-row file-open" data-file="' + fi + '" role="button" tabindex="0">' +
              '<div class="ico">PDF</div>' +
              '<div class="body"><b>' + esc(f.title) + "</b><span>" +
              (f.size_bytes ? fmtSize(f.size_bytes) + " · " : "") + "اضغط للعرض</span></div>" +
              '<div class="arrow">' + ICON_NEXT + "</div></div>";
          });
          html += "</div></div>";
        }

        if (quiz && quiz.is_published !== false) {
          html += '<div class="quiz-card"><h3>' + icon("quiz", 19) + " " + esc(quiz.title || "امتحان قصير") + "</h3>" +
            '<p>امتحان قصير على الدرس، بيتصحح فورًا وتشوف نتيجتك والإجابات الصح.</p>' +
            '<button class="btn btn-accent btn-block" data-go="#/lesson/' + esc(l.id) + '/quiz">ابدأ الامتحان</button></div>';
        }
        if (ME.kind === "student" && ME.status === "active") html += askCardHtml();
        html += '<div class="foot">بالتوفيق في المذاكرة</div>';
        view.innerHTML = html;
        bindGo();
        hydrateVideo();
        bindAsk(l.id);
        view.querySelectorAll("[data-file]").forEach(function (el) {
          el.onclick = function () { openFile(files[+el.getAttribute("data-file")]); };
        });
      });
    }).catch(fail);
  }

  /* الفيديو المرفوع بيتجاب برابط موقّع (bucket خاص) مش رابط عام */
  function hydrateVideo() {
    var v = view.querySelector("video[data-vpath]");
    if (!v) return;
    API.fileUrl(v.getAttribute("data-vpath")).then(function (u) {
      if (u) v.src = u;
    }).catch(function () {});
  }

  /* ---------------- الامتحان ---------------- */
  function renderQuiz(lessonId) {
    if (!guardContent()) return;
    loading();
    API.getLessonFull(lessonId).then(function (ctx) {
      if (!ctx) { view.innerHTML = emptyBox("inbox", "الدرس مش موجود"); return; }
      var l = ctx.lesson;
      setTopbar("امتحان: " + l.title, ctx.grade ? ctx.grade.name : "", "#/lesson/" + lessonId);
      return API.getQuiz(lessonId).then(function (quiz) {
        if (!quiz) { view.innerHTML = emptyBox("quiz", "مفيش امتحان على الدرس ده."); return; }
        return API.publicQuestions(quiz.id).then(function (questions) {
          drawQuiz(lessonId, quiz, questions || []);
        });
      });
    }).catch(fail);
  }

  function drawQuiz(lessonId, quiz, questions) {
    if (!questions.length) {
      view.innerHTML = emptyBox("quiz", "الامتحان لسه مفيش فيه أسئلة.");
      return;
    }
    var answers = {};
    var html = '<div class="section" style="padding-top:16px">' +
      '<div class="quiz-card" style="margin:0 0 14px"><h3>' + icon("quiz", 19) + " " + esc(quiz.title || "امتحان قصير") + "</h3>" +
      "<p>" + questions.length + " أسئلة اختيار من متعدد · التصحيح فوري</p></div>";

    questions.forEach(function (q, qi) {
      var opts = Array.isArray(q.options) ? q.options : [];
      html += '<div class="q" data-q="' + esc(q.id) + '">' +
        '<span class="q-num">سؤال ' + (qi + 1) + " من " + questions.length + "</span>" +
        '<p class="q-text">' + esc(q.question_text) + "</p><div class=\"opts\">";
      opts.forEach(function (o, oi) {
        html += '<button type="button" class="opt" data-qi="' + qi + '" data-oi="' + oi + '">' +
          '<span class="k">' + "أبجد"[oi] + "</span><span>" + esc(o) + "</span></button>";
      });
      html += "</div></div>";
    });
    html += '<button class="btn btn-primary btn-block" id="submitQuiz">تسليم الامتحان</button>' +
      '<div class="foot">هتشوف نتيجتك والإجابات الصح بعد التسليم.</div></div>';
    view.innerHTML = html;

    view.querySelectorAll(".opt").forEach(function (btn) {
      btn.onclick = function () {
        var qi = Number(btn.getAttribute("data-qi"));
        var oi = Number(btn.getAttribute("data-oi"));
        answers[questions[qi].id] = oi;
        btn.parentNode.querySelectorAll(".opt").forEach(function (x) { x.classList.remove("sel"); });
        btn.classList.add("sel");
      };
    });

    document.getElementById("submitQuiz").onclick = function () {
      var missing = questions.filter(function (q) { return answers[q.id] === undefined; }).length;
      if (missing && !confirm("فيه " + missing + " سؤال لسه مش مجاوب عليه. تحب تسلّم كده؟")) return;
      var btn = this;
      btn.disabled = true;
      btn.textContent = "جاري التصحيح…";
      API.submitQuiz(quiz.id, answers).then(function (r) {
        drawResult(lessonId, quiz, questions, answers, r);
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "تسليم الامتحان";
        toast("حصلت مشكلة: " + (e.message || e));
      });
    };
  }

  function drawResult(lessonId, quiz, questions, answers, result) {
    var total = result.total || questions.length;
    var correct = result.correct || 0;
    var pct = total ? Math.round((correct / total) * 100) : 0;
    var byId = {};
    (result.details || []).forEach(function (d) { byId[d.question_id] = d; });
    var msg = pct === 100 ? "كامل الدرجة!" : pct >= 75 ? "ممتاز!" : pct >= 50 ? "كويس، محتاج مراجعة بسيطة" : "راجع الدرس تاني وهتلاقيها سهلة";

    var html = '<div class="section" style="padding-top:16px"><div class="result">' +
      '<div class="ring" style="--p:' + pct + '%"><i>' + correct + "/" + total + "</i></div>" +
      "<h3>" + msg + "</h3><p>نسبتك " + pct + "%</p></div>";

    html += '<div class="section-title"><span class="dot"></span>مراجعة الإجابات</div>';
    questions.forEach(function (q, qi) {
      var d = byId[q.id] || {};
      var given = answers[q.id];
      var opts = Array.isArray(q.options) ? q.options : [];
      html += '<div class="q"><span class="q-num">سؤال ' + (qi + 1) + "</span>" +
        '<p class="q-text">' + esc(q.question_text) + "</p><div class=\"opts\">";
      opts.forEach(function (o, oi) {
        var cls = "opt";
        if (oi === d.correct_index) cls += " right";
        else if (oi === given) cls += " wrong";
        html += '<div class="' + cls + '" disabled><span class="k">' + "أبجد"[oi] + "</span><span>" + esc(o) + "</span></div>";
      });
      html += "</div></div>";
    });

    html += '<button class="btn btn-primary btn-block" id="retry" style="margin-bottom:10px">إعادة الامتحان</button>' +
      '<button class="btn btn-ghost btn-block" data-go="#/lesson/' + esc(lessonId) + '">رجوع للدرس</button></div>';
    view.innerHTML = html;
    window.scrollTo({ top: 0, behavior: "smooth" });
    bindGo();
    document.getElementById("retry").onclick = function () { renderQuiz(lessonId); };
  }

  /* ---------------- الرئيسية حسب نوع المستخدم ---------------- */
  function renderHome() {
    if (ME.kind === "teacher") return homePublic(true);
    if (ME.kind === "student") return ME.status === "active" ? homeStudent() : renderLocked();
    if (ME.kind === "parent") return renderReport();
    return homePublic(false);
  }

  function lessonTitleMap(gradeId) {
    if (!gradeId) return Promise.resolve({});
    return API.listUnits(gradeId).then(function (units) {
      return API.listLessonsForUnits((units || []).map(function (u) { return u.id; }));
    }).then(function (lessons) {
      var m = {};
      (lessons || []).forEach(function (l) { m[l.id] = l.title; });
      return m;
    });
  }

  function statsRow(items) {
    return '<div class="stats">' + items.map(function (i) {
      return '<div class="stat"><b>' + esc(i.v) + "</b><span>" + esc(i.t) + "</span></div>";
    }).join("") + "</div>";
  }

  /* ---------------- الطالب ---------------- */
  function homeStudent() {
    setTopbar(null, null, null, LOGOUT_BTN);
    loading();
    Promise.all([
      API.listUnits(ME.grade_id), API.listAttempts(), API.listViews(),
      API.chatUnread(false).catch(function () { return 0; }),
      API.listMaterials(ME.grade_id).catch(function () { return []; })
    ]).then(function (r) {
      var units = r[0] || [], attempts = r[1] || [], views = r[2] || [], chatNew = Number(r[3]) || 0;
      var mats = (r[4] || []).filter(function (m) { return m.is_published !== false; });
      var lessonIds = {};
      views.forEach(function (v) { lessonIds[v.lesson_id] = true; });
      var avg = attempts.length
        ? Math.round(attempts.reduce(function (a, x) { return a + (x.total ? x.correct / x.total : 0); }, 0) / attempts.length * 100)
        : 0;
      var sub = "";
      if (ME.student_kind === "paid" && ME.expires_at) {
        var d = daysLeft(ME.expires_at);
        sub = '<span class="pill' + (d <= 7 ? " warn" : "") + '">اشتراكك لحد ' + esc(fmtDate(ME.expires_at)) + "</span>";
      } else {
        sub = '<span class="pill">طالب حضوري</span>';
      }
      var html = '<div class="hero"><div class="hero-top">' +
        '<div class="avatar">' + esc(initials(ME.full_name)) + "</div>" +
        "<div><div class=\"greet\">أهلاً بيك</div><h1>" + esc(ME.full_name) + "</h1>" +
        '<div class="role">' + esc(ME.grade_name || "") + "</div></div></div>" +
        '<div style="margin-top:12px">' + sub + "</div>" +
        statsRow([
          { v: Object.keys(lessonIds).length, t: "درس فتحته" },
          { v: attempts.length, t: "امتحان" },
          { v: avg + "%", t: "متوسط درجاتك" }
        ]) + "</div>";

      html += '<div class="section"><div class="section-title"><span class="dot"></span>غرفة الصف' +
        (chatNew ? '<span class="count new">' + chatNew + ' جديد</span>' : '') + "</div>" +
        '<div class="list"><div class="row" data-go="#/room">' +
        '<div class="ico">' + icon("chat", 18) + "</div>" +
        '<div class="body"><b>غرفة الصف</b><span>اسأل المدرس وزملاءك في صفك</span></div>' +
        '<div class="arrow">' + ICON_NEXT + "</div></div></div></div>";

      if (mats.length) {
        html += '<div class="section"><div class="section-title"><span class="dot"></span>مذكرات وامتحانات الصف' +
          '<span class="count">' + mats.length + '</span></div>' +
          '<div class="list"><a class="row" href="#/materials" style="text-decoration:none;color:inherit">' +
          '<div class="ico">' + icon("upload", 17) + '</div>' +
          '<div class="body"><b>مذكرات وامتحانات صفك</b><span>' + esc(matCounts(mats)) + '</span></div>' +
          '<div class="arrow">' + ICON_NEXT + '</div></a></div></div>';
      }

      var upick = termPick(ME.grade_id, units);
      var myUnits = upick.terms.length > 1
        ? units.filter(function (u) { return E.termOf(u) === upick.active; })
        : units;
      html += '<div class="section"><div class="section-title"><span class="dot"></span>وحدات صفك' +
        '<span class="count">' + myUnits.length + "</span></div>" +
        termSwitchHtml(ME.grade_id, units, upick.active) + '<div class="list">';
      if (!myUnits.length) {
        html += emptyBox("inbox", units.length
          ? "مفيش وحدات في " + E.termShort(upick.active) + " لسه."
          : "المدرس لسه مضافش وحدات لصفك.");
      }
      myUnits.forEach(function (u, ui) {
        var draft = u.is_published === false;
        html += '<div class="row" ' + (draft ? "" : 'data-go="#/unit/' + esc(u.id) + '"') +
          ' style="' + (draft ? "opacity:.6" : "") + '">' +
          '<div class="ico">' + (draft ? icon("inbox", 18) : (ui + 1)) + "</div>" +
          '<div class="body"><b>' + esc(u.title) + "</b><span>" +
          (draft ? "قريبًا" : esc(u.description || "اضغط للدخول")) + "</span></div>" +
          (draft ? "" : '<div class="arrow">' + ICON_NEXT + "</div>") + "</div>";
      });
      html += "</div></div>";
      html += '<div class="foot"><a href="#/subscribe">تجديد الاشتراك</a> · <a href="#" id="footOut">تسجيل الخروج</a></div>';
      view.innerHTML = html;
      bindGo();
      bindTerm(ME.grade_id, homeStudent);
      var fo = document.getElementById("footOut");
      if (fo) fo.onclick = function (e) { e.preventDefault(); doLogout(); };
    }).catch(fail);
  }

  /* ---------------- غرفة الصف (الطالب) ---------------- */
  function renderRoom() {
    if (ME.kind !== "student") { location.hash = "#/"; return; }
    if (ME.status !== "active") return renderLocked();
    setTopbar("غرفة الصف", ME.grade_name || "", "#/", "");
    view.innerHTML = "";
    window.EDU_CHAT.mount(view, {
      mode: "student",
      gradeId: ME.grade_id,
      gradeName: ME.grade_name || "غرفة الصف",
      me: ME
    });
  }

  /* ---------------- شاشة الاشتراك المنتهي ---------------- */
  function renderLocked() {
    setTopbar(null, null, null, LOGOUT_BTN);
    var exp = ME.expires_at ? fmtDate(ME.expires_at) : "";
    var html = '<div class="section" style="padding-top:36px;text-align:center">' +
      '<div class="lock-badge">' + icon("key", 30) + "</div>" +
      '<h2 style="font-size:21px;font-weight:800;margin-top:16px">اشتراكك انتهى</h2>' +
      '<p class="muted" style="margin-top:10px;line-height:2">' +
      (exp ? "اشتراكك كان لحد " + esc(exp) + ".<br>" : "") +
      "جدد عشان تكمّل الدروس والامتحانات.</p>" +
      '<div id="reqNote" class="small" style="margin-top:12px"></div>' +
      '<button class="btn btn-primary btn-block" style="margin-top:20px" data-go="#/subscribe">جدد الاشتراك</button>' +
      '<button class="btn btn-ghost btn-block" style="margin-top:10px" id="lockOut">تسجيل الخروج</button>' +
      "</div>";
    view.innerHTML = html;
    bindGo();
    document.getElementById("lockOut").onclick = doLogout;
    API.myRequests().then(function (list) {
      var p = (list || []).filter(function (r) { return r.status === "pending"; })[0];
      var box = document.getElementById("reqNote");
      if (box && p) box.innerHTML = '<span class="pill warn">طلبك مستني موافقة المدرس</span>';
    }).catch(function () {});
  }

  /* ---------------- الدخول ---------------- */
  function renderLogin() {
    setTopbar(null, null, null, ME.kind !== "anon" ? LOGOUT_BTN : "");
    var isStudent = loginTab === "student";
    var html = '<div class="section" style="padding-top:26px"><div class="login-card">' +
      '<div class="logo-lg">' + icon("flask", 26) + "</div>" +
      "<h1>دخول المنصة</h1>" +
      '<p class="sub">' + esc((settings && settings.site_title) || "") + "</p>" +
      '<div class="tabs">' +
      '<button class="tab' + (isStudent ? " active" : "") + '" data-tab="student">طالب</button>' +
      '<button class="tab' + (isStudent ? "" : " active") + '" data-tab="parent">ولي أمر</button>' +
      "</div>";
    if (isStudent) {
      html += '<div class="field"><label>كود الطالب</label><input type="text" id="lgCode" placeholder="XXX-XXX" autocomplete="off" dir="ltr" style="text-align:center;letter-spacing:2px"></div>' +
        '<div class="field"><label>الرقم السري</label><input type="text" id="lgPin" inputmode="numeric" maxlength="6" autocomplete="off" dir="ltr" style="text-align:center;letter-spacing:6px" placeholder="••••"></div>';
    } else {
      html += '<div class="field"><label>كود ولي الأمر</label><input type="text" id="lgCode" placeholder="XX-XXX-XXX" autocomplete="off" dir="ltr" style="text-align:center;letter-spacing:2px"></div>';
    }
    html += '<button class="btn btn-primary btn-block" id="lgBtn">دخول</button>' +
      '<p class="small muted center" style="margin-top:14px">الكود بيجي من المدرس.<br>لو لسه معندكش حساب <a href="#/subscribe" style="color:var(--brand-dark);font-weight:700">اشترك من هنا</a></p>';
    if (!E.LIVE) {
      html += '<div class="demo-hint">للتجربة: كود <b>K7M2QX</b> ورقم سري <b>1234</b><br>ولي أمر: <b>P4-H7K-9XQ</b></div>';
    }
    html += "</div></div>";
    view.innerHTML = html;

    view.querySelectorAll("[data-tab]").forEach(function (b) {
      b.onclick = function () { loginTab = b.getAttribute("data-tab"); renderLogin(); };
    });

    function go() {
      var btn = document.getElementById("lgBtn");
      var code = document.getElementById("lgCode").value.trim();
      var pin = isStudent ? document.getElementById("lgPin").value.trim() : "";
      if (!code) { toast("اكتب الكود"); return; }
      if (isStudent && !pin) { toast("اكتب الرقم السري"); return; }
      btn.disabled = true;
      btn.textContent = "جاري الدخول…";
      var p = isStudent ? API.studentLogin(code, pin) : API.parentLogin(code);
      p.then(function (r) {
        if (!r || r.ok === false) {
          btn.disabled = false;
          btn.textContent = "دخول";
          toast((r && r.error) || "الكود غلط");
          return;
        }
        ME = r;
        toast("أهلاً " + (r.full_name || ""));
        location.hash = "#/";
        renderHome();
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "دخول";
        toast("مشكلة: " + (e.message || e));
      });
    }
    document.getElementById("lgBtn").onclick = go;
    var inp = document.getElementById("lgPin");
    if (inp) inp.onkeydown = function (e) { if (e.key === "Enter") go(); };
    document.getElementById("lgCode").onkeydown = function (e) { if (e.key === "Enter") go(); };
  }

  /* ---------------- الاشتراك ---------------- */
  function renderSubscribe() {
    setTopbar("الاشتراك", null, ME.kind === "anon" ? "#/login" : "#/");
    loading();
    API.listGrades().then(function (grades) {
      var num = settings.payment_number || "";
      var methods = settings.payment_methods || "فودافون كاش · إنستاباي";
      var price = settings.monthly_price || "";
      var vf = settings.vodafone_cash || settings.payment_number || "";
      var ip = settings.instapay || "";
      var note = settings.subscribe_note || "";
      var preName = ME.kind === "student" ? (ME.full_name || "") : "";
      var preGrade = ME.kind === "student" ? (ME.grade_id || "") : "";

      var html = '<div class="section" style="padding-top:16px"><div class="form-card">' +
        '<h2 style="font-size:17px;font-weight:800;margin-bottom:12px">خطوات الاشتراك</h2>' +
        (price ? '<div class="price-box"><span>سعر الاشتراك الشهري</span><b>' + esc(price) + "</b></div>" : "") +
        '<ol class="steps">' +
        "<li>حوّل المبلغ" + (price ? " (" + esc(price) + ")" : "") + " على رقم <b dir=\"ltr\">" + esc(vf || num || "—") + "</b>" + (vf && ip ? " (فودافون كاش) أو <b dir=\"ltr\">" + esc(ip) + "</b> (إنستاباي)" : " (" + esc(methods) + ")") + "</li>" +
        "<li>صوّر إيصال التحويل</li>" +
        "<li>املأ البيانات تحت وارفع الصورة</li>" +
        "<li>المدرس هيفعّل حسابك ويبعتلك الكود</li>" +
        "</ol>" +
        (note ? '<div class="hint" style="margin:10px 0 0">' + esc(note) + "</div>" : "") +
        "</div></div>";

      html += '<div class="section" style="margin-top:14px"><div class="form-card">' +
        '<div class="field"><label>اسم الطالب</label><input type="text" id="sbName" value="' + esc(preName) + '"></div>' +
        '<div class="field"><label>الصف</label><select id="sbGrade">' +
        (grades || []).map(function (g) {
          return '<option value="' + esc(g.id) + '"' + (g.id === preGrade ? " selected" : "") + ">" + esc(g.name) + "</option>";
        }).join("") + "</select></div>" +
        '<div class="field"><label>رقم موبايل الطالب</label><input type="tel" id="sbPhone" dir="ltr" value="' + esc(ME.phone || "") + '" placeholder="01012345678"><div class="hint">رقم الطالب نفسه. لو مش عايز تكتبه سيبه فاضي.</div></div>' +
        '<div class="field"><label>رقم واتساب ولي الأمر</label><input type="tel" id="sbParentPhone" dir="ltr" placeholder="01012345678"><div class="hint">عليه هنتواصل مع ولي الأمر وتبعته أكواد الدخول.</div></div>' +
        '<div class="field"><label>نوع الطالب</label>' +
        '<div class="seg" id="sbType">' +
        '<button type="button" data-type="center">سنتر</button>' +
        '<button type="button" data-type="platform">منصة</button>' +
        "</div>" +
        '<div class="hint">سنتر = بيحضر في السنتر · منصة = بيذاكر أونلاين.</div></div>' +
        '<div class="field"><label>طريقة الدفع</label><select id="sbMethod">' +
        '<option value="vodafone">فودافون كاش</option><option value="instapay">إنستاباي</option><option value="other">طريقة تانية</option>' +
        "</select></div>" +
        '<div class="field"><label>رقم التحويل أو ملاحظة</label><input type="text" id="sbRef" placeholder="الرقم اللي حوّلت منه"></div>' +
        '<div class="up-box"><input type="file" id="sbProof" accept="image/*">' +
        '<label for="sbProof"><span class="ic">' + icon("image", 22) + "</span>ارفع صورة إثبات التحويل</label>" +
        '<div class="hint" style="margin-top:6px">اختياري بس بيسرّع التفعيل</div></div>' +
        '<button class="btn btn-primary btn-block" id="sbBtn" style="margin-top:16px">إرسال الطلب</button>' +
        "</div></div>";

      html += '<div class="foot">لو عندك سؤال كلّم المدرس' +
        (settings.whatsapp || settings.phone ? " على " + esc(settings.whatsapp || settings.phone) : "") + "</div>";
      view.innerHTML = html;

      var sbType = "";
      view.querySelectorAll("#sbType [data-type]").forEach(function (b) {
        b.onclick = function () {
          sbType = b.getAttribute("data-type");
          view.querySelectorAll("#sbType [data-type]").forEach(function (x) {
            x.className = x === b ? "on" : "";
          });
        };
      });

      document.getElementById("sbBtn").onclick = function () {
        var btn = this;
        var name = document.getElementById("sbName").value.trim();
        var grade = document.getElementById("sbGrade").value;
        var phone = document.getElementById("sbPhone").value.trim();
        var parentRaw = document.getElementById("sbParentPhone").value.trim();
        var parentPhone = E.waNorm(parentRaw);
        var method = document.getElementById("sbMethod").value;
        var ref = document.getElementById("sbRef").value.trim();
        var file = document.getElementById("sbProof").files && document.getElementById("sbProof").files[0];
        if (!name) { toast("اكتب اسم الطالب"); return; }
        if (!sbType) { toast("اختار نوع الطالب: سنتر ولا منصة"); return; }
        if (!parentRaw) { toast("اكتب رقم واتساب ولي الأمر"); return; }
        if (!parentPhone) { toast("رقم ولي الأمر مش مظبوط — اكتب 010… أو +20…"); return; }
        btn.disabled = true;
        btn.textContent = "جاري الإرسال…";
        var up = (file && E.LIVE) ? API.upload(file, "requests").catch(function () { return null; }) : Promise.resolve(null);
        up.then(function (path) {
          return API.submitRequest({
            full_name: name, grade_id: grade, phone: phone, method: method,
            reference: ref, proof_path: path,
            parent_phone: parentPhone, student_type: sbType
          });
        }).then(function (r) {
          if (!r || r.ok === false) throw new Error((r && r.error) || "مشكلة في الإرسال");
          view.innerHTML = '<div class="section" style="padding-top:40px;text-align:center">' +
            '<div class="lock-badge ok">' + icon("check", 30) + "</div>" +
            '<h2 style="font-size:20px;font-weight:800;margin-top:16px">تم إرسال الطلب</h2>' +
            '<p class="muted" style="margin-top:10px;line-height:2">المدرس هيراجع التحويل ويفعّل حسابك،<br>وهيبعتلك كود الدخول.</p>' +
            '<button class="btn btn-ghost btn-block" style="margin-top:22px" data-go="#/">رجوع للرئيسية</button></div>';
          bindGo();
        }).catch(function (e) {
          btn.disabled = false;
          btn.textContent = "إرسال الطلب";
          toast("مشكلة: " + (e.message || e));
        });
      };
    }).catch(fail);
  }

  /* ---------------- تقرير ولي الأمر ---------------- */
  function renderReport() {
    setTopbar(null, null, null, LOGOUT_BTN);
    loading();
    Promise.all([API.listViews(), API.listAttempts(), lessonTitleMap(ME.grade_id)]).then(function (r) {
      var views = r[0] || [], attempts = r[1] || [], titles = r[2] || {};
      var uniq = {};
      views.forEach(function (v) { uniq[v.lesson_id] = true; });
      var avg = attempts.length
        ? Math.round(attempts.reduce(function (a, x) { return a + (x.total ? x.correct / x.total : 0); }, 0) / attempts.length * 100)
        : 0;
      var last = views.length ? timeAgo(views[0].viewed_at) : "لسه";

      var html = '<div class="hero"><div class="hero-top">' +
        '<div class="avatar">' + esc(initials(ME.full_name)) + "</div>" +
        "<div><div class=\"greet\">تقرير ابنك</div><h1>" + esc(ME.full_name) + "</h1>" +
        '<div class="role">' + esc(ME.grade_name || "") + "</div></div></div>" +
        statsRow([
          { v: Object.keys(uniq).length, t: "درس فتحه" },
          { v: attempts.length, t: "امتحان" },
          { v: avg + "%", t: "المتوسط" }
        ]) +
        '<div class="small muted" style="margin-top:10px">آخر دخول: ' + esc(last) + "</div></div>";

      html += '<div class="section"><div class="section-title"><span class="dot"></span>آخر الدروس</div><div class="list">';
      var grouped = E.groupViews(views);
      if (!grouped.length) html += emptyBox("eye", "لسه مفتحش أي درس.");
      grouped.slice(0, 8).forEach(function (g) {
        html += '<div class="file-row"><div class="ico" style="background:var(--brand-soft);color:var(--brand-ink)">' + icon("book", 16) + "</div>" +
          '<div class="body"><b>' + esc(titles[g.lesson_id] || "درس") + "</b><span>آخر مرة " + esc(timeAgo(g.last)) +
          (g.count > 1 ? " · فتحه " + g.count + " مرات" : "") + "</span></div></div>";
      });
      html += "</div></div>";

      html += '<div class="section" style="margin-top:20px"><div class="section-title"><span class="dot"></span>نتائج الامتحانات</div><div class="list">';
      if (!attempts.length) html += emptyBox("quiz", "لسه مسلّمش أي امتحان.");
      attempts.slice(0, 8).forEach(function (a) {
        var pct = a.total ? Math.round(a.correct / a.total * 100) : 0;
        var col = pct >= 75 ? "var(--ok)" : pct >= 50 ? "var(--accent)" : "var(--danger)";
        html += '<div class="file-row"><div class="ico" style="background:var(--card-2);color:' + col + ';font-size:12px;font-weight:800">' +
          pct + "%</div>" +
          '<div class="body"><b>' + esc(titles[a.lesson_id] || "امتحان") + "</b><span>" +
          a.correct + " من " + a.total + " · " + esc(timeAgo(a.created_at)) + "</span></div></div>";
      });
      html += "</div></div>";
      html += '<div class="foot">التقرير بيتحدث أول ما ابنك يفتح درس أو يسلّم امتحان.</div>';
      view.innerHTML = html;
    }).catch(fail);
  }

  /* ---------------- عارض الملفات (PDF) ---------------- */
  var pdfPromise = null;
  var V = { doc: null, pages: 0, scale: 1, zoom: 1, baseW: 595, baseH: 842, dpr: 1, io: null, raf: 0 };

  function loadPdf() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfPromise) return pdfPromise;
    pdfPromise = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "assets/vendor/pdfjs/pdf.min.js";
      s.async = true;
      s.onload = function () {
        try {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = "assets/vendor/pdfjs/pdf.worker.min.js";
          resolve(window.pdfjsLib);
        } catch (e) { reject(e); }
      };
      s.onerror = function () { pdfPromise = null; reject(new Error("تعذّر تحميل عارض الملفات")); };
      document.head.appendChild(s);
    });
    return pdfPromise;
  }

  function ensureViewer() {
    if (document.getElementById("viewer")) return;
    var d = document.createElement("div");
    d.id = "viewer";
    d.className = "viewer";
    d.hidden = true;
    d.innerHTML =
      '<div class="v-bar">' +
        '<button class="v-btn" id="vClose" aria-label="إغلاق">' + icon("close", 19) + "</button>" +
        '<div class="v-title" id="vTitle"></div>' +
        '<div class="v-zoom">' +
          '<button class="v-btn" id="vZoomOut" aria-label="تصغير">−</button>' +
          '<span id="vZoomLabel">100%</span>' +
          '<button class="v-btn" id="vZoomIn" aria-label="تكبير">+</button>' +
        "</div>" +
      "</div>" +
      '<div class="v-body" id="vBody"></div>' +
      '<div class="v-foot">' +
        '<button class="v-btn" id="vPrev" aria-label="الصفحة السابقة">' + icon("back", 18) + "</button>" +
        '<span id="vPage">— / —</span>' +
        '<button class="v-btn" id="vNext" aria-label="الصفحة التالية">' + icon("next", 18) + "</button>" +
      "</div>";
    document.body.appendChild(d);
    d.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    d.querySelector("#vClose").onclick = closeViewer;
    d.querySelector("#vZoomIn").onclick = function () { setZoom(V.zoom + 0.25); };
    d.querySelector("#vZoomOut").onclick = function () { setZoom(V.zoom - 0.25); };
    d.querySelector("#vPrev").onclick = function () { gotoPage(currentPage() - 1); };
    d.querySelector("#vNext").onclick = function () { gotoPage(currentPage() + 1); };
    d.querySelector("#vBody").addEventListener("scroll", onViewerScroll, { passive: true });
    document.addEventListener("keydown", function (e) {
      if (document.getElementById("viewer").hidden) return;
      if (e.key === "Escape") closeViewer();
      else if (e.key === "ArrowLeft") gotoPage(currentPage() + 1);
      else if (e.key === "ArrowRight") gotoPage(currentPage() - 1);
    });
  }

  function openFile(f) {
    ensureViewer();
    var box = document.getElementById("viewer");
    box.hidden = false;
    document.documentElement.style.overflow = "hidden";
    document.getElementById("vTitle").textContent = f.title || "ملف";
    document.getElementById("vBody").innerHTML = '<div class="v-loading"><div class="spinner"></div>جاري تحضير الملف…</div>';
    document.getElementById("vPage").textContent = "— / —";
    V.zoom = 1;
    setZoomLabel(1);

    API.fileUrl(f.storage_path).then(function (url) {
      if (!url) throw new Error("الملف مش متاح");
      V.lastUrl = url;
      return loadPdf().then(function (pdfjs) {
        return fetch(url, { cache: "force-cache" }).then(function (r) {
          if (!r.ok) throw new Error("تعذّر تحميل الملف (" + r.status + ")");
          return r.arrayBuffer();
        }).then(function (buf) {
          return pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
        });
      });
    }).then(function (doc) {
      V.doc = doc;
      V.pages = doc.numPages;
      return doc.getPage(1).then(function (p) {
        var vp = p.getViewport({ scale: 1 });
        V.baseW = vp.width;
        V.baseH = vp.height;
        buildPages();
      });
    }).catch(function (e) {
      var vb = document.getElementById("vBody");
      if (location.protocol === "file:" && V.lastUrl) {
        vb.innerHTML = '<object class="v-embed" data="' + esc(V.lastUrl) + '" type="application/pdf">' +
          '<div class="v-error">' + esc(humanError(e)) + '</div></object>' +
          '<div class="v-note">' + esc(humanError(e)) +
          ' <a href="' + esc(V.lastUrl) + '" target="_blank" rel="noopener">افتح الملف في تاب جديد</a></div>';
      } else {
        vb.innerHTML = '<div class="v-error">' + esc(humanError(e) || "تعذّر عرض الملف") + "</div>";
      }
    });
  }

  function buildPages() {
    var body = document.getElementById("vBody");
    body.innerHTML = "";
    for (var i = 1; i <= V.pages; i++) {
      var el = document.createElement("div");
      el.className = "v-page";
      el.setAttribute("data-page", i);
      body.appendChild(el);
    }
    body.scrollTop = 0;
    applyScale();
    observePages();
    updatePageLabel();
  }

  function applyScale() {
    var body = document.getElementById("vBody");
    if (!body) return;
    V.dpr = Math.min(2, window.devicePixelRatio || 1);
    var avail = Math.min(body.clientWidth - 20, 920);
    V.scale = Math.max(0.2, (avail / V.baseW) * V.zoom);
    Array.prototype.forEach.call(body.children, function (el) {
      el.style.width = Math.round(V.baseW * V.scale) + "px";
      el.style.height = Math.round(V.baseH * V.scale) + "px";
      el.removeAttribute("data-rendered");
      el.removeAttribute("data-rendering");
      el.innerHTML = "";
    });
  }

  function observePages() {
    var body = document.getElementById("vBody");
    if (!body || !V.doc) return;
    if (V.io) V.io.disconnect();
    V.io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) renderPage(en.target);
      });
    }, { root: body, rootMargin: "500px 0px" });
    Array.prototype.forEach.call(body.children, function (el) { V.io.observe(el); });
  }

  function renderPage(el) {
    if (!V.doc || el.getAttribute("data-rendered") === "1") return;
    var token = String(V.scale);
    if (el.getAttribute("data-rendering") === token) return;
    el.setAttribute("data-rendering", token);
    var n = +el.getAttribute("data-page");
    V.doc.getPage(n).then(function (page) {
      if (el.getAttribute("data-rendering") !== token) return;
      var vp = page.getViewport({ scale: V.scale * V.dpr });
      var canvas = document.createElement("canvas");
      canvas.width = Math.floor(vp.width);
      canvas.height = Math.floor(vp.height);
      canvas.className = "v-canvas";
      var ctx = canvas.getContext("2d", { alpha: false });
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return page.render({ canvasContext: ctx, viewport: vp, intent: "display" }).promise.then(function () {
        if (el.getAttribute("data-rendering") !== token) return;
        drawWatermark(ctx, canvas.width, canvas.height);
        el.innerHTML = "";
        el.appendChild(canvas);
        el.setAttribute("data-rendered", "1");
        el.removeAttribute("data-rendering");
      });
    }).catch(function () {});
  }

  function wmParts() {
    var isStudent = ME.kind === "student" && ME.full_name;
    return {
      student: !!isStudent,
      name: isStudent ? ME.full_name : ((settings && settings.site_title) || "منصة التميز في العلوم"),
      code: isStudent ? E.fmtCode(ME.code || "") : "",
      brand: (settings && (settings.watermark_text || settings.site_title)) || "منصة التميز في العلوم",
      alpha: wmAlpha()
    };
  }
  function wmAlpha() {
    var v = settings && settings.watermark_opacity != null ? Number(settings.watermark_opacity) : 16;
    if (!isFinite(v) || v <= 0) v = 16;
    return Math.max(0.04, Math.min(0.6, v / 100));
  }

  /* أيقونة الدورق — نفس شعار المنصة */
  var WM_ICON = "M9 3h6M10 3v6l-5.5 9A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-3L14 9V3M7.5 15h9";

  /* رسم علامة واحدة (أيقونة + الاسم + الكود) في نقطة الأصل */
  function drawWmTile(ctx, p, scale) {
    var fs = 15 * scale;
    var iconS = 18 * scale;
    var gap = 7 * scale;
    ctx.save();
    ctx.globalAlpha = p.alpha;
    ctx.strokeStyle = "#0f766e";
    ctx.fillStyle = "#0f766e";
    ctx.lineWidth = 1.7 * scale;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    ctx.font = "700 " + fs + "px Cairo, Tahoma, sans-serif";
    try { ctx.direction = "rtl"; } catch (e) {}
    var nameW = ctx.measureText(p.name).width;
    var subFs = fs * (p.code ? 0.82 : 0.72);
    ctx.font = "600 " + subFs + "px Cairo, Tahoma, sans-serif";
    var subW = ctx.measureText(p.code || p.brand).width;
    var textW = Math.max(nameW, subW);
    var totalW = textW + iconS + gap;
    var left = -totalW / 2;
    var right = left + totalW;

    /* الأيقونة على شمال الكتلة (زي شعار المنصة) */
    try {
      ctx.save();
      ctx.translate(left, -fs * 1.15 - iconS / 2);
      ctx.scale(iconS / 24, iconS / 24);
      ctx.stroke(new Path2D(WM_ICON));
      ctx.restore();
    } catch (e) {}

    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.font = "700 " + fs + "px Cairo, Tahoma, sans-serif";
    ctx.fillText(p.name, right, -fs * 1.15);
    ctx.font = "600 " + subFs + "px Cairo, Tahoma, sans-serif";
    ctx.globalAlpha = p.alpha * (p.code ? 0.85 : 0.7);
    ctx.fillText(p.code || p.brand, right, fs * 0.55);
    ctx.restore();
  }

  function drawWatermark(ctx, w, h) {
    var p = wmParts();
    var scale = Math.max(0.85, Math.min(1.6, w / 760));
    var stepX = 250 * scale;
    var stepY = 118 * scale;
    var diag = Math.sqrt(w * w + h * h) / 2 + stepX;
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-Math.PI / 6);
    var row = 0;
    for (var y = -diag; y <= diag; y += stepY, row++) {
      var offset = row % 2 ? stepX / 2 : 0;
      for (var x = -diag - offset; x <= diag; x += stepX) {
        ctx.save();
        ctx.translate(x, y);
        drawWmTile(ctx, p, scale);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /* نسخة HTML من نفس العلامة — للفيديو وأي مساحة مش canvas */
  function wmTileUrl() {
    var p = wmParts();
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="250" height="118" viewBox="0 0 250 118">' +
      '<g transform="rotate(-30 125 59)" fill="#0f766e" opacity="' + p.alpha.toFixed(3) + '">' +
      '<g transform="translate(74 38) scale(0.75)" fill="none" stroke="#0f766e" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="' + WM_ICON + '"/></g>' +
      '<text x="143" y="40" text-anchor="middle" font-family="Cairo,Tahoma,Arial,sans-serif" font-size="15" font-weight="700" direction="rtl">' + esc(p.name) + '</text>' +
      (p.code
        ? '<text x="143" y="62" text-anchor="middle" font-family="Cairo,Tahoma,Arial,sans-serif" font-size="12" font-weight="600" direction="rtl">' + esc(p.code) + '</text>'
        : '<text x="143" y="62" text-anchor="middle" font-family="Cairo,Tahoma,Arial,sans-serif" font-size="10.5" font-weight="500" direction="rtl">' + esc(p.brand) + '</text>') +
      '</g></svg>';
    return 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '")';
  }

  function applyWmOverlay() {
    var d = document.documentElement;
    d.style.setProperty("--wm-tile", wmTileUrl());
  }

  function setZoom(z) {
    z = Math.max(1, Math.min(3, Math.round(z * 100) / 100));
    if (z === V.zoom || !V.doc) return;
    var keep = currentPage();
    V.zoom = z;
    setZoomLabel(z);
    applyScale();
    observePages();
    setTimeout(function () { gotoPage(keep); }, 50);
  }

  function setZoomLabel(z) {
    var el = document.getElementById("vZoomLabel");
    if (el) el.textContent = Math.round(z * 100) + "%";
  }

  function gotoPage(n) {
    n = Math.max(1, Math.min(V.pages || 1, n));
    var el = document.querySelector('.v-page[data-page="' + n + '"]');
    var body = document.getElementById("vBody");
    if (el && body) body.scrollTo({ top: Math.max(0, el.offsetTop - 8), behavior: "smooth" });
  }

  function currentPage() {
    var body = document.getElementById("vBody");
    if (!body) return 1;
    var top = body.scrollTop;
    var best = 1, bestD = Infinity;
    Array.prototype.forEach.call(body.children, function (el) {
      var d = Math.abs(el.offsetTop - top - 24);
      if (d < bestD) { bestD = d; best = +el.getAttribute("data-page") || 1; }
    });
    return best;
  }

  function updatePageLabel() {
    var el = document.getElementById("vPage");
    if (el) el.textContent = currentPage() + " / " + (V.pages || 1);
  }

  function onViewerScroll() {
    if (V.raf) return;
    V.raf = requestAnimationFrame(function () {
      V.raf = 0;
      updatePageLabel();
    });
  }

  function closeViewer() {
    var box = document.getElementById("viewer");
    if (!box) return;
    box.hidden = true;
    document.documentElement.style.overflow = "";
    if (V.io) { V.io.disconnect(); V.io = null; }
    if (V.doc) { try { V.doc.destroy(); } catch (e) {} V.doc = null; }
    var body = document.getElementById("vBody");
    if (body) body.innerHTML = "";
  }

  /* ---------------- التوجيه ---------------- */
  function route() {
    applyWmOverlay();
    var h = location.hash.replace(/^#/, "") || "/";
    var p = h.split("/").filter(Boolean);
    window.scrollTo(0, 0);
    try {
      if (!p.length) return renderHome();
      if (p[0] === "login" || p[0] === "signin" || p[0] === "account") return renderLogin();
      if (p[0] === "subscribe") return renderSubscribe();
      if (p[0] === "room") return renderRoom();
      if (p[0] === "materials") return renderMaterials();
      if (p[0] === "report") return ME.kind === "parent" ? renderReport() : renderHome();
      if (p[0] === "stage") return renderStage(p[1]);
      if (p[0] === "grade") return renderGrade(p[1]);
      if (p[0] === "unit") return renderUnit(p[1]);
      if (p[0] === "lesson") return p[2] === "quiz" ? renderQuiz(p[1]) : renderLesson(p[1]);
      return renderHome();
    } catch (e) { fail(e); }
  }

  var booted = false;
  function boot() {
    return Promise.all([API.getSettings(), API.whoami()]).then(function (r) {
      settings = r[0] || {};
      ME = r[1] || { kind: "anon" };
      if (E.applyTheme) E.applyTheme(settings);
      if (E.applyBackground) E.applyBackground(settings);
      applyWmOverlay();
      document.title = ((settings.site_title || "منصة التميز في العلوم") + (settings.teacher_name ? " — " + settings.teacher_name : ""));
      var bar = document.getElementById("demoBar");
      if (bar) bar.hidden = E.LIVE;
      if (!booted) { window.addEventListener("hashchange", route); booted = true; }
      route();
    });
  }
  boot().catch(function (e) {
    // لو مفيش اتصال (أو مفيش إعدادات) نشتغل ببيانات المعاينة بدل ما نقف
    if (!E.LIVE || (e && e.offline)) {
      if (typeof E.forceDemo === "function") E.forceDemo();
      return boot().catch(function (e2) { fail(e2); });
    }
    fail(e);
  });
})();
