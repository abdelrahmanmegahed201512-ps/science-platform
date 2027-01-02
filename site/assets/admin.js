/* =========================================================
   المنصة التعليمية — لوحة تحكم المدرس
   ========================================================= */
(function () {
  "use strict";
  var E = window.EDU, API = E.API, esc = E.esc, toast = E.toast, icon = E.icon;
  var view = document.getElementById("view");
  var topbar = document.getElementById("topbar");
  var settings = null;
  var ICON_BACK = E.icon("back", 19);

  /* ---------------- أدوات ---------------- */
  function errMsg(e) {
    if (!e) return "خطأ غير معروف";
    if (e.status === 401 || e.status === 403) return "الجلسة انتهت — اعمل تحديث للصفحة وادخل تاني";
    var m = String(e.message || e);
    /* نوع الطالب لسه مش في قاعدة البيانات */
    if (/student_type/i.test(m) && /column|schema cache|function/i.test(m)) {
      return "نوع الطالب لسه مش متسجل في قاعدة البيانات — شغّل ملف supabase/upgrade-student-type.sql في Supabase الأول وبعدين جرّب تاني";
    }
    /* عمود الفصل الدراسي لسه مش في قاعدة البيانات */
    if (/term/i.test(m) && /column|schema cache/i.test(m)) {
      return "عمود الفصل الدراسي لسه مش موجود في قاعدة البيانات — شغّل ملف supabase/upgrade-terms.sql في Supabase الأول وبعدين جرّب تاني";
    }
    return m;
  }
  function loadingHtml() { return '<div class="loading"><div class="spinner"></div>جاري التحميل…</div>'; }
  function firstName(n) {
    var p = String(n || "").replace(/^[\u0600-\u06FF]{1,3}\.\s*/, "").trim().split(/\s+/);
    return p[0] || "";
  }
  function setTop(title, sub, backHash) {
    var html = backHash
      ? '<button class="icon-btn plain" id="backBtn" aria-label="رجوع">' + ICON_BACK + "</button>"
      : '<div class="logo">' + icon("flask", 19) + "</div>";
    html += '<div class="titles"><div class="t1">' + esc(title || "") + "</div>" +
      (sub ? '<div class="t2">' + esc(sub) + "</div>" : "") + "</div><div class=\"spacer\"></div>";
    if (window.EDU_NOTIFY) html += window.EDU_NOTIFY.bellHtml();
    html += '<a class="icon-btn" href="index.html" title="عرض الموقع">' + icon("globe", 18) + "</a>";
    if (E.LIVE) html += '<button class="icon-btn" id="logoutBtn" title="خروج">' + icon("logout", 18) + "</button>";
    topbar.innerHTML = html;
    if (window.EDU_NOTIFY) window.EDU_NOTIFY.bind({ teacher: true, me: "teacher" });
    if (backHash) document.getElementById("backBtn").onclick = function () { location.hash = backHash; };
    if (E.LIVE) {
      document.getElementById("logoutBtn").onclick = function () {
        if (!confirm("تخرج من لوحة التحكم؟")) return;
        E.logout();
        location.reload();
      };
    }
  }
  function fieldHtml(f, i) {
    var id = "fld" + i;
    if (f.type === "checkbox") {
      return '<div class="switch"><input type="checkbox" id="' + id + '" data-k="' + esc(f.key) + '"' +
        (f.value ? " checked" : "") + '><label for="' + id + '">' + esc(f.label) + "</label></div>";
    }
    var body;
    if (f.type === "textarea") {
      body = '<textarea id="' + id + '" data-k="' + esc(f.key) + '" placeholder="' + esc(f.placeholder || "") + '">' + esc(f.value || "") + "</textarea>";
    } else if (f.type === "select") {
      body = '<select id="' + id + '" data-k="' + esc(f.key) + '">' + (f.options || []).map(function (o) {
        return '<option value="' + esc(o.v) + '"' + (String(o.v) === String(f.value) ? " selected" : "") + ">" + esc(o.t) + "</option>";
      }).join("") + "</select>";
    } else if (f.type === "tel") {
      body = '<input type="tel" inputmode="tel" dir="ltr" id="' + id + '" data-k="' + esc(f.key) + '" value="' + esc(f.value || "") + '" placeholder="' + esc(f.placeholder || "") + '">';
    } else {
      body = '<input type="text" id="' + id + '" data-k="' + esc(f.key) + '" value="' + esc(f.value || "") + '" placeholder="' + esc(f.placeholder || "") + '">';
    }
    return '<div class="field"><label for="' + id + '">' + esc(f.label) + "</label>" + body +
      (f.hint ? '<div class="hint">' + esc(f.hint) + "</div>" : "") + "</div>";
  }
  function modal(opts) {
    var back = document.createElement("div");
    back.className = "modal-backdrop";
    back.innerHTML = '<div class="modal"><h3>' + esc(opts.title) + "</h3>" +
      '<form id="mForm" novalidate>' + (opts.fields || []).map(fieldHtml).join("") + "</form>" +
      '<div class="form-actions"><button class="btn btn-ghost" id="mCancel" type="button">إلغاء</button>' +
      '<button class="btn btn-primary" id="mOk" type="button">' + esc(opts.submit || "حفظ") + "</button></div></div>";
    document.body.appendChild(back);
    function close() { if (back.parentNode) back.remove(); }
    back.addEventListener("click", function (e) { if (e.target === back) close(); });
    back.querySelector("#mCancel").onclick = close;
    back.querySelector("#mOk").onclick = function () {
      var values = {};
      back.querySelectorAll("[data-k]").forEach(function (el) {
        values[el.getAttribute("data-k")] = el.type === "checkbox" ? el.checked : String(el.value || "").trim();
      });
      var btn = this;
      var r = opts.onSubmit(values, close);
      if (r && r.then) {
        btn.disabled = true;
        r.then(function () { btn.disabled = false; })
          .catch(function (e) { btn.disabled = false; toast("مشكلة: " + errMsg(e)); });
      }
    };
    var first = back.querySelector("input,textarea,select");
    if (first) setTimeout(function () { try { first.focus(); } catch (e) {} }, 150);
    return close;
  }
  function deleteRow(table, id, msg, after) {
    if (!confirm(msg)) return;
    API.remove(table, id).then(function () {
      toast("تم الحذف");
      after();
    }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
  }
  function nextPos(list) {
    return list.reduce(function (m, x) { return Math.max(m, Number(x.position) || 0); }, 0) + 1;
  }

  /* ---------------- شاشة قائمة عامة ---------------- */
  function drill(opts) {
    setTop(opts.title, opts.sub, opts.back);
    view.innerHTML = loadingHtml();
    opts.load().then(function (rows) {
      var items = rows || [];
      var shown = opts.filter ? items.filter(opts.filter) : items;
      var html = '<div class="sec-head"><h2>' + esc(opts.heading) + "</h2>" +
        (opts.addLabel ? '<button class="btn btn-primary btn-sm" id="addBtn">+ ' + esc(opts.addLabel) + "</button>" : "") + "</div>";
      if (opts.head) html += opts.head(items);
      html += '<div class="section"><div class="list">';
      if (!shown.length) {
        html += '<div class="empty"><span class="e-ico">' + icon("inbox", 26) + "</span>" +
          esc((items.length && opts.emptyFiltered) ? opts.emptyFiltered : (opts.empty || "لسه مفيش حاجة هنا.")) + "</div>";
      }
      shown.forEach(function (it, i) {
        var r = opts.row(it, i);
        html += '<div class="manage-row">' +
          '<div class="body" data-open="' + i + '"><b>' + esc(r.title) + "</b>" +
          (r.sub ? "<span>" + esc(r.sub) + "</span>" : "") + "</div>" +
          (r.badge || "") +
          '<button class="mini" data-edit="' + i + '" aria-label="تعديل">' + icon("pen", 15) + "</button>" +
          '<button class="mini danger" data-del="' + i + '" aria-label="حذف">' + icon("trash", 15) + "</button>" +
          "</div>";
      });
      html += "</div></div>";
      if (opts.footer) html += opts.footer;
      view.innerHTML = html;
      if (opts.addLabel) document.getElementById("addBtn").onclick = function () { opts.onAdd(); };
      view.querySelectorAll("[data-open]").forEach(function (el) {
        el.onclick = function () { opts.onOpen(shown[+el.getAttribute("data-open")]); };
      });
      view.querySelectorAll("[data-edit]").forEach(function (el) {
        el.onclick = function () { opts.onEdit(shown[+el.getAttribute("data-edit")]); };
      });
      view.querySelectorAll("[data-del]").forEach(function (el) {
        el.onclick = function () { opts.onDelete(shown[+el.getAttribute("data-del")]); };
      });
      if (opts.after) opts.after(items, shown);
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">حصلت مشكلة: ' + esc(e.message || e) + "</div>";
    });
  }

  /* ---------------- الرئيسية ---------------- */
  function tile(ic, title, sub, href) {
    return '<a class="tile" href="' + esc(href) + '"><div class="ico">' + icon(ic, 19) + "</div><b>" +
      esc(title) + "</b><span>" + esc(sub) + "</span></a>";
  }
  function screenHome() {
    setTop("لوحة التحكم", settings ? settings.teacher_name : "");
    view.innerHTML = loadingHtml();
    Promise.all([
      API.listStages(), API.listGrades(), API.listUnits(), API.listLessons(), API.listStudents(), API.listRequests(),
      API.chatUnread(true).catch(function () { return 0; }),
      API.listReviewAttempts({ onlyPending: true, limit: 100 }).catch(function () { return []; })
    ]).then(function (r) {
      var stages = r[0], grades = r[1], units = r[2], lessons = r[3], students = r[4] || [], requests = r[5] || [];
      var chatNew = Number(r[6]) || 0;
      var reviewNew = (r[7] || []).filter(function (a) {
        return a.grade && (a.grade.details || []).some(function (d) { return d.kind === "essay" || d.kind === "diagram"; });
      }).length;
      var pending = requests.filter(function (x) { return x.status === "pending"; }).length;
      var expiring = students.filter(function (st) {
        if ((st.kind || "present") !== "paid" || !st.expires_at) return false;
        var d = daysLeft(st.expires_at);
        return d !== null && d >= 0 && d <= 7;
      }).length;
      var expired = students.filter(function (st) { return studentStatus(st) === "expired"; }).length;
      var html = '<div class="admin-head"><h1>أهلاً ' + esc(firstName(settings.teacher_name)) + "</h1>" +
        "<p>من هنا بتضيف المحتوى اللي هيظهر للطلبة على الموقع.</p></div>";
      html += '<div class="section" style="margin-top:12px"><div class="stats stats-4">' +
        '<div class="stat"><b>' + students.length + "</b><span>طالب</span></div>" +
        '<div class="stat"><b>' + lessons.length + "</b><span>درس</span></div>" +
        '<div class="stat"><b>' + units.length + "</b><span>وحدة</span></div>" +
        '<div class="stat"><b>' + grades.length + "</b><span>صف</span></div>" +
        "</div></div>";

      if (pending || expiring || expired) {
        html += '<div class="section" style="margin-top:14px">';
        if (pending) {
          html += '<div class="alert-card" data-alert="req"><span>' + icon("inbox", 18) + "</span>طلبات تفعيل مستنية<span class=\"n\">" + pending + "</span></div>";
        }
        if (expiring) {
          html += '<div class="alert-card" data-alert="exp"><span>' + icon("clock", 18) + "</span>اشتراكات هتنتهي خلال ٧ أيام<span class=\"n\">" + expiring + "</span></div>";
        }
        if (expired) {
          html += '<div class="alert-card danger" data-alert="exp"><span>' + icon("key", 18) + "</span>اشتراكات منتهية<span class=\"n\">" + expired + "</span></div>";
        }
        html += "</div>";
      }
      html += '<div class="section" style="margin-top:16px"><div class="grid-2">' +
        tile("book", "إدارة المحتوى", "مراحل ← صفوف ← وحدات ← دروس", "#/stages") +
        tile("users", "الطلبة", students.length + " حساب · أكواد واشتراكات", "#/students") +
        tile("chat", "المحادثات", chatNew ? "غرف الصفوف · " + chatNew + " رسالة جديدة" : "غرف الصفوف والرد على الطلبة", "#/chats") +
        tile("upload", "مذكرات وامتحانات الصفوف", "شرح · مراجعة · أسئلة · امتحانات لكل صف", "#/materials") +
        tile("quiz", "مراجعة المقالي", reviewNew ? reviewNew + " إجابة مستنية تصحيح" : "إجابات الطلبة المقالية وأسئلة الرسم", "#/review") +
        tile("chart", "التقارير", "تقرير صف وتقرير طالب · متوسطات ونزول المستوى", "#/reports") +
        tile("book", "بنك الأسئلة", "كل سؤال اتولد محفوظ · استخدمه في أي امتحان", "#/bank") +
        tile("clock", "سجل التغييرات", "مين عدّل أو حذف إيه وامتى", "#/audit") +
        tile("download", "النسخ الاحتياطي", "نزّل نسخة من كل البيانات · استرجع بأمان", "#/backup") +
        tile("users", "المدرس المساعد", "مين يقدر يدخل بحساب المدرس", "#/team") +
        tile("pen", "المساعد", "امتحانات · مذكرات · شهادات", "#/assistant") +
        tile("upload", "استيراد كتاب الوزارة", "PDF ← فصول ودروس ← مذكرات وامتحانات", "#/book") +
        tile("gear", "إعدادات الصفحة", "الاسم ورقم الدفع والعلامة المائية", "#/settings") +
        tile("palette", "المظهر", "لون المنصة والوضع الليلي", "#/themes") +
        tile("globe", "الموقع للطلبة", "افتح الصفحة الرئيسية", "index.html") +
        (!E.LIVE ? '<a class="tile" href="#" id="resetDemo"><div class="ico">' + icon("refresh", 19) + "</div><b>استعادة البيانات التجريبية</b><span>يرجّع المحتوى الافتراضي</span></a>" : "") +
        "</div></div>";
      html += '<div class="foot" style="margin-top:24px">أي تعديل بتحفظه هنا بيظهر على الموقع فورًا.</div>';
      view.innerHTML = html;
      view.querySelectorAll("[data-alert]").forEach(function (a) {
        a.onclick = function () {
          if (a.getAttribute("data-alert") === "req") { studentFilter = "req"; location.hash = "#/students"; }
          else { studentFilter = "all"; location.hash = "#/students"; }
          if (location.hash === "#/students") screenStudents();
        };
      });
      var rd = document.getElementById("resetDemo");
      if (rd) rd.onclick = function (e) {
        e.preventDefault();
        if (!confirm("ترجّع البيانات التجريبية من الأول؟")) return;
        API.resetDemo();
        toast("تم");
        screenHome();
      };
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">حصلت مشكلة: ' + esc(e.message || e) + "</div>";
    });
  }

  /* ---------------- المراحل ---------------- */
  function screenStages() {
    drill({
      title: "المحتوى", sub: "المراحل الدراسية", back: "#/", heading: "المراحل الدراسية", addLabel: "مرحلة",
      load: function () { return API.listStages(); },
      empty: "ابدأ بإضافة مرحلة زي «المرحلة الإعدادية».",
      row: function (s) { return { title: s.name, sub: s.description || "" }; },
      onOpen: function (s) { location.hash = "#/stage/" + s.id; },
      onAdd: function () { editStage(null); },
      onEdit: function (s) { editStage(s); },
      onDelete: function (s) {
        deleteRow("stages", s.id, "المرحلة «" + s.name + "» هتتشال معاها كل الصفوف والوحدات والدروس اللي جواها. متأكد؟", screenStages);
      }
    });
  }
  function editStage(s) {
    modal({
      title: s ? "تعديل المرحلة" : "إضافة مرحلة",
      fields: [
        { key: "name", label: "اسم المرحلة", value: s ? s.name : "", placeholder: "مثال: المرحلة الإعدادية" },
        { key: "description", label: "وصف قصير (اختياري)", type: "textarea", value: s ? s.description : "" }
      ],
      onSubmit: function (v, close) {
        if (!v.name) { toast("اكتب اسم المرحلة"); return; }
        var row = { name: v.name, description: v.description || null };
        var p = s ? API.update("stages", s.id, row)
          : API.listStages().then(function (list) { return API.create("stages", Object.assign({ position: nextPos(list) }, row)); });
        return p.then(function () { close(); toast(s ? "تم التعديل" : "تمت الإضافة"); screenStages(); });
      }
    });
  }

  /* ---------------- الصفوف ---------------- */
  function screenStage(stageId) {
    API.getStage(stageId).then(function (stage) {
      if (!stage) { location.hash = "#/stages"; return; }
      drill({
        title: stage.name, sub: "الصفوف", back: "#/stages", heading: "الصفوف", addLabel: "صف",
        load: function () { return API.listGrades(stageId); },
        empty: "ضيف الصفوف اللي بتدرّسها في المرحلة دي.",
        row: function (g) { return { title: g.name }; },
        onOpen: function (g) { location.hash = "#/grade/" + g.id; },
        onAdd: function () { editGrade(null, stageId); },
        onEdit: function (g) { editGrade(g, stageId); },
        onDelete: function (g) {
          deleteRow("grades", g.id, "الصف «" + g.name + "» هيتشال معاه كل الوحدات والدروس. متأكد؟", function () { screenStage(stageId); });
        }
      });
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">' + esc(e.message || e) + "</div>";
    });
  }
  function editGrade(g, stageId) {
    modal({
      title: g ? "تعديل الصف" : "إضافة صف",
      fields: [{ key: "name", label: "اسم الصف", value: g ? g.name : "", placeholder: "مثال: الصف الأول الإعدادي" }],
      onSubmit: function (v, close) {
        if (!v.name) { toast("اكتب اسم الصف"); return; }
        var p = g ? API.update("grades", g.id, { name: v.name })
          : API.listGrades(stageId).then(function (list) {
            return API.create("grades", { stage_id: stageId, name: v.name, position: nextPos(list) });
          });
        return p.then(function () { close(); toast("تم"); screenStage(stageId); });
      }
    });
  }

  /* ---------------- الوحدات (مقسّمة على الفصل الدراسي) ---------------- */
  /* الفصل المختار في شاشة الصف — «الكل» افتراضيًا للمدرس */
  var GT = {};

  function termChipsHtml(gradeId, units) {
    var terms = E.termsIn(units);
    if (terms.length < 2) return "";
    var cur = GT[gradeId] || "all";
    function chip(k, label, n) {
      return '<button type="button" class="chip' + (cur === k ? " on" : "") + '" data-tchip="' + k + '">' +
        esc(label) + " (" + n + ")</button>";
    }
    return '<div class="chips" style="flex-wrap:wrap;overflow:visible;padding:16px 16px 2px">' +
      chip("all", "كل الفصول", units.length) +
      terms.map(function (k) { return chip(k, E.termShort(k), E.termCount(units, k)); }).join("") + "</div>";
  }

  function screenGrade(gradeId) {
    API.getGrade(gradeId).then(function (grade) {
      if (!grade) { location.hash = "#/stages"; return; }
      drill({
        title: grade.name, sub: "الوحدات", back: "#/stage/" + grade.stage_id, heading: "الوحدات", addLabel: "وحدة",
        load: function () { return API.listUnits(gradeId); },
        empty: "ضيف أول وحدة في الصف ده.",
        emptyFiltered: "مفيش وحدات في الفصل ده لسه — اضغط «+ وحدة» وهتتضاف في نفس الفصل المختار.",
        head: function (units) { return termChipsHtml(gradeId, units); },
        filter: function (u) {
          var cur = GT[gradeId] || "all";
          return cur === "all" || E.termOf(u) === cur;
        },
        row: function (u) {
          return {
            title: u.title, sub: u.description || "",
            badge: '<span class="pill">' + esc(E.termShort(u.term)) + "</span>" +
              (u.is_published === false ? '<span class="pill warn">مخفي</span>' : "")
          };
        },
        onOpen: function (u) { location.hash = "#/unit/" + u.id; },
        footer: '<div class="section" style="margin-top:16px"><div class="list">' +
          '<a class="row" href="#/grade/' + gradeId + '/materials" style="text-decoration:none;color:inherit">' +
          '<div class="ico">' + icon("upload", 17) + "</div>" +
          '<div class="body"><b>مذكرات وامتحانات الصف</b><span>شرح · مراجعة · أسئلة · امتحانات — تظهر لكل طلبة الصف</span></div>' +
          '<div class="arrow">' + icon("next", 18) + "</div></a></div></div>",
        onAdd: function () { editUnit(null, gradeId); },
        onEdit: function (u) { editUnit(u, gradeId); },
        onDelete: function (u) {
          deleteRow("units", u.id, "الوحدة «" + u.title + "» هتتشال معاها كل دروسها. متأكد؟", function () { screenGrade(gradeId); });
        },
        after: function () {
          view.querySelectorAll("[data-tchip]").forEach(function (b) {
            b.onclick = function () { GT[gradeId] = b.getAttribute("data-tchip"); screenGrade(gradeId); };
          });
        }
      });
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">' + esc(e.message || e) + "</div>";
    });
  }
  function editUnit(u, gradeId) {
    var defTerm = u ? E.termOf(u)
      : ((GT[gradeId] && GT[gradeId] !== "all") ? GT[gradeId] : "term1");
    modal({
      title: u ? "تعديل الوحدة" : "إضافة وحدة",
      fields: [
        { key: "title", label: "عنوان الوحدة", value: u ? u.title : "", placeholder: "مثال: الوحدة الأولى: المادة وتركيبها" },
        { key: "description", label: "وصف قصير (اختياري)", type: "textarea", value: u ? u.description : "" },
        { key: "term", label: "الفصل الدراسي", type: "select", value: defTerm,
          options: E.TERMS.map(function (t) { return { v: t.key, t: t.label }; }),
          hint: "الوحدات بتظهر للطالب فصل واحد في المرة." },
        { key: "published", label: "ظاهرة للطلبة", type: "checkbox", value: u ? u.is_published !== false : true }
      ],
      onSubmit: function (v, close) {
        if (!v.title) { toast("اكتب عنوان الوحدة"); return; }
        var row = { title: v.title, description: v.description || null, is_published: !!v.published, term: E.termKey(v.term) };
        var p = u ? API.update("units", u.id, row)
          : API.listUnits(gradeId).then(function (list) { return API.create("units", Object.assign({ grade_id: gradeId, position: nextPos(list) }, row)); });
        return p.then(function () { close(); toast("تم"); screenGrade(gradeId); });
      }
    });
  }

  /* ---------------- الدروس ---------------- */
  function screenUnit(unitId) {
    view.innerHTML = loadingHtml();
    API.getUnit(unitId).then(function (unit) {
      if (!unit) { location.hash = "#/stages"; return null; }
      /* اسم الصف لازم قبل أي توليد: الموديل بيكتب عليه، وقبل كده كان
         التوليد من اللوحة بيبعت صف فاضي فيكتب «المرحلة الابتدائية». */
      return API.getGrade(unit.grade_id).catch(function () { return null; }).then(function (grade) {
        return { unit: unit, grade: grade || { id: unit.grade_id, name: "" } };
      });
    }).then(function (ctx) {
      if (!ctx) return;
      var unit = ctx.unit, grade = ctx.grade;
      var owner = { kind: "unit", id: unit.id, title: unit.title, gradeId: grade.id, gradeName: grade.name || "" };
      drill({
        title: unit.title, sub: "الدروس", back: "#/grade/" + unit.grade_id, heading: "دروس الوحدة", addLabel: "درس",
        load: function () { return API.listLessons(unitId); },
        empty: "ضيف أول درس في الوحدة دي.",
        row: function (l, i) {
          var src = l.video_source === "upload" && l.video_path ? "فيديو مرفوع"
            : (l.youtube_url ? "فيديو يوتيوب" : "من غير فيديو");
          return { title: (i + 1) + ". " + l.title, sub: src, badge: l.is_published === false ? '<span class="pill warn">مخفي</span>' : "" };
        },
        onOpen: function (l) { location.hash = "#/lesson/" + l.id; },
        onAdd: function () { addLesson(unitId); },
        onEdit: function (l) { location.hash = "#/lesson/" + l.id; },
        onDelete: function (l) {
          deleteRow("lessons", l.id, "الدرس «" + l.title + "» هيتشال معاه ملفاته وامتحانه. متأكد؟", function () { screenUnit(unitId); });
        },
        footer: '<div class="section" style="margin-top:20px">' +
          '<div class="sec-head"><h2>امتحانات الوحدة</h2>' +
            '<button class="btn btn-accent btn-sm" id="uNewExam">+ امتحان فاضي</button></div>' +
          '<p class="small muted" style="margin-bottom:10px;line-height:1.9">الامتحانات دي على دروس الوحدة كلها، والطالب بيشوفها في صفحة الوحدة زي امتحانات الدرس في صفحة الدرس. ' +
            'التوليد من نص الدروس (مقالي واختياري وصح/غلط)، وأسئلة الرسم بتتاخد من صفحات مذكرة PDF مرفوعة على الوحدة.</p>' +
          '<div id="unitExamBox"><div class="small muted">جاري التحميل…</div></div>' +
          '<div class="sec-head" style="padding:18px 0 10px"><h2>مذكرات كمصدر</h2></div>' +
          '<div id="unitSrcBox"><div class="small muted">جاري التحميل…</div></div></div>',
        after: function (items) {
          renderUnitExams(unit, items || [], owner);
          sourcesPanel(Object.assign({}, owner, {
            afterUnit: function () { renderUnitExams(unit, items || [], owner); }
          }), "unitSrcBox");
        }
      });
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">' + esc(e.message || e) + "</div>";
    });
  }

  /* ---------------- امتحانات الوحدة: عرض وتحرير ----------------
     نفس محرر السؤال بتاع الدرس بالظبط، فالمقالي والرسم بيتضافوا هنا كمان. */
  function renderUnitExams(unit, lessons, owner) {
    owner = owner || { kind: "unit", id: unit.id, title: unit.title, gradeId: unit.grade_id, gradeName: "" };
    var box = document.getElementById("unitExamBox");
    if (!box) return;
    API.listUnitQuizzes(unit.id).then(function (list) {
      var exams = list || [];
      var html = "";
      if (!exams.length) html += '<div class="empty" style="padding:18px">مفيش امتحانات على الوحدة دي بعد.</div>';
      exams.forEach(function (z, zi) {
        html += '<div class="quiz-card" style="margin:0 0 10px">' +
          "<h3>" + icon("quiz", 19) + " " + esc(z.title || "امتحان الوحدة") + "</h3>" +
          '<p id="uqc-' + zi + '">جاري تحميل الأسئلة…</p>' +
          '<div style="display:flex;gap:6px;align-items:center">' +
            '<button class="mini" data-uqtitle="' + zi + '" aria-label="تعديل العنوان">' + icon("pen", 15) + "</button>" +
            '<button class="mini danger" data-uqdrop="' + zi + '" aria-label="حذف الامتحان">' + icon("trash", 15) + "</button>" +
            '<button class="mini" data-uqadd="' + zi + '" style="margin-inline-start:auto;white-space:nowrap">' + icon("plus", 15) + " سؤال</button>" +
          "</div>" +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">' +
            '<button class="mini-btn" data-uset="' + zi + '">' + icon("gear", 13) + " إعدادات</button>" +
            '<button class="mini-btn" data-urep="' + zi + '">' + icon("chart", 13) + " تقرير الأسئلة</button>" +
            '<button class="mini-btn" data-uprint="' + zi + '">' + icon("quiz", 13) + " طباعة + نموذج إجابة</button>" +
          "</div></div>" +
          '<div class="list" id="uqr-' + zi + '" style="margin-bottom:14px"></div>';
      });
      html += '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button class="mini-btn" id="uGen">' + icon("quiz", 14) + " توليد امتحانات الوحدة من نص دروسها</button></div>" +
        '<div class="small muted" id="uGenProg" style="margin-top:6px"></div>';
      box.innerHTML = html;

      var nu = document.getElementById("uNewExam");
      if (nu) nu.onclick = function () {
        API.listUnitQuizzes(unit.id).then(function (rows) {
          var n = (rows || []).length;
          return API.create("quizzes", {
            unit_id: unit.id,
            title: "امتحان الوحدة " + (n + 1) + " — " + unit.title,
            is_published: true
          });
        }).then(function () { toast("تم إنشاء الامتحان"); renderUnitExams(unit, lessons, owner); })
          .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
      };

      var gen = document.getElementById("uGen");
      if (gen) gen.onclick = function () {
        if (!window.EDU_BOOK || !window.EDU_BOOK.unitExamsFor) { toast("ملف book.js مش محمّل"); return; }
        /* المذكرة اللي أسئلة الرسم بتتاخد من صفحاتها (لو فيه مذكرة على الوحدة) */
        API.listSources({ kind: "unit", id: unit.id }).then(function (list) {
          var pdfs = (list || []).filter(function (x) { return x && x.storage_path; });
          modal({
            title: "توليد امتحانات الوحدة",
            fields: [
              { key: "count", label: "عدد الامتحانات", value: "2", hint: "كل امتحان بيتحفظ لوحده على الوحدة." },
              { key: "questions", label: "أسئلة لكل امتحان", value: "20" },
              { key: "essay", label: "أسئلة مقالية", value: "4" },
              { key: "diagram", label: "أسئلة رسم", value: pdfs.length ? "2" : "0",
                hint: pdfs.length
                  ? "بتتولد من صفحات المذكرة المرفوعة على الوحدة (اخترها تحت)."
                  : "محتاجة مذكرة PDF مرفوعة على الوحدة الأول — ارفعها من «مذكرات كمصدر» تحت." },
              { key: "memo", label: "مذكرة أسئلة الرسم", type: "select", value: pdfs.length ? pdfs[0].id : "",
                options: pdfs.length
                  ? pdfs.map(function (x) { return { v: x.id, t: x.title || "مذكرة" }; })
                  : [{ v: "", t: "— مفيش مذكرة مرفوعة —" }] }
            ],
            submit: "ولّد",
            onSubmit: function (v, close) {
              close();
              var pick = pdfs.filter(function (x) { return x.id === v.memo; })[0] || null;
              var prog = document.getElementById("uGenProg");
              gen.disabled = true;
              gen.textContent = "بنكتب الامتحانات…";
              window.EDU_BOOK.unitExamsFor(unit.title, lessons, {
                unitId: unit.id,
                gradeId: owner.gradeId || unit.grade_id || null,
                gradeName: owner.gradeName || "",
                count: Math.max(1, Math.min(4, Number(v.count) || 2)),
                questions: Math.max(16, Math.min(25, Number(v.questions) || 20)),
                essay: Math.max(0, Math.min(8, Number(v.essay) || 0)),
                diagram: Math.max(0, Math.min(4, Number(v.diagram) || 0)),
                sourcePath: pick ? pick.storage_path : "",
                onProgress: function (h) { if (prog) prog.textContent = h; },
                after: function () { renderUnitExams(unit, lessons, owner); }
              }).then(function () {
                gen.disabled = false;
                gen.textContent = "توليد امتحانات الوحدة من نص دروسها";
                if (prog) prog.textContent = "";
              }).catch(function (e) {
                gen.disabled = false;
                gen.textContent = "توليد امتحانات الوحدة من نص دروسها";
                if (prog) prog.textContent = "";
                toast("مشكلة: " + errMsg(e));
              });
            }
          });
        }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
      };

      exams.forEach(function (z, zi) {
        var addBtn = box.querySelector('[data-uqadd="' + zi + '"]');
        if (addBtn) addBtn.onclick = function () { openQuestionEditor(z.id, null, function () { renderUnitExams(unit, lessons, owner); }); };
        var setBtn = box.querySelector('[data-uset="' + zi + '"]');
        if (setBtn) setBtn.onclick = function () { quizSettingsModal(z, function () { renderUnitExams(unit, lessons, owner); }); };
        var repBtn = box.querySelector('[data-urep="' + zi + '"]');
        if (repBtn) repBtn.onclick = function () { quizReportModal(z); };
        var prBtn = box.querySelector('[data-uprint="' + zi + '"]');
        if (prBtn) prBtn.onclick = function () { printSavedQuiz(z); };
        var titleBtn = box.querySelector('[data-uqtitle="' + zi + '"]');
        if (titleBtn) titleBtn.onclick = function () {
          modal({
            title: "عنوان امتحان الوحدة",
            fields: [{ key: "title", label: "العنوان", value: z.title || "" }],
            onSubmit: function (v, close) {
              return API.update("quizzes", z.id, { title: v.title || "امتحان الوحدة" })
                .then(function () { close(); renderUnitExams(unit, lessons, owner); });
            }
          });
        };
        var dropBtn = box.querySelector('[data-uqdrop="' + zi + '"]');
        if (dropBtn) dropBtn.onclick = function () {
          if (!confirm("تحذف الامتحان «" + (z.title || "") + "» بكل أسئلته؟")) return;
          API.remove("quizzes", z.id).then(function () { toast("تم الحذف"); renderUnitExams(unit, lessons, owner); })
            .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
        API.getQuestions(z.id).then(function (questions) {
          var cnt = document.getElementById("uqc-" + zi);
          var qbox = document.getElementById("uqr-" + zi);
          if (!qbox) return;
          if (cnt) cnt.textContent = quizMetaLine(questions);
          var list = "";
          (questions || []).forEach(function (q, i) {
            list += '<div class="q-row"><div class="n">' + (i + 1) + "</div>" +
              '<div class="body"><b>' + esc(q.question_text) + "</b><span>" + esc(qMetaLine(q)) + "</span></div>" +
              '<button class="mini" data-uqedit="' + i + '" aria-label="تعديل">' + icon("pen", 15) + "</button>" +
              '<button class="mini danger" data-uqdel="' + i + '" aria-label="حذف">' + icon("trash", 15) + "</button></div>";
          });
          qbox.innerHTML = list;
          qbox.querySelectorAll("[data-uqedit]").forEach(function (el) {
            el.onclick = function () {
              openQuestionEditor(z.id, questions[+el.getAttribute("data-uqedit")], function () { renderUnitExams(unit, lessons, owner); });
            };
          });
          qbox.querySelectorAll("[data-uqdel]").forEach(function (el) {
            el.onclick = function () {
              var q = questions[+el.getAttribute("data-uqdel")];
              if (!confirm("تحذف السؤال ده؟")) return;
              API.remove("questions", q.id).then(function () { renderUnitExams(unit, lessons, owner); })
                .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
            };
          });
        });
      });
    }).catch(function (e) {
      box.innerHTML = '<div class="error-box">' + esc(errMsg(e)) + "</div>";
    });
  }
  function addLesson(unitId) {
    modal({
      title: "إضافة درس",
      fields: [{ key: "title", label: "عنوان الدرس", value: "", placeholder: "مثال: المادة وخواصها" }],
      onSubmit: function (v, close) {
        if (!v.title) { toast("اكتب عنوان الدرس"); return; }
        return API.listLessons(unitId).then(function (list) {
          return API.create("lessons", {
            unit_id: unitId, title: v.title, description: null,
            video_source: "youtube", youtube_url: null, video_path: null,
            is_published: true, position: nextPos(list)
          });
        }).then(function (row) {
          close();
          toast("تمت الإضافة — كمّل بيانات الدرس");
          location.hash = "#/lesson/" + row.id;
        });
      }
    });
  }

  /* ---------------- الواجب ----------------
     واجب بموعد على الدرس (أو الوحدة): امتحان محفوظ أو ملف، والطالب بيشوفه
     في صفحة الدرس وفي «الواجب» مع الموعد. */
  function parseDue(v) {
    var t = String(v || "").trim();
    var m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]+(\d{1,2}):(\d{2}))?$/);
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]),
      m[4] ? Number(m[4]) : 20, m[5] ? Number(m[5]) : 0, 0, 0);
    if (isNaN(d.getTime())) return null;
    return d;
  }

  function dueLabel(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    var late = d.getTime() < Date.now();
    return d.toLocaleString("ar-EG", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }) + (late ? " (فات)" : "");
  }

  function addHomeworkModal(owner, quizzes, files, after) {
    var quizOpts = (quizzes || []).map(function (z) { return { v: z.id, t: z.title || "امتحان" }; });
    var fileOpts = (files || []).map(function (f) { return { v: f.id, t: f.title || "ملف" }; });
    var today = new Date();
    var def = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" +
      String(today.getDate()).padStart(2, "0") + " 20:00";
    modal({
      title: "واجب جديد",
      fields: [
        { key: "title", label: "اسم الواجب", value: "", placeholder: "مثال: حل تدريبات الدرس" },
        { key: "kind", label: "النوع", type: "select", value: "quiz",
          options: [{ v: "quiz", t: "امتحان على المنصة" }, { v: "file", t: "ملف مرفوع" }] },
        { key: "target", label: "الامتحان أو الملف", type: "select", value: quizOpts.length ? quizOpts[0].v : "",
          options: (quizOpts.length ? quizOpts : [{ v: "", t: "— مفيش امتحانات على الدرس —" }])
            .concat(fileOpts.length ? fileOpts : []) },
        { key: "due", label: "آخر ميعاد للتسليم", value: def,
          hint: "بالصيغة YYYY-MM-DD HH:MM — مثال: 2027-01-10 20:00" },
        { key: "note", label: "ملاحظة للطالب (اختياري)", value: "" }
      ],
      submit: "حفظ",
      onSubmit: function (v, close) {
        if (!v.title) { toast("اكتب اسم الواجب"); return; }
        var due = parseDue(v.due);
        if (!due) { toast("الميعاد مش مفهوم — اكتبه زي 2027-01-10 20:00"); return; }
        var row = {
          title: v.title, kind: v.kind === "file" ? "file" : "quiz",
          due_at: due.toISOString(), note: v.note || null, is_published: true
        };
        if (owner.kind === "unit") row.unit_id = owner.id;
        else row.lesson_id = owner.id;
        if (v.target) {
          if (row.kind === "quiz") row.quiz_id = v.target;
          else row.file_id = v.target;
        }
        return API.saveHomework(row).then(function () {
          close();
          toast("اتضاف الواجب");
          if (after) after();
        }).catch(function (e) {
          var m = String((e && e.message) || "") + " " + String((e && e.data && e.data.message) || "");
          toast(/PGRST204|schema cache|relation|does not exist/i.test(m)
            ? "جدول الواجب لسه مش موجود — شغّل ملف supabase/upgrade-stage2.sql في Supabase"
            : ("مشكلة: " + errMsg(e)));
        });
      }
    });
  }

  function homeworkBoxHtml(rows) {
    if (!rows || !rows.length) return '<div class="empty" style="padding:16px">مفيش واجب على الدرس ده.</div>';
    var html = '<div class="list">';
    rows.forEach(function (h, i) {
      var late = h.due_at && new Date(h.due_at).getTime() < Date.now();
      html += '<div class="file-row"><div class="ico" style="background:var(--brand-soft);color:var(--brand-ink)">' +
        icon(h.kind === "file" ? "upload" : "quiz", 15) + "</div>" +
        '<div class="body"><b>' + esc(h.title || "واجب") + "</b><span>" +
        (h.kind === "quiz" ? "امتحان" : "ملف") + " · التسليم " + esc(dueLabel(h.due_at)) +
        (late ? ' · <i class="pill warn">فات</i>' : "") +
        (h.is_published === false ? " · مخفي" : "") + "</span></div>" +
        '<button class="mini danger" data-hwdel="' + i + '" aria-label="حذف">' + icon("trash", 15) + "</button></div>";
    });
    html += "</div>";
    return html;
  }

  /* ---------------- أدوات الامتحان: إعدادات · تقرير · طباعة ----------------
     نفس الأدوات بتظهر في امتحانات الدرس وامتحانات الوحدة. */
  function quizSettingsModal(z, after) {
    modal({
      title: "إعدادات الامتحان",
      fields: [
        { key: "time_limit", label: "الوقت بالدقايق (فاضي = من غير وقت)", value: z.time_limit != null ? String(z.time_limit) : "", type: "tel" },
        { key: "max_attempts", label: "عدد المحاولات (فاضي = مفتوح)", value: z.max_attempts != null ? String(z.max_attempts) : "", type: "tel" },
        { key: "pass_mark", label: "نسبة النجاح % (فاضي = مفيش نجاح/رسوب)", value: z.pass_mark != null ? String(z.pass_mark) : "", type: "tel" }
      ],
      submit: "حفظ",
      onSubmit: function (v, close) {
        function num(key, lo, hi) {
          var raw = String(v[key] || "").trim();
          if (!raw) return null;
          var n = parseInt(raw, 10);
          if (!isFinite(n)) return null;
          return Math.min(Math.max(n, lo), hi);
        }
        var row = {
          time_limit: num("time_limit", 1, 300),
          max_attempts: num("max_attempts", 1, 20),
          pass_mark: num("pass_mark", 1, 100)
        };
        return API.update("quizzes", z.id, row).then(function () {
          close();
          toast("اتحفظت إعدادات الامتحان");
          if (after) after();
        }).catch(function (e) {
          var m = String((e && e.message) || "") + " " + String((e && e.data && e.data.message) || "");
          toast(/PGRST204|schema cache|column/i.test(m)
            ? "الأعمدة الجديدة لسه مش موجودة — شغّل ملف supabase/upgrade-stage2.sql في Supabase"
            : ("مشكلة: " + errMsg(e)));
        });
      }
    });
  }

  /* سؤال بسؤال: نسبة اللي جاوبوه صح، من تفصيل answers/grade في المحاولات */
  function quizReportModal(z) {
    Promise.all([API.getQuestions(z.id), API.attemptsForQuiz(z.id).catch(function () { return []; })]).then(function (r) {
      var questions = r[0] || [], attempts = r[1] || [];
      var stat = {};
      questions.forEach(function (q) {
        stat[q.id] = { answered: 0, correct: 0, points: 0, tries: 0, given: {} };
      });
      attempts.forEach(function (a) {
        var details = (a.grade && a.grade.details) || [];
        var answers = a.answers || {};
        details.forEach(function (d) {
          var st = stat[d.question_id];
          if (!st) return;
          st.tries++;
          var given = answers[d.question_id];
          var has = given != null && String(given).trim() !== "" && !(Array.isArray(given) && !given.filter(Boolean).length);
          if (has) st.answered++;
          var pts = Number(d.points);
          if (isFinite(pts)) st.points += pts;
          if (pts >= 1) st.correct++;
          if (has) {
            var k = Array.isArray(given) ? given.join(" | ") : String(given);
            st.given[k] = (st.given[k] || 0) + 1;
          }
        });
      });
      var rows = questions.map(function (q, i) {
        var st = stat[q.id] || { answered: 0, correct: 0, points: 0, tries: attempts.length, given: {} };
        var tries = st.tries || attempts.length || 0;
        var pct = tries ? Math.round(st.correct / tries * 100) : 0;
        return { q: q, i: i, tries: tries, answered: st.answered, correct: st.correct, pct: pct, given: st.given };
      });
      var hardest = rows.slice().sort(function (a, b) { return a.pct - b.pct; }).slice(0, 3).filter(function (x) { return x.tries > 0; });
      var html = '<div class="small muted" style="margin-bottom:10px">' +
        (attempts.length ? attempts.length + " محاولة على الامتحان ده" : "مفيش محاولات على الامتحان ده لسه") +
        (hardest.length ? " · أصعب " + (hardest.length === 1 ? "سؤال" : hardest.length + " أسئلة"): "") + "</div>";
      if (hardest.length) {
        html += '<div class="small" style="margin-bottom:10px;line-height:1.9">' +
          hardest.map(function (h) { return "• سؤال " + (h.i + 1) + ": " + h.pct + "% صح"; }).join("<br>") + "</div>";
      }
      html += '<div style="max-height:56vh;overflow:auto">';
      rows.forEach(function (r) {
        var col = r.pct >= 70 ? "var(--ok)" : r.pct >= 40 ? "var(--accent)" : "var(--danger)";
        var top = Object.keys(r.given).sort(function (a, b) { return r.given[b] - r.given[a]; }).slice(0, 2);
        html += '<div class="qstat"><div class="qstat-h"><span class="n">سؤال ' + (r.i + 1) + "</span><span>" +
          esc(String(r.q.question_text || "").slice(0, 90)) + "</span></div>" +
          '<div class="qstat-bar"><i style="width:' + r.pct + "%;background:" + col + '"></i></div>' +
          '<div class="qstat-m">' + r.correct + " صح من " + r.tries + " (" + r.pct + "%)" +
          (top.length ? " · أكتر إجابة: " + esc(top.join(" / ")).slice(0, 80) : "") + "</div></div>";
      });
      html += "</div>";
      var back = document.createElement("div");
      back.className = "modal-backdrop";
      back.innerHTML = '<div class="modal" style="max-width:700px"><h3>تقرير الأسئلة — ' + esc(z.title || "امتحان") + "</h3>" +
        html + '<div class="form-actions"><button class="btn btn-primary" id="qRepClose">تمام</button></div></div>';
      document.body.appendChild(back);
      back.querySelector("#qRepClose").onclick = function () { back.remove(); };
      back.addEventListener("click", function (e) { if (e.target === back) back.remove(); });
    }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
  }

  /* طباعة امتحان محفوظ: ورقة الامتحان + نموذج الإجابة */
  function printSavedQuiz(z) {
    API.getQuestions(z.id).then(function (qs) {
      var questions = (qs || []).map(function (q) {
        var kind = q.kind || "mcq";
        var opts = Array.isArray(q.options) ? q.options : [];
        var text = String(q.question_text || "");
        if (kind === "diagram") {
          var reqs = Array.isArray(q.requirements) ? q.requirements : [];
          text += "\n" + reqs.map(function (r, i) { return "(" + (i + 1) + ") " + String((r && r.prompt) || ""); }).join("\n");
        }
        return {
          text: text,
          type: kind === "tf" ? "truefalse" : (kind === "mcq" ? "mcq" : "essay"),
          options: kind === "mcq" ? opts : (kind === "tf" ? ["صح", "غلط"] : []),
          answer: kind === "mcq" ? (opts[q.correct_index] || "") : (kind === "tf" ? (opts[q.correct_index] || (q.correct_index === 0 ? "صح" : "غلط")) : (q.model_answer || "")),
          points: 1
        };
      });
      if (!questions.length) { toast("الامتحان مفيهوش أسئلة"); return; }
      var exam = { title: z.title || "امتحان", questions: questions, instructions: "" };
      AIPRINT.open(AIPRINT.exam(exam, printCtx(), false));
      setTimeout(function () {
        if (confirm("تحب تطبع نموذج الإجابة كمان؟")) AIPRINT.open(AIPRINT.exam(exam, printCtx(), true));
      }, 600);
    }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
  }

  /* ---------------- مذكرة شرح من نص الدرس ----------------
     المدرس بيدوس زرار واحد، والمنصة بتكتب المذكرة من نص الدرس اللي متسجل
     (نفس نص الاستيراد) — من غير ما يرفع الكتاب تاني. المذكرة بتتحفظ على
     الدرس بنفس صيغة EDU_MEMO اللي الطالب بيشوفها. */
  /* «٦٠٠ حرف» أو «١٢ ألف حرف» — من غير أصفار مضللة */
  function kchars(n) {
    var v = Number(n) || 0;
    if (v < 1000) return v + " حرف";
    var k = Math.round(v / 100) / 10;
    return String(k).replace(/\.0$/, "") + " ألف حرف";
  }

  function renderLessonMemo(l, gradeName) {
    var box = document.getElementById("memoBox");
    if (!box) return;
    var bodyLen = String(l.body || "").replace(/\s+/g, " ").trim().length;
    var hasMemo = String(l.memo || "").trim().length > 0;
    var html = '<div class="form-card">';
    html += '<div class="small muted" style="line-height:1.9;margin-bottom:8px">' +
      (bodyLen >= 200
        ? "المنصة هتكتب المذكرة من نص الدرس المتسجل (" + kchars(bodyLen) + ")."
        : "الدرس ده مالوش نص في المنصة لسه — استورد الكتاب من شاشة الاستيراد الأول، أو اكتب المذكرة من تبويب «مذكرة شرح» في المساعد.") +
      (hasMemo ? " · فيه مذكرة محفوظة للدرس دلوقتي (" + kchars(String(l.memo).length) + ")." : "") +
      "</div>";
    html += '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
      '<button class="mini-btn" id="lMemoGen"' + (bodyLen >= 200 ? "" : " disabled") + ">" +
        icon("pen", 14) + (hasMemo ? " اكتب مذكرة تانية" : " اعمل مذكرة شرح") + "</button>" +
      (hasMemo ? '<button class="mini-btn" id="lMemoShow">' + icon("eye", 14) + " اعرض المذكرة</button>" +
                 '<button class="mini danger" id="lMemoDrop" aria-label="مسح المذكرة">' + icon("trash", 14) + "</button>" : "") +
      "</div>";
    html += '<div class="small muted" id="lMemoProg" style="margin-top:6px"></div>';
    html += "</div>";
    box.innerHTML = html;

    var gen = document.getElementById("lMemoGen");
    if (gen) gen.onclick = function () {
      if (!window.EDU_BOOK || !window.EDU_BOOK.memoForLesson) { toast("ملف book.js مش محمّل"); return; }
      var prog = document.getElementById("lMemoProg");
      gen.disabled = true;
      gen.textContent = "بنكتب المذكرة…";
      if (prog) prog.textContent = "الكتابة بتاخد من نص دقيقة لدقيقتين حسب طول الدرس…";
      window.EDU_BOOK.memoForLesson({ title: l.title, body: l.body, gradeName: gradeName })
        .then(function (res) {
          if (prog) prog.textContent = "";
          showGeneratedMemo(l, res);
          gen.disabled = false;
          gen.textContent = "اعمل مذكرة شرح";
        })
        .catch(function (e) {
          gen.disabled = false;
          gen.textContent = "اعمل مذكرة شرح";
          if (prog) prog.textContent = "";
          toast("مشكلة: " + errMsg(e));
        });
    };
    var show = document.getElementById("lMemoShow");
    if (show) show.onclick = function () { showSavedMemo(l); };
    var drop = document.getElementById("lMemoDrop");
    if (drop) drop.onclick = function () {
      if (!confirm("تمسح مذكرة الدرس؟ الطالب مش هيشوفها تاني.")) return;
      API.update("lessons", l.id, { memo: "" }).then(function () {
        toast("اتمسحت");
        screenLesson(l.id);
      }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
    };
  }

  /* معاينة المذكرة قبل الحفظ: المدرس يشوفها ويحفظها أو يلغي */
  function showGeneratedMemo(l, res) {
    var text = String(res && res.memo || "");
    var back = document.createElement("div");
    back.className = "modal-backdrop";
    back.innerHTML = '<div class="modal" style="max-width:760px"><h3>مذكرة: ' + esc(l.title) + "</h3>" +
      '<div class="small muted" style="margin-bottom:8px">' + kchars(text.length) +
      (res && res.cut_chars ? ' · <b style="color:#b45309">نص الدرس أطول من الحد، الشرح اتكتب من ' +
        kchars(res.text_chars - res.cut_chars) + " من " + kchars(res.text_chars) + "</b>" : "") +
      "</div>" +
      '<div class="memo-preview" style="max-height:52vh;overflow:auto;white-space:normal;background:var(--card-2);border:1px solid var(--line);border-radius:12px;padding:12px">' +
      (window.EDU_MEMO ? window.EDU_MEMO.html(text, { title: l.title, meta: "" }) : esc(text).replace(/\n/g, "<br>")) +
      "</div>" +
      '<div class="form-actions" style="margin-top:10px">' +
        '<button class="btn btn-ghost" id="memoCancel">إلغاء</button>' +
        '<button class="btn btn-primary" id="memoSave" style="flex:1">احفظ المذكرة على الدرس</button>' +
      "</div></div>";
    document.body.appendChild(back);
    if (window.EDU_MEMO) window.EDU_MEMO.hydrate(back);
    var close = function () { back.remove(); };
    back.querySelector("#memoCancel").onclick = close;
    back.addEventListener("click", function (e) { if (e.target === back) close(); });
    back.querySelector("#memoSave").onclick = function () {
      var btn = this;
      btn.disabled = true;
      btn.textContent = "بنحفظ…";
      API.update("lessons", l.id, { memo: text }).then(function () {
        close();
        toast("المذكرة اتحفظت على الدرس — الطالب هيشوفها في صفحة الدرس");
        screenLesson(l.id);
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "احفظ المذكرة على الدرس";
        toast("مشكلة: " + errMsg(e));
      });
    };
  }

  function showSavedMemo(l) {
    var text = String(l.memo || "");
    var back = document.createElement("div");
    back.className = "modal-backdrop";
    back.innerHTML = '<div class="modal" style="max-width:760px"><h3>مذكرة: ' + esc(l.title) + "</h3>" +
      '<div class="memo-preview" style="max-height:56vh;overflow:auto;white-space:normal;background:var(--card-2);border:1px solid var(--line);border-radius:12px;padding:12px">' +
      (window.EDU_MEMO ? window.EDU_MEMO.html(text, { title: l.title, meta: "" }) : esc(text).replace(/\n/g, "<br>")) +
      "</div>" +
      '<div class="form-actions"><button class="btn btn-primary" id="memoOk">تمام</button></div></div>';
    document.body.appendChild(back);
    if (window.EDU_MEMO) window.EDU_MEMO.hydrate(back);
    back.querySelector("#memoOk").onclick = function () { back.remove(); };
    back.addEventListener("click", function (e) { if (e.target === back) back.remove(); });
  }

  /* ---------------- محرر الدرس ---------------- */
  function screenLesson(lessonId) {
    view.innerHTML = loadingHtml();
    Promise.all([API.getLessonFull(lessonId), API.listFiles(lessonId), API.listQuizzes(lessonId)]).then(function (r) {
      var ctx = r[0] || {};
      var l = ctx.lesson, grade = ctx.grade || null, unitRow = ctx.unit || null;
      var files = r[1], quizzes = r[2] || [];
      if (!l) { view.innerHTML = '<div class="error-box">الدرس مش موجود</div>'; return; }
      var gradeId = grade ? grade.id : null;
      var gradeName = grade ? grade.name : "";
      setTop(l.title, "تعديل الدرس", "#/unit/" + l.unit_id);
      var src = l.video_source || "youtube";
      var html = '<div class="section" style="padding-top:16px">';

      /* بيانات الدرس */
      html += '<div class="form-card" style="margin-bottom:16px">' +
        '<div class="field"><label>عنوان الدرس</label><input type="text" id="lTitle" value="' + esc(l.title) + '"></div>' +
        '<div class="field"><label>شرح مختصر</label><textarea id="lDesc" placeholder="سطرين عن الدرس">' + esc(l.description || "") + "</textarea></div>" +
        '<div class="field"><label>الفيديو</label><select id="lSrc">' +
        '<option value="youtube"' + (src === "youtube" ? " selected" : "") + ">رابط يوتيوب</option>" +
        '<option value="upload"' + (src === "upload" ? " selected" : "") + ">فيديو مرفوع</option>" +
        '<option value="none"' + (src === "none" ? " selected" : "") + ">من غير فيديو</option>" +
        "</select></div>" +
        '<div id="ytBox" class="field"' + (src === "youtube" ? "" : ' style="display:none"') + ">" +
        '<label>رابط الفيديو على يوتيوب</label>' +
        '<input type="text" id="lYt" value="' + esc(l.youtube_url || "") + '" placeholder="https://youtu.be/...">' +
        '<div class="hint">الصق أي شكل من رابط يوتيوب وهيتحوّل تلقائي لصفحة تشغيل.</div></div>' +
        '<div id="upBox"' + (src === "upload" ? "" : ' style="display:none"') + ">" +
        '<div class="up-box"><input type="file" id="vidFile" accept="video/mp4,video/webm,video/quicktime">' +
        '<label for="vidFile"><span class="ic">' + icon("video", 22) + "</span>ارفع فيديو من الموبايل</label>" +
        '<div class="hint" style="margin-top:6px">أقصى حجم 50 ميجا · للفيديوهات الطويلة الأفضل يوتيوب</div></div>' +
        (l.video_path ? '<div class="upload-preview">الفيديو الحالي مرفوع ✓</div>' : "") +
        "</div>" +
        '<div class="switch"><input type="checkbox" id="lPub"' + (l.is_published !== false ? " checked" : "") + ">" +
        '<label for="lPub">الدرس ظاهر للطلبة</label></div>' +
        '<button class="btn btn-primary btn-block" id="saveLesson" style="margin-top:14px">حفظ بيانات الدرس</button>' +
        "</div>";

      /* الملفات */
      html += '<div class="sec-head" style="padding:0 0 10px"><h2>ملفات PDF</h2></div>';
      html += '<div class="list" id="fileList">';
      if (!files.length) html += '<div class="empty" style="padding:20px">مفيش ملفات. ارفع مذكرة أو تدريبات.</div>';
      files.forEach(function (f, i) {
        html += '<div class="file-row"><div class="ico">PDF</div><div class="body"><b>' + esc(f.title) + "</b><span>" +
          (f.size_bytes ? E.fmtSize(f.size_bytes) : "ملف") + "</span></div>" +
          '<button class="mini" data-fedit="' + i + '" aria-label="تعديل">' + icon("pen", 15) + "</button>" +
          '<button class="mini danger" data-fdel="' + i + '" aria-label="حذف">' + icon("trash", 15) + "</button></div>";
      });
      html += "</div>";
      html += '<div class="up-box" style="margin-top:10px"><input type="file" id="pdfFile" accept="application/pdf">' +
        '<label for="pdfFile"><span class="ic">' + icon("upload", 22) + "</span>ارفع ملف PDF</label>" +
        '<div class="hint" style="margin-top:6px">أقصى حجم 50 ميجا للملف</div></div>';

      /* مذكرة الشرح: بتتولد من نص الدرس اللي في المنصة، من غير ما يرفع الكتاب تاني */
      html += '<div class="sec-head" style="padding:22px 0 10px"><h2>مذكرة شرح الدرس</h2></div>' +
        '<div id="memoBox"><div class="small muted">جاري التحميل…</div></div>';

      /* مذكرات كمصدر: PDF بيرفعها المدرس وبتتقرا في المتصفح */
      html += '<div class="sec-head" style="padding:22px 0 10px"><h2>مذكرات كمصدر</h2></div>' +
        '<div id="srcBox"><div class="small muted">جاري التحميل…</div></div>';

      /* الامتحانات — الدرس ممكن يكون عليه أكتر من امتحان */
      html += '<div class="sec-head" style="padding:22px 0 10px"><h2>امتحانات الدرس</h2>' +
        '<button class="btn btn-accent btn-sm" id="newQuiz">+ امتحان جديد</button></div>';
      if (!quizzes.length) {
        html += '<div class="empty" style="padding:22px">مفيش امتحانات على الدرس ده.<br><br>' +
          '<button class="btn btn-accent btn-sm" id="newQuiz2">+ أنشئ امتحان</button></div>';
      } else {
        quizzes.forEach(function (z, zi) {
          html += '<div class="list" style="margin-bottom:14px">' +
            '<div class="quiz-card" style="margin:0 0 10px"><h3>' + icon("quiz", 19) + " " + esc(z.title || "امتحان قصير") + "</h3>" +
            '<p id="qc-' + zi + '">جاري تحميل الأسئلة…</p>' +
            '<div style="display:flex;gap:6px;align-items:center">' +
              '<button class="mini" data-qtitle="' + zi + '" aria-label="تعديل العنوان">' + icon("pen", 15) + "</button>" +
              '<button class="mini danger" data-qdrop="' + zi + '" aria-label="حذف الامتحان">' + icon("trash", 15) + "</button>" +
              '<button class="mini" data-qadd="' + zi + '" style="margin-inline-start:auto;white-space:nowrap">' + icon("plus", 15) + " سؤال</button>" +
            "</div>" +
            '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">' +
              '<button class="mini-btn" data-qset="' + zi + '">' + icon("gear", 13) + " إعدادات</button>" +
              '<button class="mini-btn" data-qrep="' + zi + '">' + icon("chart", 13) + " تقرير الأسئلة</button>" +
              '<button class="mini-btn" data-qprint="' + zi + '">' + icon("quiz", 13) + " طباعة + نموذج إجابة</button>" +
            "</div></div>" +
            '<div id="qr-' + zi + '"></div></div>';
        });
      }
      /* الواجب */
      html += '<div class="sec-head" style="padding:22px 0 10px"><h2>واجب الدرس</h2>' +
        '<button class="btn btn-accent btn-sm" id="hwAdd">+ واجب</button></div>' +
        '<div id="hwBox"><div class="small muted">جاري التحميل…</div></div>';

      html += '<div class="foot" style="margin-top:22px">التعديلات بتظهر على الموقع فورًا بعد الحفظ.</div>';
      html += "</div>";
      view.innerHTML = html;

      /* ربط الأحداث */
      var srcSel = document.getElementById("lSrc");
      srcSel.onchange = function () {
        document.getElementById("ytBox").style.display = srcSel.value === "youtube" ? "" : "none";
        document.getElementById("upBox").style.display = srcSel.value === "upload" ? "" : "none";
      };
      document.getElementById("saveLesson").onclick = function () {
        var btn = this;
        btn.disabled = true;
        API.update("lessons", l.id, {
          title: document.getElementById("lTitle").value.trim() || l.title,
          description: document.getElementById("lDesc").value.trim() || null,
          video_source: srcSel.value,
          youtube_url: document.getElementById("lYt").value.trim() || null,
          is_published: document.getElementById("lPub").checked
        }).then(function () {
          toast("تم حفظ الدرس");
          screenLesson(l.id);
        }).catch(function (e) {
          btn.disabled = false;
          toast("مشكلة: " + errMsg(e));
        });
      };

      var vidFile = document.getElementById("vidFile");
      vidFile.onchange = function () {
        var f = vidFile.files && vidFile.files[0];
        if (!f) return;
        if (f.size > 50 * 1024 * 1024) { toast("الملف أكبر من 50 ميجا — ارفعه على يوتيوب"); return; }
        toast("جاري رفع الفيديو…");
        API.upload(f, "videos").then(function (path) {
          return API.update("lessons", l.id, { video_source: "upload", video_path: path });
        }).then(function () {
          toast("تم رفع الفيديو");
          screenLesson(l.id);
        }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
      };

      var pdfFile = document.getElementById("pdfFile");
      pdfFile.onchange = function () {
        var f = pdfFile.files && pdfFile.files[0];
        if (!f) return;
        if (f.size > 50 * 1024 * 1024) { toast("الملف أكبر من 50 ميجا"); return; }
        toast("جاري رفع الملف…");
        API.upload(f, "pdfs").then(function (path) {
          return API.create("lesson_files", {
            lesson_id: l.id,
            title: f.name.replace(/\.pdf$/i, ""),
            storage_path: path,
            size_bytes: f.size,
            position: files.length + 1
          });
        }).then(function () {
          toast("تم رفع الملف");
          screenLesson(l.id);
        }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
      };
      sourcesPanel({ kind: "lesson", id: l.id, gradeId: gradeId, gradeName: gradeName }, "srcBox");
      renderLessonMemo(l, gradeName);

      var hwOwner = { kind: "lesson", id: l.id };
      function paintHomework() {
        var box = document.getElementById("hwBox");
        if (!box) return;
        API.listHomework(hwOwner).then(function (rows) {
          box.innerHTML = homeworkBoxHtml(rows || []);
          box.querySelectorAll("[data-hwdel]").forEach(function (b) {
            b.onclick = function () {
              var h = (rows || [])[+b.getAttribute("data-hwdel")];
              if (!h || !confirm("تحذف الواجب «" + (h.title || "") + "»؟")) return;
              API.deleteHomework(h.id).then(function () { toast("اتمسح"); paintHomework(); })
                .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
            };
          });
        }).catch(function (e) {
          var m = String((e && e.message) || "");
          box.innerHTML = /PGRST204|relation|does not exist/i.test(m)
            ? '<div class="error-box">جدول الواجب لسه مش موجود — شغّل supabase/upgrade-stage2.sql</div>'
            : '<div class="error-box">' + esc(errMsg(e)) + "</div>";
        });
      }
      paintHomework();
      var hwAdd = document.getElementById("hwAdd");
      if (hwAdd) hwAdd.onclick = function () { addHomeworkModal(hwOwner, quizzes, files, paintHomework); };

      view.querySelectorAll("[data-fedit]").forEach(function (el) {
        el.onclick = function () {
          var f = files[+el.getAttribute("data-fedit")];
          modal({
            title: "اسم الملف",
            fields: [{ key: "title", label: "اسم الملف اللي هيظهر للطالب", value: f.title }],
            onSubmit: function (v, close) {
              if (!v.title) { toast("اكتب اسم"); return; }
              return API.update("lesson_files", f.id, { title: v.title })
                .then(function () { close(); screenLesson(l.id); });
            }
          });
        };
      });
      view.querySelectorAll("[data-fdel]").forEach(function (el) {
        el.onclick = function () {
          var f = files[+el.getAttribute("data-fdel")];
          if (!confirm("تحذف الملف «" + f.title + "»؟")) return;
          API.remove("lesson_files", f.id).then(function () {
            return API.deleteStorage(f.storage_path);
          }).then(function () { toast("تم الحذف"); screenLesson(l.id); })
            .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
      });

      function newQuiz() {
        API.listQuizzes(l.id).then(function (list) {
          var n = (list || []).length;
          return API.create("quizzes", {
            lesson_id: l.id,
            title: n ? "امتحان " + (n + 1) + " — " + l.title : "امتحان " + l.title,
            is_published: true
          });
        }).then(function () { toast("تم إنشاء الامتحان"); screenLesson(l.id); })
          .catch(function (e) {
            var msg = String((e && e.message) || "");
            if (/duplicate key|unique constraint|quizzes_lesson_id_key/i.test(msg) || (e && e.data && e.data.code === "23505")) {
              toast("المنصة لسه مسموح لها بامتحان واحد لكل درس — شغّل ملف upgrade-multi-exams.sql في Supabase");
              return;
            }
            toast("مشكلة: " + errMsg(e));
          });
      }
      var nq = document.getElementById("newQuiz");
      if (nq) nq.onclick = newQuiz;
      var nq2 = document.getElementById("newQuiz2");
      if (nq2) nq2.onclick = newQuiz;

      quizzes.forEach(function (z, zi) {
        var addBtn = view.querySelector('[data-qadd="' + zi + '"]');
        if (addBtn) addBtn.onclick = function () { editQuestion(z.id, null, l.id); };
        var setBtn = view.querySelector('[data-qset="' + zi + '"]');
        if (setBtn) setBtn.onclick = function () { quizSettingsModal(z, function () { screenLesson(l.id); }); };
        var repBtn = view.querySelector('[data-qrep="' + zi + '"]');
        if (repBtn) repBtn.onclick = function () { quizReportModal(z); };
        var prBtn = view.querySelector('[data-qprint="' + zi + '"]');
        if (prBtn) prBtn.onclick = function () { printSavedQuiz(z); };
        var titleBtn = view.querySelector('[data-qtitle="' + zi + '"]');
        if (titleBtn) titleBtn.onclick = function () {
          modal({
            title: "عنوان الامتحان",
            fields: [{ key: "title", label: "العنوان", value: z.title || "" }],
            onSubmit: function (v, close) {
              return API.update("quizzes", z.id, { title: v.title || "امتحان قصير" })
                .then(function () { close(); screenLesson(l.id); });
            }
          });
        };
        var dropBtn = view.querySelector('[data-qdrop="' + zi + '"]');
        if (dropBtn) dropBtn.onclick = function () {
          if (!confirm("تحذف الامتحان «" + (z.title || "") + "» بكل أسئلته؟")) return;
          API.remove("quizzes", z.id).then(function () { toast("تم الحذف"); screenLesson(l.id); })
            .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
        API.getQuestions(z.id).then(function (questions) {
          var cnt = document.getElementById("qc-" + zi);
          var box = document.getElementById("qr-" + zi);
          if (!box) return;
          if (cnt) cnt.textContent = quizMetaLine(questions);
          var list = "";
          questions.forEach(function (q, i) {
            list += '<div class="q-row"><div class="n">' + (i + 1) + "</div>" +
              '<div class="body"><b>' + esc(q.question_text) + "</b><span>" +
              esc(qMetaLine(q)) + "</span></div>" +
              '<button class="mini" data-qedit="' + i + '" aria-label="تعديل">' + icon("pen", 15) + "</button>" +
              '<button class="mini danger" data-qdel="' + i + '" aria-label="حذف">' + icon("trash", 15) + "</button></div>";
          });
          box.innerHTML = list;
          box.querySelectorAll("[data-qedit]").forEach(function (el) {
            el.onclick = function () { editQuestion(z.id, questions[+el.getAttribute("data-qedit")], l.id); };
          });
          box.querySelectorAll("[data-qdel]").forEach(function (el) {
            el.onclick = function () {
              var q = questions[+el.getAttribute("data-qdel")];
              if (!confirm("تحذف السؤال ده؟")) return;
              API.remove("questions", q.id).then(function () { screenLesson(l.id); })
                .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
            };
          });
        });
      });
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">حصلت مشكلة: ' + esc(e.message || e) + "</div>";
    });
  }

  /* سؤال صح/غلط = اختيارين بس: صح و غلط */
  function isTFQuestion(q) {
    var o = (q && Array.isArray(q.options)) ? q.options : [];
    return o.length === 2 && /^(صح|صواب|صحيح)$/.test(String(o[0] || "").trim()) && /^(غلط|خطأ|خطا)$/.test(String(o[1] || "").trim());
  }

  /* أنواع السؤال الأربعة */
  var Q_KINDS = [
    { v: "mcq", t: "اختيار من متعدد" },
    { v: "tf", t: "صح و غلط" },
    { v: "essay", t: "مقالي (علل / ماذا يحدث لو / صوب الخطأ / النتائج)" },
    { v: "diagram", t: "رسم من الكتاب (أكتر من مطلوب)" }
  ];
  function qKindOf(q) {
    var k = String((q && q.kind) || "").toLowerCase();
    if (k === "essay" || k === "diagram" || k === "tf" || k === "mcq") return k;
    return isTFQuestion(q) ? "tf" : "mcq";
  }
  function kindName(k) {
    return k === "essay" ? "مقالي" : k === "diagram" ? "رسم" : k === "tf" ? "صح / غلط" : "اختياري";
  }
  function qMetaLine(q) {
    var k = qKindOf(q);
    if (k === "essay") return "مقالي · إجابة نموذجية وكلمات مفتاحية";
    if (k === "diagram") return "رسم · " + ((q.requirements || []).length) + " مطلوب";
    return kindName(k) + " · الصح: " + ((q.options || [])[q.correct_index] || "—");
  }
  function quizMetaLine(questions) {
    var qs = questions || [];
    if (!qs.length) return "لسه مفيش أسئلة";
    var c = { mcq: 0, tf: 0, essay: 0, diagram: 0 };
    qs.forEach(function (q) { c[qKindOf(q)]++; });
    var bits = [qs.length === 1 ? "سؤال واحد" : (qs.length === 2 ? "سؤالين" : qs.length + (qs.length <= 10 ? " أسئلة" : " سؤال"))];
    if (c.mcq) bits.push(c.mcq + " اختياري");
    if (c.tf) bits.push(c.tf + " صح/غلط");
    if (c.essay) bits.push(c.essay + " مقالي");
    if (c.diagram) bits.push(c.diagram + " رسم");
    return bits.join(" · ");
  }

  function editQuestion(quizId, q, lessonId) {
    openQuestionEditor(quizId, q, function () { screenLesson(lessonId); });
  }

  function kwList(str) {
    return String(str || "").split(/[,،\n;]+/).map(function (x) { return x.trim(); })
      .filter(function (x) { return x.length > 1; });
  }

  /* محرر السؤال: بيتغيّر على حسب النوع.
     مقالي: إجابة نموذجية + كلمات مفتاحية (أساس التصحيح الآلي).
     رسم: صورة الشكل + متطلبات متعددة، كل مطلوب له إجابة وكلمات. */
  function openQuestionEditor(quizId, q, after) {
    var kind0 = qKindOf(q);
    var opts0 = (q && Array.isArray(q.options)) ? q.options : [];
    var reqs0 = (q && Array.isArray(q.requirements)) ? q.requirements : [];
    var kws0 = (q && Array.isArray(q.keywords)) ? q.keywords : [];

    var back = document.createElement("div");
    back.className = "modal-backdrop";
    back.innerHTML = '<div class="modal" style="max-width:640px">' +
      "<h3>" + (q ? "تعديل السؤال" : "إضافة سؤال") + "</h3>" +
      '<div class="field"><label>نوع السؤال</label><select id="qKind">' +
        Q_KINDS.map(function (k) {
          return '<option value="' + k.v + '"' + (kind0 === k.v ? " selected" : "") + ">" + esc(k.t) + "</option>";
        }).join("") + "</select></div>" +
      '<div class="field"><label>نص السؤال</label><textarea id="qText" placeholder="نص السؤال">' + esc(q ? q.question_text : "") + "</textarea></div>" +

      '<div id="qMcqBox">' +
        '<div class="field-row"><div class="field"><label>الاختيار الأول</label><input type="text" id="qo0" value="' + esc(opts0[0] || "") + '"></div>' +
        '<div class="field"><label>الاختيار الثاني</label><input type="text" id="qo1" value="' + esc(opts0[1] || "") + '"></div></div>' +
        '<div class="field-row"><div class="field"><label>الاختيار الثالث</label><input type="text" id="qo2" value="' + esc(opts0[2] || "") + '"></div>' +
        '<div class="field"><label>الاختيار الرابع (اختياري)</label><input type="text" id="qo3" value="' + esc(opts0[3] || "") + '"></div></div>' +
        '<div class="field"><label>الإجابة الصح</label><select id="qCorrect">' +
          [0, 1, 2, 3].map(function (i) {
            return '<option value="' + i + '"' + (String(q ? q.correct_index : 0) === String(i) ? " selected" : "") + ">الاختيار " + (i + 1) + "</option>";
          }).join("") + "</select></div>" +
      "</div>" +

      '<div id="qTfBox" style="display:none">' +
        '<div class="field"><label>الإجابة الصح</label><select id="qTf">' +
          '<option value="0"' + (q && q.correct_index === 0 ? " selected" : "") + ">صح</option>" +
          '<option value="1"' + (q && q.correct_index === 1 ? " selected" : "") + ">غلط</option>" +
        "</select></div>" +
      "</div>" +

      '<div id="qEssayBox" style="display:none">' +
        '<div class="field"><label>الإجابة النموذجية</label><textarea id="qModel" placeholder="الإجابة اللي المدرس بيصحح عليها">' + esc(q ? (q.model_answer || "") : "") + "</textarea></div>" +
        '<div class="field"><label>كلمات مفتاحية (بينهم فاصلة)</label><input type="text" id="qKw" value="' + esc(kws0.join("، ")) + '">' +
          '<div class="hint">دي أساس التقدير الآلي: الطالب بياخد ١ لو غطّى ٦٠٪ منها، و٠٫٥ لو ٣٠٪. الدرجة النهائية للمدرس.</div></div>' +
      "</div>" +

      '<div id="qDiagBox" style="display:none">' +
        '<div class="field"><label>صورة الشكل</label>' +
          '<input type="file" id="qFig" accept="image/*">' +
          '<div class="hint" id="qFigNow">' + (q && q.figure_path ? "فيه صورة محفوظة للسؤال ده." : "لازم صورة الشكل — من صفحة الكتاب أو من جهازك.") + "</div></div>" +
        '<div class="field"><label>تعليق الشكل</label><input type="text" id="qFigCap" value="' + esc(q ? (q.figure_caption || "") : "") + '" placeholder="مثال: شكل من كتاب الوزارة — صفحة ٥١"></div>' +
        '<div class="sec-head" style="padding:6px 0"><h2 style="font-size:14px">المتطلبات</h2>' +
          '<button class="mini-btn" id="qAddReq" type="button">+ مطلوب</button></div>' +
        '<div id="qReqs"></div>' +
        '<div class="hint">كل مطلوب بيتجاوب ويتصحح لوحده. أول مطلوب عادة تسمية الأجزاء المرقمة، والتاني وظيفة جزء أو استنتاج.</div>' +
      "</div>" +

      '<div class="form-actions"><button class="btn btn-ghost" id="qCancel" type="button">إلغاء</button>' +
      '<button class="btn btn-primary" id="qSave" type="button">حفظ</button></div></div>';
    document.body.appendChild(back);

    var kindSel = back.querySelector("#qKind");
    var reqBox = back.querySelector("#qReqs");

    function reqRow(r) {
      var d = document.createElement("div");
      d.className = "q-req";
      d.innerHTML = '<div class="field"><label>المطلوب</label><input type="text" data-r="prompt" value="' + esc((r && r.prompt) || "") + '"></div>' +
        '<div class="field"><label>الإجابة النموذجية</label><textarea data-r="answer">' + esc((r && r.answer) || "") + "</textarea></div>" +
        '<div class="field"><label>كلمات مفتاحية (بينهم فاصلة)</label><input type="text" data-r="keywords" value="' + esc(((r && r.keywords) || []).join("، ")) + '"></div>' +
        '<button class="mini danger" type="button" data-rdel="1">حذف المطلوب</button>';
      d.querySelector("[data-rdel]").onclick = function () { d.remove(); };
      return d;
    }

    function paintKind() {
      var k = kindSel.value;
      back.querySelector("#qMcqBox").style.display = k === "mcq" ? "" : "none";
      back.querySelector("#qTfBox").style.display = k === "tf" ? "" : "none";
      back.querySelector("#qEssayBox").style.display = k === "essay" ? "" : "none";
      back.querySelector("#qDiagBox").style.display = k === "diagram" ? "" : "none";
      if (k === "diagram" && !reqBox.children.length) {
        reqBox.appendChild(reqRow({ prompt: "اكتب أسماء الأجزاء المرقمة", answer: "", keywords: [] }));
        reqBox.appendChild(reqRow({ prompt: "اذكر وظيفة الجزء رقم ...", answer: "", keywords: [] }));
      }
    }
    kindSel.onchange = paintKind;
    paintKind();

    if (reqs0.length) {
      reqBox.innerHTML = "";
      reqs0.forEach(function (r) { reqBox.appendChild(reqRow(r)); });
    }
    back.querySelector("#qAddReq").onclick = function () { reqBox.appendChild(reqRow({})); };

    function close() { if (back.parentNode) back.remove(); }
    back.addEventListener("click", function (e) { if (e.target === back) close(); });
    back.querySelector("#qCancel").onclick = close;

    back.querySelector("#qSave").onclick = function () {
      var btn = this;
      var kind = kindSel.value;
      var text = back.querySelector("#qText").value.trim();
      if (!text) { toast("اكتب نص السؤال"); return; }

      var row = { question_text: text, kind: kind };
      if (kind === "tf") {
        row.options = ["صح", "غلط"];
        row.correct_index = Number(back.querySelector("#qTf").value) === 1 ? 1 : 0;
      } else if (kind === "mcq") {
        var options = ["#qo0", "#qo1", "#qo2", "#qo3"].map(function (sel) {
          return back.querySelector(sel).value.trim();
        }).filter(function (x) { return x.length; });
        if (options.length < 2) { toast("لازم اختيارين على الأقل"); return; }
        var ci = Number(back.querySelector("#qCorrect").value);
        if (ci >= options.length) { toast("الإجابة الصح لازم تكون اختيار مكتوب"); return; }
        row.options = options;
        row.correct_index = ci;
      } else if (kind === "essay") {
        var model = back.querySelector("#qModel").value.trim();
        var kws = kwList(back.querySelector("#qKw").value);
        if (!model) { toast("اكتب الإجابة النموذجية"); return; }
        if (!kws.length) { toast("اكتب كلمة مفتاحية واحدة على الأقل"); return; }
        row.options = [];
        row.correct_index = 0;
        row.model_answer = model;
        row.keywords = kws;
      } else {
        var parts = [];
        Array.prototype.forEach.call(reqBox.children, function (el) {
          var prompt = el.querySelector('[data-r="prompt"]').value.trim();
          var ans = el.querySelector('[data-r="answer"]').value.trim();
          var kk = kwList(el.querySelector('[data-r="keywords"]').value);
          if (!prompt || !ans) return;
          parts.push({ prompt: prompt, answer: ans, keywords: kk.length ? kk : kwList(ans) });
        });
        if (parts.length < 2) { toast("سؤال الرسم محتاج مطلوبين على الأقل، وكل مطلوب له إجابة"); return; }
        row.options = [];
        row.correct_index = 0;
        row.requirements = parts;
        row.figure_caption = back.querySelector("#qFigCap").value.trim() || null;
        row.figure_path = (q && q.figure_path) || null;
        var file = back.querySelector("#qFig").files && back.querySelector("#qFig").files[0];
        if (!file && !row.figure_path) { toast("ارفع صورة الشكل الأول"); return; }
        if (file) {
          btn.disabled = true;
          btn.textContent = "برفع الصورة…";
          API.upload(file, "book-figures").then(function (path) {
            row.figure_path = path;
            return commit(row);
          }).catch(function (e) {
            btn.disabled = false;
            btn.textContent = "حفظ";
            toast("مشكلة في رفع الصورة: " + errMsg(e));
          });
          return;
        }
      }
      commit(row);
    };

    function commit(row) {
      var btn = back.querySelector("#qSave");
      btn.disabled = true;
      btn.textContent = "بنحفظ…";
      var p = q ? API.update("questions", q.id, row)
        : API.getQuestions(quizId).then(function (list) {
          return API.create("questions", Object.assign({ quiz_id: quizId, position: nextPos(list) }, row));
        });
      return p.then(function () {
        close();
        toast("تم الحفظ");
        if (after) after();
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "حفظ";
        toast("مشكلة: " + errMsg(e));
      });
    }
  }

  /* ---------------- إشعار واتساب ---------------- */
  var WA_AR = "\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9";
  var WA_EN = "01234567890123456789";
  function waDigits(raw) {
    var s = String(raw == null ? "" : raw), out = "";
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i), j = WA_AR.indexOf(c);
      out += j >= 0 ? WA_EN.charAt(j) : c;
    }
    return out.replace(/[^0-9]/g, "");
  }
  /* رقم واتساب موحّد: أرقام بس وبكود الدولة (مصر 20).
     بيقبل ٠١٠١٢٣٤٥٦٧٨ · 01012345678 · 1012345678 · +20 101 234 5678 · 00201012345678 */
  function waNorm(raw) {
    var s = waDigits(raw);
    if (!s) return "";
    if (s.slice(0, 2) === "00") s = s.slice(2);
    if (s.slice(0, 2) === "20" && s.length >= 11) return s;
    if (s.charAt(0) === "0") {
      var rest = s.slice(1);
      if (rest.length === 10 && rest.charAt(0) === "1") return "20" + rest;   // موبايل مصري
      if (rest.length === 9 && (rest.charAt(0) === "2" || rest.charAt(0) === "3")) return "20" + rest; // أرضي
      return "";   // رقم محلي مش مكتمل — منخمّنش
    } else if (s.length === 10 && s.charAt(0) === "1") {
      return "20" + s;
    } else if (s.length === 9 && s.charAt(0) === "2") {
      return "20" + s;
    }
    return s.length >= 11 && s.length <= 15 ? s : "";
  }
  function waNumber(raw) { return waNorm(raw); }
  /* للعرض: +20 101 234 5678 */
  function waShow(raw) {
    var n = waNorm(raw);
    if (!n) return "";
    if (n.slice(0, 2) === "20" && n.length === 12) return "+20 " + n.slice(2, 5) + " " + n.slice(5, 8) + " " + n.slice(8);
    return "+" + n;
  }

  function waText(st, attempt, lessonTitle, gradeName, toStudent) {
    var lines = [];
    if (toStudent) {
      lines.push("أهلاً " + st.full_name + "،");
      lines.push("معاك " + (settings.teacher_name || "المدرس") + " من " + (settings.site_title || "المنصة") + ".");
      if (gradeName) lines.push("الصف: " + gradeName);
    } else {
      lines.push("أهلاً" + (st.parent_name ? " أ. " + st.parent_name : "") + "،");
      lines.push("معاك " + (settings.teacher_name || "المدرس") + " من " + (settings.site_title || "المنصة") + ".");
      lines.push("الطالب: " + st.full_name + (gradeName ? " — " + gradeName : ""));
    }
    if (attempt) {
      var pct = attempt.total ? Math.round(attempt.correct / attempt.total * 100) : 0;
      lines.push("آخر امتحان: " + (lessonTitle || "امتحان") + " — " + attempt.correct + " من " + attempt.total + " (" + pct + "%)");
    }
    lines.push("لو حابب تطمن على مستواه، رد على الرسالة دي.");
    return lines.join("\n");
  }

  function waHref(phone, text) {
    var n = waNumber(phone);
    if (!n) return "";
    return "https://wa.me/" + n + "?text=" + encodeURIComponent(text);
  }

  function waBtn(phone, text, label, title) {
    var href = waHref(phone, text);
    var t = title || "إشعار واتساب";
    if (!href) {
      return '<button class="mini wa off" disabled title="' + esc(t) + ' — مفيش رقم مسجّل" aria-label="مفيش رقم">' +
        icon("whatsapp", 15) + '<span class="wa-t">مفيش رقم</span></button>';
    }
    return '<a class="mini wa" href="' + esc(href) + '" target="_blank" rel="noopener" title="' + esc(t) + '" aria-label="' + esc(t) + '">' +
      icon("whatsapp", 15) + (label ? '<span class="wa-t">' + esc(label) + "</span>" : "") + "</a>";
  }

  /* ---------------- المظهر ---------------- */
  var THEME_COLORS = [
    ["teal", "أخضر", "#0d9488"],
    ["blue", "أزرق", "#2563eb"],
    ["purple", "بنفسجي", "#7c3aed"],
    ["maroon", "عنابي", "#9f1239"],
    ["orange", "برتقالي", "#ea580c"],
    ["turquoise", "تركواز", "#0891b2"]
  ];

  function saveTheme(patch) {
    settings = Object.assign({}, settings, patch);
    if (E.applyTheme) E.applyTheme(settings);
    if (E.applyBackground) E.applyBackground(settings);
    return API.saveSettings(patch).then(function () {
      toast("تم الحفظ — التغيير ظاهر على كل الصفحات");
      screenThemes();
    }).catch(function (e) { toast("مشكلة في الحفظ: " + errMsg(e)); });
  }

  function screenThemes() {
    setTop("المظهر", "لون المنصة والوضع الليلي", "#/");
    API.getSettings().then(function (s) {
      settings = s;
      var cur = s.theme_color || "teal";
      var mode = s.theme_mode === "dark" ? "dark" : "light";
      var html = '<div class="section" style="padding-top:16px"><div class="form-card">' +
        '<h2 style="font-size:17px;font-weight:800;margin-bottom:4px">لون المنصة</h2>' +
        '<p class="small muted" style="margin-bottom:14px">بيتغيّر في الموقع، صفحة الطالب، تقرير ولي الأمر، واللوحة.</p>' +
        '<div class="swatches">' +
        THEME_COLORS.map(function (c) {
          return '<button class="swatch' + (c[0] === cur ? " on" : "") + '" data-color="' + c[0] + '" ' +
            'style="--sw:' + c[2] + '" aria-label="' + esc(c[1]) + '">' +
            '<span class="dot"></span><span class="nm">' + esc(c[1]) + "</span>" +
            (c[0] === cur ? '<span class="tick">' + icon("check", 14) + "</span>" : "") +
            "</button>";
        }).join("") +
        "</div>" +
        '<div class="divider"></div>' +
        '<h2 style="font-size:17px;font-weight:800;margin-bottom:4px">الوضع</h2>' +
        '<p class="small muted" style="margin-bottom:12px">الوضع الليلي بيغيّر الخلفيات والنصوص كلها، مش بيعكس الألوان بس.</p>' +
        '<div class="seg" id="modeSeg">' +
        '<button data-mode="light" class="' + (mode === "light" ? "on" : "") + '">' + icon("sun", 17) + " فاتح</button>" +
        '<button data-mode="dark" class="' + (mode === "dark" ? "on" : "") + '">' + icon("moon", 17) + " ليلي</button>" +
        "</div>" +
        '<div class="hint" style="margin-top:16px">الإعداد بيتحفظ على حسابك، فأي جهاز تفتح منه المنصة هيظهر بنفس الشكل.</div>' +
        "</div></div>" +
        '<div class="section" style="margin-top:14px"><div class="form-card">' +
        '<div style="display:flex;align-items:center;gap:12px"><span class="ic-wrap">' + icon("eye", 18) + "</span>" +
        '<div class="small muted">جرّب تنقّل بين الأقسام بعد التغيير — اللون بيفضل ثابت.</div></div>' +
        "</div></div>";
      view.innerHTML = html;
      view.querySelectorAll("[data-color]").forEach(function (b) {
        b.onclick = function () { saveTheme({ theme_color: b.getAttribute("data-color") }); };
      });
      view.querySelectorAll("#modeSeg button").forEach(function (b) {
        b.onclick = function () { saveTheme({ theme_mode: b.getAttribute("data-mode") }); };
      });
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">' + esc(e.message || e) + "</div>";
    });
  }

  /* ---------------- الإعدادات ---------------- */
  function screenSettings() {
    setTop("إعدادات الصفحة", "بيانات المدرس", "#/");
    view.innerHTML = loadingHtml();
    /* إعدادات المنصة (الاسم، رقم الدفع، مفتاح الذكاء الاصطناعي) لصاحب
       الحساب بس. المساعد بيشوف رسالة واضحة بدل فورم بيرفض الحفظ. */
    API.myRole().then(function (role) {
      if (role === "owner") return false;
      view.innerHTML = '<div class="section"><div class="form-card">' +
        '<h2 style="font-size:17px;font-weight:800;margin-bottom:6px">إعدادات المنصة لصاحب الحساب</h2>' +
        '<p class="small muted">إنت داخل كمساعد، فمش من حقك تغيير اسم المنصة أو رقم الدفع أو مفتاح الذكاء الاصطناعي. تقدر تشتغل عادي على المحتوى والامتحانات والطلبة والتقارير.</p>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">' +
        '<a class="btn btn-primary" href="#/stages">إدارة المحتوى</a>' +
        '<a class="btn btn-ghost" href="#/students">الطلبة</a>' +
        '<a class="btn btn-ghost" href="#/reports">التقارير</a></div>' +
        "</div></div>";
      return true;
    }).then(function (blocked) {
      if (blocked) return null;
      return paintSettings();
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">' + esc(e.message || e) + "</div>";
    });
  }

  function paintSettings() {
    return API.getSettings().then(function (s) {
      settings = s;
      var photo = s.photo_path ? E.publicUrl(s.photo_path) : "";
      var html = '<div class="section" style="padding-top:16px"><div class="form-card">' +
        '<div style="display:flex;align-items:center;gap:14px;margin-bottom:16px">' +
        (photo ? '<img class="avatar" src="' + esc(photo) + '" alt="">' : '<div class="avatar">' + esc(String(s.teacher_name || "ع").replace(/^[\u0600-\u06FF]{1,3}\.\s*/, "").trim().charAt(0) || "ع") + "</div>") +
        '<div><b style="font-size:15px">' + esc(s.teacher_name || "") + "</b><div class=\"small muted\">" + esc(s.headline || "") + "</div></div></div>" +
        '<div class="up-box" style="margin-bottom:16px"><input type="file" id="photoFile" accept="image/*">' +
        '<label for="photoFile"><span class="ic">' + icon("image", 22) + "</span>تغيير الصورة</label></div>" +
        '<div class="field"><label>اسم المنصة</label><input type="text" id="sSite" value="' + esc(s.site_title || "") + '">' +
        '<div class="hint">بيظهر في الشريط العلوي وفي عنوان الصفحة.</div></div>' +
        '<div class="field"><label>الاسم</label><input type="text" id="sName" value="' + esc(s.teacher_name || "") + '"></div>' +
        '<div class="field"><label>التعريف (تحت الاسم)</label><input type="text" id="sHead" value="' + esc(s.headline || "") + '"></div>' +
        '<div class="field"><label>العلامة المائية على الملفات</label><input type="text" id="sMark" value="' + esc(s.watermark_text || "") + '">' +
        '<div class="hint">بتظهر لغير الطلبة. الطالب بتظهرله علامة باسمه وكوده تلقائيًا.</div></div>' +
        '<div class="field"><label>نبذة قصيرة</label><textarea id="sBio">' + esc(s.bio || "") + "</textarea></div>" +
        '<div class="field-row"><div class="field"><label>موبايل</label><input type="tel" id="sPhone" value="' + esc(s.phone || "") + '"></div>' +
        '<div class="field"><label>واتساب</label><input type="tel" id="sWa" value="' + esc(s.whatsapp || "") + '"></div></div>' +
        '<div class="divider"></div>' +
        '<div class="field"><label>رقم استلام الدفع</label><input type="text" id="sPay" dir="ltr" value="' + esc(s.payment_number || "") + '" placeholder="01012345678">' +
        '<div class="hint">الرقم اللي بيظهر للطالب في صفحة الاشتراك.</div></div>' +
        '<div class="field-row"><div class="field"><label>فودافون كاش</label><input type="text" id="sVf" dir="ltr" value="' + esc(s.vodafone_cash || "") + '" placeholder="01012345678"></div>' +
        '<div class="field"><label>إنستاباي</label><input type="text" id="sIp" dir="ltr" value="' + esc(s.instapay || "") + '" placeholder="name@instapay"></div></div>' +
        '<div class="field"><label>سعر الاشتراك الشهري</label><input type="text" id="sPrice" value="' + esc(s.monthly_price || "") + '" placeholder="مثال: ١٠٠ جنيه"><div class="hint">بيظهر في صفحة الاشتراك جنب خطوات الدفع.</div></div>' +
        '<div class="field"><label>طرق الدفع (نص عام)</label><input type="text" id="sMethods" value="' + esc(s.payment_methods || "فودافون كاش · إنستاباي") + '"></div>' +
        '<div class="field"><label>ملاحظة للطالب في صفحة الاشتراك (اختياري)</label><textarea id="sSubNote" placeholder="مثال: سعر الاشتراك الشهري ١٠٠ جنيه">' + esc(s.subscribe_note || "") + "</textarea></div>" +
        '<button class="btn btn-primary btn-block" id="saveSettings">حفظ الإعدادات</button>' +
        "</div></div>" +

        '<div class="section" style="margin-top:14px"><div class="form-card">' +
        '<h2 style="font-size:17px;font-weight:800;margin-bottom:4px">خلفية الصفحات</h2>' +
        '<p class="small muted" style="margin-bottom:12px">لو مرفعتش صورة، المنصة بتستخدم نمط علمي هادي بلون المنصة تلقائيًا.</p>' +
        '<div class="up-box" style="margin-bottom:12px"><input type="file" id="bgFile" accept="image/*">' +
        '<label for="bgFile"><span class="ic">' + icon("image", 22) + "</span>رفع صورة خلفية</label></div>" +
        '<div class="up-box" style="margin-bottom:12px"><input type="file" id="bgFileDark" accept="image/*">' +
        '<label for="bgFileDark"><span class="ic">' + icon("moon", 22) + "</span>رفع خلفية الوضع الليلي</label></div>" +
        '<div class="hint" style="margin:-4px 0 12px">اختياري. لو مرفعتش صورة للوضع الليلي، المنصة بتستخدم النمط الافتراضي الغامق — مش صورة الوضع الفاتح.</div>' +
        (s.bg_path_dark ? '<button class="btn btn-ghost btn-block" id="bgDarkClear" style="margin-bottom:12px">حذف خلفية الوضع الليلي</button>' : "") +
        '<div class="field"><label>وضوح الخلفية — <b id="bgVal">' + (s.bg_opacity != null ? s.bg_opacity : 45) + "%</b></label>" +
        '<input type="range" id="bgRange" min="0" max="100" step="5" value="' + (s.bg_opacity != null ? s.bg_opacity : 45) + '"></div>' +
        (s.bg_path ? '<button class="btn btn-ghost btn-block" id="bgClear" style="margin-top:6px">حذف الصورة والرجوع للنمط الافتراضي</button>' : "") +
        "</div></div>" +

        '<div class="section" style="margin-top:14px"><div class="form-card">' +
        '<h2 style="font-size:17px;font-weight:800;margin-bottom:4px">العلامة المائية</h2>' +
        '<p class="small muted" style="margin-bottom:12px">بتتكرر بشكل مائل على صفحات الملفات وفوق الفيديو: شعار المنصة + اسم الطالب + كوده. بتتطبق على الملفات اللي هتفتح بعد الحفظ.</p>' +
        '<div class="field"><label>وضوح العلامة — <b id="wmVal">' + (s.watermark_opacity != null ? s.watermark_opacity : 16) + "%</b></label>" +
        '<input type="range" id="wmRange" min="5" max="60" step="1" value="' + (s.watermark_opacity != null ? s.watermark_opacity : 16) + '"></div>' +
        '<div class="hint">٥٪ خفيفة جدًا · ١٦٪ الافتراضي · فوق ٣٥٪ ممكن تشوّش القراءة.</div>' +
        "</div></div>" +

        '<div class="section" style="margin-top:14px"><div class="form-card">' +
        '<h2 style="font-size:17px;font-weight:800;margin-bottom:4px">المساعد الذكي</h2>' +
        '<p class="small muted" style="margin-bottom:12px">امتحانات ومذكرات وشهادات، وسؤال الطالب جوه الدرس. المفتاح بيتخزن في قاعدة البيانات ومش بيوصل لمتصفح الطالب في أي حالة.</p>' +
        '<div id="aiSettings">' + loadingHtml() + "</div>" +
        "</div></div>" +

        '<div class="section" style="margin-top:14px"><div class="form-card">' +
        '<h2 style="font-size:17px;font-weight:800;margin-bottom:4px">قراءة من غير نت (أوفلاين)</h2>' +
        '<p class="small muted" style="margin-bottom:12px">الموقع بيحفظ على جهاز الطالب آخر الصفحات والدروس اللي فتحها (١٢ صفحة كحد أقصى) عشان يذاكر لو النت قطع. الفيديوهات والملفات الكبيرة مش بتتحفظ.</p>' +
        '<button class="btn btn-ghost btn-block" id="offKill">إلغاء الأوفلاين على هذا الجهاز</button>' +
        '<div class="hint" style="margin-top:8px">بيمسح الكاش ويلغي الـService Worker على الجهاز اللي إنت عليه بس. لإيقافه عند كل الطلبة: ارفع ملف <b>site/sw-rollback.js</b> مكان <b>site/sw.js</b>.</div>' +
        "</div></div>" +

        '<div class="section" style="margin-top:14px"><div class="form-card">' +
        '<h2 style="font-size:17px;font-weight:800;margin-bottom:4px">غرف المحادثة</h2>' +
        '<p class="small muted" style="margin-bottom:12px">غرفة مستقلة لكل صف. الطالب بيشوف صفه بس، ومش يقدر يبعت لحد في الخاص.</p>' +
        '<div class="switch" style="margin-bottom:12px"><input type="checkbox" id="chatOn"' + (s.chat_enabled === false ? "" : " checked") + '>' +
        '<label for="chatOn">الغرف مفتوحة للطلبة</label></div>' +
        '<div class="field"><label>حد الرسايل اليومي لكل طالب</label>' +
        '<input type="number" id="chatLimit" min="1" max="200" step="1" value="' + (Number(s.chat_daily_limit) > 0 ? Number(s.chat_daily_limit) : 40) + '">' +
        '<div class="hint">٤٠ رسالة افتراضيًا. الطالب اللي يخلص حده بيستنى لبكرة. انت كمدرس مفيش حد عليك.</div></div>' +
        '<button class="btn btn-primary btn-block" id="saveChat">حفظ إعدادات الغرف</button>' +
        "</div></div>";
      view.innerHTML = html;
      fillAISettings();
      document.getElementById("saveSettings").onclick = function () {
        var btn = this;
        btn.disabled = true;
        API.saveSettings({
          site_title: document.getElementById("sSite").value.trim() || "منصة التميز في العلوم",
          watermark_text: document.getElementById("sMark").value.trim() || null,
          teacher_name: document.getElementById("sName").value.trim() || "د. عبد الرحمن مجاهد",
          headline: document.getElementById("sHead").value.trim(),
          bio: document.getElementById("sBio").value.trim(),
          phone: document.getElementById("sPhone").value.trim() || null,
          whatsapp: document.getElementById("sWa").value.trim() || null,
          payment_number: document.getElementById("sPay").value.trim() || null,
          vodafone_cash: document.getElementById("sVf").value.trim() || null,
          instapay: document.getElementById("sIp").value.trim() || null,
          monthly_price: document.getElementById("sPrice").value.trim() || null,
          payment_methods: document.getElementById("sMethods").value.trim() || null,
          subscribe_note: document.getElementById("sSubNote").value.trim() || null
        }).then(function () { toast("تم الحفظ"); btn.disabled = false; screenSettings(); })
          .catch(function (e) { btn.disabled = false; toast("مشكلة: " + errMsg(e)); });
      };
      var saveChat = document.getElementById("saveChat");
      if (saveChat) saveChat.onclick = function () {
        var btn = this;
        var n = Math.round(Number(document.getElementById("chatLimit").value));
        if (!isFinite(n) || n < 1) { toast("اكتب رقم من ١ لـ ٢٠٠"); return; }
        n = Math.min(200, n);
        btn.disabled = true;
        API.saveSettings({ chat_enabled: document.getElementById("chatOn").checked, chat_daily_limit: n })
          .then(function () { toast("تم حفظ إعدادات الغرف"); btn.disabled = false; })
          .catch(function (e) { btn.disabled = false; toast("مشكلة: " + errMsg(e)); });
      };

      var bgRange = document.getElementById("bgRange");
      if (bgRange) {
        bgRange.oninput = function () {
          document.getElementById("bgVal").textContent = this.value + "%";
          E.applyBackground(Object.assign({}, settings, { bg_opacity: +this.value }));
        };
        bgRange.onchange = function () {
          var v = +this.value;
          settings = Object.assign({}, settings, { bg_opacity: v });
          API.saveSettings({ bg_opacity: v }).then(function () { toast("تم حفظ وضوح الخلفية"); })
            .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
      }
      var wmRange = document.getElementById("wmRange");
      if (wmRange) {
        wmRange.oninput = function () { document.getElementById("wmVal").textContent = this.value + "%"; };
        wmRange.onchange = function () {
          var v = +this.value;
          settings = Object.assign({}, settings, { watermark_opacity: v });
          API.saveSettings({ watermark_opacity: v }).then(function () { toast("تم حفظ وضوح العلامة"); })
            .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
      }
      var bgFileDark = document.getElementById("bgFileDark");
      if (bgFileDark) {
        bgFileDark.onchange = function () {
          var f = this.files && this.files[0];
          if (!f) return;
          toast("جاري رفع خلفية الوضع الليلي…");
          API.upload(f, "backgrounds", "public-assets").then(function (path) {
            return API.saveSettings({ bg_path_dark: path });
          }).then(function () {
            toast("تم — خلفية الوضع الليلي اتغيّرت");
            settings = Object.assign({}, settings, { bg_path_dark: null });
            screenSettings();
          }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
      }
      var bgDarkClear = document.getElementById("bgDarkClear");
      if (bgDarkClear) {
        bgDarkClear.onclick = function () {
          API.saveSettings({ bg_path_dark: null }).then(function () {
            toast("رجعنا للنمط الغامق الافتراضي");
            screenSettings();
          }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
      }
      var bgFile = document.getElementById("bgFile");
      if (bgFile) {
        bgFile.onchange = function () {
          var f = this.files && this.files[0];
          if (!f) return;
          toast("جاري رفع الخلفية…");
          API.upload(f, "backgrounds", "public-assets").then(function (path) {
            return API.saveSettings({ bg_path: path });
          }).then(function () {
            toast("تم — الخلفية اتغيّرت");
            settings = Object.assign({}, settings, { bg_path: null });
            screenSettings();
          }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
      }
      var bgClear = document.getElementById("bgClear");
      if (bgClear) {
        bgClear.onclick = function () {
          API.saveSettings({ bg_path: null }).then(function () {
            toast("رجعنا للنمط الافتراضي");
            E.applyBackground(Object.assign({}, settings, { bg_path: null }));
            screenSettings();
          }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
      }
      var offKill = document.getElementById("offKill");
      if (offKill) offKill.onclick = function () {
        if (!confirm("تمسح كاش الأوفلاين على الجهاز ده وترجع للنسخة العادية؟")) return;
        var jobs = [];
        try {
          if ("serviceWorker" in navigator) {
            jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) {
              return Promise.all(rs.map(function (r) { return r.unregister(); }));
            }));
          }
        } catch (e) {}
        try {
          if (window.caches && caches.keys) {
            jobs.push(caches.keys().then(function (ks) {
              return Promise.all(ks.map(function (k) { return caches.delete(k); }));
            }));
          }
        } catch (e) {}
        Promise.all(jobs).then(function () {
          try { localStorage.removeItem("edu_offline_v2:anon"); } catch (e) {}
          toast("اتلغى — بنعيد تحميل الصفحة");
          setTimeout(function () { location.reload(); }, 900);
        }).catch(function () { toast("حصلت مشكلة — حدّث الصفحة بنفسك"); });
      };

      document.getElementById("photoFile").onchange = function () {
        var f = this.files && this.files[0];
        if (!f) return;
        toast("جاري رفع الصورة…");
        API.upload(f, "photos", "public-assets").then(function (path) {
          return API.saveSettings({ photo_path: path });
        }).then(function () { toast("تم"); screenSettings(); })
          .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
      };
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">' + esc(e.message || e) + "</div>";
    });
  }

  /* ---------------- الدخول ---------------- */
  function screenLogin() {
    topbar.innerHTML = "";
    view.innerHTML = '<div class="login-wrap"><div class="login-card">' +
      '<div class="logo-lg">' + icon("flask", 26) + "</div>" +
      "<h1>لوحة تحكم المدرس</h1>" +
      '<p class="sub">ادخل بالبريد وكلمة السر اللي عملتهم في Supabase</p>' +
      '<div class="field"><label>البريد الإلكتروني</label><input type="text" id="email" inputmode="email" autocomplete="username"></div>' +
      '<div class="field"><label>كلمة السر</label><input type="password" id="pass" autocomplete="current-password"></div>' +
      '<button class="btn btn-primary btn-block" id="loginBtn">دخول</button>' +
      '<p class="small muted center" style="margin-top:14px">الطلبة مش محتاجين دخول — الموقع مفتوح للقراءة.</p>' +
      "</div></div>";
    document.getElementById("loginBtn").onclick = function () {
      var btn = this;
      var email = document.getElementById("email").value.trim();
      var pass = document.getElementById("pass").value;
      if (!email || !pass) { toast("اكتب البريد وكلمة السر"); return; }
      btn.disabled = true;
      btn.textContent = "جاري الدخول…";
      E.login(email, pass).then(function () {
        return API.whoami();
      }).then(function (me) {
        if (!me || me.kind !== "teacher") {
          E.logout();
          btn.disabled = false;
          btn.textContent = "دخول";
          toast("الإيميل ده مش إيميل المدرس");
          return;
        }
        start();
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "دخول";
        toast("الدخول فشل: " + (e.message || "تأكد من البيانات"));
      });
    };
  }

  /* ---------------- الطلبة ---------------- */
  var studentFilter = "all";
  var studentTypeFilter = "all";

  function studentStatus(st) {
    if (!st || st.is_active === false) return "suspended";
    if ((st.kind || "present") !== "paid") return "active";
    if (!st.expires_at) return "pending";
    return new Date(st.expires_at).getTime() > Date.now() ? "active" : "expired";
  }
  function statusPill(st) {
    var s = studentStatus(st);
    if (s === "active") return '<span class="pill okp">' + ((st.kind || "present") === "paid" ? "مدفوع" : "حضوري") + "</span>";
    if (s === "expired") return '<span class="pill bad">منتهي</span>';
    if (s === "pending") return '<span class="pill warn">مستني تفعيل</span>';
    return '<span class="pill bad">موقوف</span>';
  }
  /* نوع الطالب: سنتر / منصة — شارة صغيرة بتفرّق الاتنين بنظرة */
  function typePill(row) {
    var k = E.studentTypeKey(row && row.student_type);
    if (!k) return '<span class="pill" style="background:var(--card-2);color:var(--muted)">غير محدد</span>';
    if (k === "center") return '<span class="pill">' + esc(E.studentTypeLabel(k)) + "</span>";
    return '<span class="pill" style="background:transparent;border:1px solid var(--brand);color:var(--brand-ink)">' + esc(E.studentTypeLabel(k)) + "</span>";
  }
  var TYPE_OPTIONS = [
    { v: "", t: "— غير محدد —" },
    { v: "center", t: "سنتر (بيحضر)" },
    { v: "platform", t: "منصة (أونلاين)" }
  ];

  function fmtDate(iso) {
    if (!iso) return "—";
    try { return new Date(iso).toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" }); }
    catch (e) { return String(iso).slice(0, 10); }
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
  function copyText(t) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(t);
        toast("اتنسخ");
        return;
      }
    } catch (e) {}
    toast("الكود: " + t);
  }
  function codesWaText(info) {
    var lines = [];
    lines.push("أهلاً" + (info.parent_name ? " أ. " + info.parent_name : "") + "،");
    lines.push("معاك " + (settings.teacher_name || "المدرس") + " من " + (settings.site_title || "المنصة") + ".");
    if (info.student_name) lines.push("حساب الطالب: " + info.student_name);
    if (info.code) lines.push("كود الطالب: " + E.fmtCode(info.code));
    if (info.pin) lines.push("الرقم السري: " + info.pin);
    if (info.parent_code) lines.push("كود ولي الأمر: " + E.fmtCode(info.parent_code));
    var base = String(location.href).replace(/admin\.html?(#.*)?$/, "index.html");
    lines.push("الدخول من هنا: " + base);
    return lines.join("\n");
  }

  function showCodesModal(title, info) {
    var html = "";
    if (info.code) html += '<div class="code-box"><span class="small muted">كود الطالب</span><code>' + esc(E.fmtCode(info.code)) +
      '</code><button class="mini" data-copy="' + esc(info.code) + '">' + icon("copy", 14) + "</button></div>";
    if (info.pin) html += '<div class="code-box"><span class="small muted">الرقم السري</span><code>' + esc(info.pin) +
      '</code><button class="mini" data-copy="' + esc(info.pin) + '">' + icon("copy", 14) + "</button></div>";
    if (info.parent_code) html += '<div class="code-box"><span class="small muted">كود ولي الأمر</span><code>' + esc(E.fmtCode(info.parent_code)) +
      '</code><button class="mini" data-copy="' + esc(info.parent_code) + '">' + icon("copy", 14) + "</button></div>";
    if (info.student_type) html += '<div class="kv"><span class="k">نوع الطالب</span><span class="v">' + typePill(info) + "</span></div>";
    if (info.expires_at) html += '<div class="kv"><span class="k">مفعّل لحد</span><span class="v">' + esc(fmtDate(info.expires_at)) + "</span></div>";
    if (info.parent_whatsapp) html += '<div style="margin-top:12px">' + waBtn(info.parent_whatsapp, codesWaText(info), "ابعت الأكواد لولي الأمر على واتساب") + "</div>";
    var back = document.createElement("div");
    back.className = "modal-backdrop";
    back.innerHTML = '<div class="modal"><h3>' + esc(title) + "</h3>" + html +
      '<div class="hint" style="margin-top:12px">ابعت الأكواد دي للطالب. الرقم السري مش هيظهر تاني — لو ضاع اعمل «إعادة تعيين».</div>' +
      '<div class="form-actions"><button class="btn btn-primary" id="codesOk">تم</button></div></div>';
    document.body.appendChild(back);
    back.querySelector("#codesOk").onclick = function () { back.remove(); };
    back.addEventListener("click", function (e) { if (e.target === back) back.remove(); });
    back.querySelectorAll("[data-copy]").forEach(function (b) {
      b.onclick = function () { copyText(b.getAttribute("data-copy")); };
    });
  }

  function screenStudents() {
    setTop("الطلبة", "الحسابات والاشتراكات", "#/");
    view.innerHTML = loadingHtml();
    Promise.all([API.listStudents(), API.listGrades(), API.listRequests(), API.listAttempts(), API.listLessons()]).then(function (r) {
      var students = r[0] || [], grades = r[1] || [], reqs = r[2] || [];
      var attempts = r[3] || [], lessons = r[4] || [];
      var gmap = {};
      grades.forEach(function (g) { gmap[g.id] = g.name; });
      var lmap = {};
      lessons.forEach(function (l) { lmap[l.id] = l.title; });
      var lastTry = {};
      attempts.forEach(function (a) { if (!lastTry[a.student_id]) lastTry[a.student_id] = a; });
      var pending = reqs.filter(function (x) { return x.status === "pending"; }).length;

      var filters = [
        { k: "all", t: "الكل" },
        { k: "present", t: "حضوري" },
        { k: "paid", t: "مدفوع" },
        { k: "expired", t: "منتهي" },
        { k: "req", t: "طلبات" + (pending ? " (" + pending + ")" : "") }
      ];
      var html = '<div class="sec-head"><h2>الطلبة</h2><button class="btn btn-primary btn-sm" id="addStudent">+ طالب</button></div>';
      html += '<div class="chips">' + filters.map(function (f) {
        return '<button class="chip' + (studentFilter === f.k ? " on" : "") + '" data-f="' + f.k + '">' + esc(f.t) + "</button>";
      }).join("") + "</div>";

      var typed = students.filter(function (s) { return E.studentTypeKey(s.student_type); }).length;
      if (studentFilter === "req") {
        html += '<div class="section"><div class="list" id="reqList"></div></div>';
      } else {
        if (typed) {
          html += '<div class="chips" style="margin-top:-6px">' +
            [{ k: "all", t: "النوع: الكل" }, { k: "center", t: "سنتر" }, { k: "platform", t: "منصة" }].map(function (f) {
              return '<button class="chip' + (studentTypeFilter === f.k ? " on" : "") + '" data-tf="' + f.k + '">' + esc(f.t) + "</button>";
            }).join("") + "</div>";
        } else {
          studentTypeFilter = "all";
        }
        var list = students.filter(function (s) {
          if (studentTypeFilter !== "all" && E.studentTypeKey(s.student_type) !== studentTypeFilter) return false;
          if (studentFilter === "all") return true;
          if (studentFilter === "present") return (s.kind || "present") === "present";
          if (studentFilter === "paid") return s.kind === "paid";
          if (studentFilter === "expired") return studentStatus(s) === "expired";
          return true;
        });
        html += '<div class="section"><div class="list">';
        if (!list.length) html += '<div class="empty"><span class="e-ico">' + icon("users", 26) + "</span>لسه مفيش طلبة هنا.</div>";
        list.forEach(function (s) {
          html += '<div class="manage-row"><div class="body" data-open="' + esc(s.id) + '">' +
            "<b>" + esc(s.full_name) + "</b><span>" + esc(gmap[s.grade_id] || "بدون صف") + " · كود " + esc(E.fmtCode(s.code)) + "</span></div>" +
            typePill(s) +
            statusPill(s) +
            waBtn(s.parent_whatsapp, waText(s, lastTry[s.id], lmap[(lastTry[s.id] || {}).lesson_id], gmap[s.grade_id]), "", "واتساب ولي الأمر") +
            "</div>";
        });
        html += "</div></div>";
      }
      view.innerHTML = html;

      view.querySelectorAll("[data-f]").forEach(function (b) {
        b.onclick = function () { studentFilter = b.getAttribute("data-f"); screenStudents(); };
      });
      view.querySelectorAll("[data-tf]").forEach(function (b) {
        b.onclick = function () { studentTypeFilter = b.getAttribute("data-tf"); screenStudents(); };
      });
      var onChip = view.querySelector(".chip.on");
      if (onChip && onChip.scrollIntoView) {
        try { onChip.scrollIntoView({ block: "nearest", inline: "center" }); } catch (e) {}
      }
      view.querySelectorAll("[data-open]").forEach(function (b) {
        b.onclick = function () { location.hash = "#/student/" + b.getAttribute("data-open"); };
      });
      document.getElementById("addStudent").onclick = function () {
        modal({
          title: "إضافة طالب",
          fields: [
            { key: "name", label: "اسم الطالب", value: "" },
            { key: "kind", label: "نوع الاشتراك", type: "select", value: "present", options: [{ v: "present", t: "حضوري (كود مجاني)" }, { v: "paid", t: "مدفوع (شهر مبدئي)" }] },
            { key: "stype", label: "نوع الطالب", type: "select", value: "", options: TYPE_OPTIONS },
            { key: "grade", label: "الصف", type: "select", value: (grades[0] || {}).id, options: grades.map(function (g) { return { v: g.id, t: g.name }; }) },
            { key: "parent", label: "اسم ولي الأمر (اختياري)", value: "" },
            { key: "pwa", label: "رقم واتساب ولي الأمر (اختياري)", type: "tel", value: "", placeholder: "01012345678", hint: "الرقم اللي هتبعت عليه إشعارات واتساب. اكتب 010… أو +20… — بيتحوّل لوحده لصيغة واتساب." },
            { key: "swa", label: "رقم واتساب الطالب (اختياري)", type: "tel", value: "", placeholder: "01012345678", hint: "لو الطالب عنده واتساب. سيبه فاضي لو مش عنده." }
          ],
          onSubmit: function (v, close) {
            if (!v.name) { toast("اكتب اسم الطالب"); return; }
            var pwa = waNorm(v.pwa), swa = waNorm(v.swa);
            if (v.pwa && !pwa) { toast("رقم واتساب ولي الأمر مش مظبوط"); return; }
            if (v.swa && !swa) { toast("رقم واتساب الطالب مش مظبوط"); return; }
            return API.createStudent({
              full_name: v.name, grade_id: v.grade, phone: pwa || null, parent_name: v.parent, kind: v.kind,
              parent_whatsapp: pwa || null, student_whatsapp: swa || null,
              student_type: E.studentTypeKey(v.stype) || null
            })
              .then(function (res) {
                close();
                showCodesModal("تم إنشاء الحساب", Object.assign({}, res, {
                  student_name: v.name, parent_name: v.parent, parent_whatsapp: pwa,
                  student_type: E.studentTypeKey(v.stype)
                }));
                screenStudents();
              });
          }
        });
      };
      if (studentFilter === "req") renderRequestsInto(document.getElementById("reqList"), reqs);
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">حصلت مشكلة: ' + esc(e.message || e) + "</div>";
    });
  }

  function renderRequestsInto(box, reqs) {
    if (!box) return;
    var pending = reqs.filter(function (x) { return x.status === "pending"; });
    if (!pending.length) {
      box.innerHTML = '<div class="empty"><span class="e-ico">' + icon("inbox", 26) + "</span>مفيش طلبات مستنية.</div>";
      return;
    }
    box.innerHTML = pending.map(function (r, i) {
      var pp = waNorm(r.parent_phone), sp = waNorm(r.phone);
      var waMsg = "أهلاً، معاك " + (settings.teacher_name || "المدرس") + " من " + (settings.site_title || "المنصة") +
        ". وصلنا طلب اشتراك " + r.full_name + "، محتاجين نتأكد من التحويل.";
      var waBtns = "";
      if (pp) waBtns += waBtn(pp, waMsg, "راسل ولي الأمر");
      if (sp && sp !== pp) waBtns += waBtn(sp, waMsg, "راسل الطالب");
      return '<div class="form-card" style="padding:14px;margin-bottom:10px">' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><b style="font-size:14.5px">' + esc(r.full_name) + "</b>" +
        typePill(r) +
        '<span class="pill warn" style="margin-inline-start:auto">مستني تفعيل</span></div>' +
        '<div class="small muted" style="margin-top:6px">' + esc(r.phone || "بدون رقم") + " · " +
        esc(r.method === "instapay" ? "إنستاباي" : r.method === "vodafone" ? "فودافون كاش" : "طريقة تانية") +
        (r.reference ? " · " + esc(r.reference) : "") + " · " + esc(timeAgo(r.created_at)) + "</div>" +
        (pp ? '<div class="small muted" style="margin-top:4px">واتساب ولي الأمر: <span dir="ltr">' + esc(waShow(pp)) + "</span></div>" : "") +
        (waBtns ? '<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:8px">' + waBtns + "</div>" : "") +
        (r.proof_path ? '<button class="btn btn-ghost btn-sm" style="margin-top:8px" data-proof="' + i + '">عرض إثبات التحويل</button>' : "") +
        '<div class="form-actions" style="margin-top:10px">' +
        '<button class="btn btn-primary btn-sm" data-ok="' + i + '">تفعيل</button>' +
        '<button class="btn btn-ghost btn-sm" data-no="' + i + '">رفض</button>' +
        "</div></div>";
    }).join("");

    box.querySelectorAll("[data-ok]").forEach(function (b) {
      b.onclick = function () {
        var r = pending[+b.getAttribute("data-ok")];
        modal({
          title: "تفعيل اشتراك — " + r.full_name,
          fields: [{
            key: "days", label: "المدة", type: "select", value: "30",
            options: [{ v: "30", t: "شهر" }, { v: "90", t: "3 شهور" }, { v: "180", t: "6 شهور" }, { v: "365", t: "سنة" }]
          },
          { key: "stype", label: "نوع الطالب", type: "select", value: E.studentTypeKey(r.student_type), options: TYPE_OPTIONS }],
          onSubmit: function (v, close) {
            var want = E.studentTypeKey(v.stype);
            return API.approveRequest(r.id, Number(v.days)).then(function (res) {
              /* لو المدرس غيّر النوع في نافذة التفعيل — أو الطلب قديم من غير نوع */
              var fix = (want && want !== E.studentTypeKey(r.student_type))
                ? API.updateStudent(res.student_id, { student_type: want }).catch(function () { return null; })
                : Promise.resolve(null);
              return fix.then(function () {
                close();
                showCodesModal("تم التفعيل", Object.assign({}, res, {
                  student_name: r.full_name,
                  parent_whatsapp: E.waNorm(r.parent_phone || r.phone),
                  student_type: want || E.studentTypeKey(r.student_type)
                }));
                screenStudents();
              });
            });
          }
        });
      };
    });
    box.querySelectorAll("[data-no]").forEach(function (b) {
      b.onclick = function () {
        var r = pending[+b.getAttribute("data-no")];
        if (!confirm("ترفض طلب " + r.full_name + "؟")) return;
        API.rejectRequest(r.id, null).then(function () { toast("تم الرفض"); screenStudents(); })
          .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
      };
    });
    box.querySelectorAll("[data-proof]").forEach(function (b) {
      b.onclick = function () {
        var r = pending[+b.getAttribute("data-proof")];
        API.fileUrl(r.proof_path).then(function (u) { if (u) window.open(u, "_blank"); })
          .catch(function () { toast("تعذّر فتح الصورة"); });
      };
    });
  }

  function editStudent(st, grades, id) {
    modal({
      title: "تعديل بيانات " + st.full_name,
      submit: "حفظ",
      fields: [
        { key: "name", label: "اسم الطالب", value: st.full_name },
        { key: "grade", label: "الصف", type: "select", value: st.grade_id, options: (grades || []).map(function (g) { return { v: g.id, t: g.name }; }) },
        { key: "stype", label: "نوع الطالب", type: "select", value: E.studentTypeKey(st.student_type), options: TYPE_OPTIONS },
        { key: "parent", label: "اسم ولي الأمر (اختياري)", value: st.parent_name || "" },
        { key: "pwa", label: "رقم واتساب ولي الأمر", type: "tel", value: st.parent_whatsapp || "", placeholder: "01012345678", hint: "بيتظبط لوحده على صيغة واتساب. سيبه فاضي لو مش عايز رقم." },
        { key: "swa", label: "رقم واتساب الطالب", type: "tel", value: st.student_whatsapp || "", placeholder: "01012345678", hint: "لو الطالب عنده واتساب. سيبه فاضي لو مش عنده." }
      ],
      onSubmit: function (v, close) {
        if (!v.name) { toast("اكتب اسم الطالب"); return; }
        var pwa = waNorm(v.pwa), swa = waNorm(v.swa);
        if (v.pwa && !pwa) { toast("رقم واتساب ولي الأمر مش مظبوط"); return; }
        if (v.swa && !swa) { toast("رقم واتساب الطالب مش مظبوط"); return; }
        return API.updateStudent(id, {
          full_name: v.name, grade_id: v.grade || null, parent_name: v.parent || "",
          parent_whatsapp: pwa || "", student_whatsapp: swa || "",
          student_type: E.studentTypeKey(v.stype)
        }).then(function () { close(); toast("تم الحفظ"); screenStudent(id); });
      }
    });
  }

  function screenStudent(id) {
    setTop("بيانات الطالب", "الحساب والاشتراك", "#/students");
    view.innerHTML = loadingHtml();
    Promise.all([API.listStudents(), API.listViews(id), API.listAttempts(id), API.listGrades()]).then(function (r) {
      var st = (r[0] || []).filter(function (x) { return x.id === id; })[0];
      var views = r[1] || [], attempts = r[2] || [], grades = r[3] || [];
      if (!st) { view.innerHTML = '<div class="error-box">الطالب مش موجود</div>'; return; }
      var g = grades.filter(function (x) { return x.id === st.grade_id; })[0];
      var stt = studentStatus(st);
      var d = daysLeft(st.expires_at);

      return API.listUnits(st.grade_id).then(function (units) {
        return API.listLessonsForUnits((units || []).map(function (u) { return u.id; }));
      }).then(function (lessons) {
        var titles = {};
        (lessons || []).forEach(function (l) { titles[l.id] = l.title; });

        var html = '<div class="section" style="padding-top:16px">' +
          '<div class="form-card"><div style="display:flex;align-items:center;gap:12px">' +
          '<div class="avatar" style="width:52px;height:52px;border-radius:16px;font-size:19px">' + esc(String(st.full_name).charAt(0)) + "</div>" +
          "<div><b style=\"font-size:16px\">" + esc(st.full_name) + "</b>" +
          '<div class="small muted">' + esc(g ? g.name : "بدون صف") + "</div></div>" +
          '<div style="margin-inline-start:auto;display:flex;gap:6px;align-items:center">' + typePill(st) + statusPill(st) + "</div></div>" +
          '<div class="kv"><span class="k">ولي الأمر</span><span class="v">' + esc(st.parent_name || "—") + "</span></div>" +
          '<div class="kv" style="margin-top:12px"><span class="k">واتساب ولي الأمر</span><span class="v" dir="ltr">' + esc(waShow(st.parent_whatsapp) || "—") + "</span>" +
          (waNorm(st.parent_whatsapp) ? '<button class="mini" data-copy="' + esc(waNorm(st.parent_whatsapp)) + '" title="نسخ الرقم">' + icon("copy", 14) + "</button>" : "") + "</div>" +
          '<div class="kv"><span class="k">واتساب الطالب</span><span class="v" dir="ltr">' + esc(waShow(st.student_whatsapp) || "—") + "</span>" +
          (waNorm(st.student_whatsapp) ? '<button class="mini" data-copy="' + esc(waNorm(st.student_whatsapp)) + '" title="نسخ الرقم">' + icon("copy", 14) + "</button>" : "") + "</div>" +
          '<div class="kv"><span class="k">نوع الطالب</span><span class="v">' + typePill(st) + "</span></div>" +
          '<div class="kv"><span class="k">نوع الاشتراك</span><span class="v">' + ((st.kind || "present") === "paid" ? "مدفوع" : "حضوري") + "</span></div>" +
          '<div style="margin-top:12px;display:flex;flex-wrap:wrap;gap:8px">' +
          waBtn(st.parent_whatsapp, waText(st, attempts[0] || null, titles[(attempts[0] || {}).lesson_id], g ? g.name : ""), "إشعار واتساب لولي الأمر", "واتساب ولي الأمر") +
          waBtn(st.student_whatsapp, waText(st, attempts[0] || null, titles[(attempts[0] || {}).lesson_id], g ? g.name : "", true), "رسالة واتساب للطالب", "واتساب الطالب") +
          "</div>" +
          '<div class="form-actions" style="margin-top:12px"><button class="btn btn-ghost btn-sm" id="editStudent">تعديل البيانات والأرقام</button></div>' +
          '<div class="kv"><span class="k">ينتهي في</span><span class="v">' + ((st.kind || "present") === "paid" ? esc(fmtDate(st.expires_at)) + (d !== null ? " (" + (d > 0 ? "باقي " + d + " يوم" : "منتهي") + ")" : "") : "دائم") + "</span></div>" +
          "</div></div>";

        html += '<div class="sec-head" style="padding:18px 16px 10px"><h2>الأكواد</h2></div>' +
          '<div class="section"><div class="form-card">' +
          '<div class="code-box"><span class="small muted">كود الطالب</span><code>' + esc(E.fmtCode(st.code)) + '</code><button class="mini" data-copy="' + esc(st.code) + '">' + icon("copy", 14) + "</button></div>" +
          '<div class="code-box"><span class="small muted">كود ولي الأمر</span><code>' + esc(E.fmtCode(st.parent_code)) + '</code><button class="mini" data-copy="' + esc(st.parent_code) + '">' + icon("copy", 14) + "</button></div>" +
          '<div class="form-actions" style="margin-top:12px"><button class="btn btn-ghost btn-sm" id="resetPin">إعادة تعيين الرقم السري</button>' +
          '<button class="btn btn-ghost btn-sm" id="clearSess">قفل الأجهزة</button></div>' +
          "</div></div>";

        html += '<div class="sec-head" style="padding:18px 16px 10px"><h2>الاشتراك</h2></div>' +
          '<div class="section"><div class="form-card">' +
          '<div class="small muted" style="margin-bottom:10px">التفعيل بيمدّد من آخر تاريخ (مش من النهاردة) لو لسه مفعّل.</div>' +
          '<div class="grid-2">' +
          '<button class="btn btn-primary btn-sm" data-sub="30">شهر</button>' +
          '<button class="btn btn-primary btn-sm" data-sub="90">3 شهور</button>' +
          '<button class="btn btn-primary btn-sm" data-sub="180">6 شهور</button>' +
          '<button class="btn btn-primary btn-sm" data-sub="365">سنة</button>' +
          "</div>" +
          '<button class="btn btn-ghost btn-block btn-sm" id="makePresent" style="margin-top:10px">تحويله لحضوري (دائم)</button>' +
          "</div></div>";

        html += '<div class="sec-head" style="padding:18px 16px 10px"><h2>النشاط</h2></div>' +
          '<div class="section"><div class="list">';
        if (!views.length && !attempts.length) {
          html += '<div class="empty"><span class="e-ico">' + icon("eye", 26) + "</span>لسه مفتحش أي درس.</div>";
        }
        E.groupViews(views).slice(0, 6).forEach(function (g) {
          html += '<div class="file-row"><div class="ico" style="background:var(--brand-soft);color:var(--brand-ink)">' + icon("book", 16) + "</div>" +
            '<div class="body"><b>' + esc(titles[g.lesson_id] || "درس") + "</b><span>آخر مرة " + esc(timeAgo(g.last)) +
            (g.count > 1 ? " · فتحه " + g.count + " مرات" : "") + "</span></div></div>";
        });
        attempts.slice(0, 6).forEach(function (a) {
          var pct = a.total ? Math.round(a.correct / a.total * 100) : 0;
          var col = pct >= 75 ? "var(--ok)" : pct >= 50 ? "var(--accent)" : "var(--danger)";
          html += '<div class="file-row"><div class="ico" style="background:var(--card-2);color:' + col + ';font-size:12px;font-weight:800">' + pct + "%</div>" +
            '<div class="body"><b>' + esc(titles[a.lesson_id] || "امتحان") + "</b><span>" + a.correct + " من " + a.total + " · " + esc(timeAgo(a.created_at)) + "</span></div>" +
            waBtn(st.parent_whatsapp, waText(st, a, titles[a.lesson_id], g ? g.name : "")) + "</div>";
        });
        html += "</div></div>";

        html += '<div class="section" style="margin-top:22px"><button class="btn btn-danger btn-block btn-sm" id="delStudent">حذف الطالب</button></div>';
        view.innerHTML = html;

        view.querySelectorAll("[data-copy]").forEach(function (b) {
          b.onclick = function () { copyText(b.getAttribute("data-copy")); };
        });
        view.querySelectorAll("[data-sub]").forEach(function (b) {
          b.onclick = function () {
            var days = Number(b.getAttribute("data-sub"));
            API.setSubscription(id, "paid", days).then(function (res) {
              toast("اتفعّل لحد " + fmtDate(res.expires_at));
              screenStudent(id);
            }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
          };
        });
        document.getElementById("makePresent").onclick = function () {
          if (!confirm("تحوّله لحضوري بكود دائم؟")) return;
          API.setSubscription(id, "present", 0).then(function () { toast("تم"); screenStudent(id); })
            .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
        document.getElementById("editStudent").onclick = function () { editStudent(st, grades, id); };
        document.getElementById("resetPin").onclick = function () {
          if (!confirm("توليد رقم سري جديد؟ القديم هيبقى مش شغال.")) return;
          API.resetPin(id).then(function (res) {
            showCodesModal("رقم سري جديد", {
              pin: res.pin, code: st.code, student_name: st.full_name, parent_name: st.parent_name,
              parent_whatsapp: st.parent_whatsapp
            });
          }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
        document.getElementById("clearSess").onclick = function () {
          if (!confirm("تقفل كل الأجهزة اللي داخلة بحساب الطالب؟")) return;
          API.clearSessions(id).then(function () { toast("تم"); }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
        document.getElementById("delStudent").onclick = function () {
          if (!confirm("تحذف حساب " + st.full_name + " وكل سجله؟")) return;
          API.deleteStudent(id).then(function () { toast("تم الحذف"); location.hash = "#/students"; })
            .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
      });
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">حصلت مشكلة: ' + esc(e.message || e) + "</div>";
    });
  }

  /* =========================================================
     المساعد الذكي — امتحان · مذكرة شرح · شهادة تقدير
     ========================================================= */
  var AI = {
    certs: [], certAttempts: [],
    tab: "exam",
    grades: [], lessons: [], students: [],
    exam: null, memo: null, cert: null,
    examTypes: { mcq: true, truefalse: true, essay: false },
    busy: false
  };

  function printCtx() {
    var cs = getComputedStyle(document.documentElement);
    return {
      site: (settings && settings.site_title) || "منصة التميز في العلوم",
      teacher: (settings && settings.teacher_name) || "د. عبد الرحمن مجاهد",
      headline: (settings && settings.headline) || "مدرس العلوم",
      brand: (cs.getPropertyValue("--brand") || "#0d9488").trim(),
      brandDark: (cs.getPropertyValue("--brand-dark") || "#0f766e").trim()
    };
  }

  function gradeOptions(sel) {
    return AI.grades.map(function (g) {
      return '<option value="' + esc(g.id) + '"' + (String(sel) === String(g.id) ? " selected" : "") + ">" +
        esc(g.name) + "</option>";
    }).join("");
  }

  function lessonOptions(sel) {
    if (!AI.lessons.length) return '<option value="">— اكتب الموضوع تحت —</option>';
    return '<option value="">— اختر الدرس —</option>' + AI.lessons.map(function (l) {
      return '<option value="' + esc(l.title) + '"' + (sel === l.title ? " selected" : "") + ">" + esc(l.title) + "</option>";
    }).join("");
  }

  /* دروس صف واحد: من وحداته */
  function lessonsOfGrade(gradeId) {
    if (!gradeId) return Promise.resolve([]);
    return API.listUnits(gradeId).then(function (units) {
      var ids = (units || []).map(function (u) { return u.id; });
      if (!ids.length) return [];
      return API.listLessonsForUnits(ids).then(function (ls) { return ls || []; });
    }).catch(function () { return []; });
  }

  function screenAssistant(tab) {
    AI.tab = tab || AI.tab || "exam";
    setTop("المساعد", "امتحانات · مذكرات · شهادات", "#/");
    view.innerHTML = loadingHtml();
    Promise.all([API.listGrades(), API.listStudents(), API.listCertificates().catch(function () { return []; })]).then(function (r) {
      AI.grades = r[0] || [];
      AI.students = r[1] || [];
      AI.certs = r[2] || [];
      var first = AI.grades[0];
      /* دروس الصف بتتجاب من وحداته — listLessons بتاخد رقم وحدة، ولو
         اتبعتلها رقم صف بترجع فاضية (كانت القايمة فاضية على طول). */
      return lessonsOfGrade(first ? first.id : null).then(function (ls) {
        AI.lessons = ls || [];
        drawAssistant();
      });
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">حصلت مشكلة: ' + esc(errMsg(e)) + "</div>";
    });
  }

  function drawAssistant() {
    var t = AI.tab;
    var tabs = '<div class="tabs">' +
      '<button class="tab' + (t === "exam" ? " active" : "") + '" data-aitab="exam">امتحان</button>' +
      '<button class="tab' + (t === "memo" ? " active" : "") + '" data-aitab="memo">مذكرة شرح</button>' +
      '<button class="tab' + (t === "cert" ? " active" : "") + '" data-aitab="cert">شهادة تقدير</button>' +
      "</div>";
    var body = t === "memo" ? memoTabHtml() : t === "cert" ? certTabHtml() : examTabHtml();
    view.innerHTML = '<div class="section" style="padding-top:16px">' + tabs + body + "</div>";
    bindAssistant();
  }

  function examTabHtml() {
    var types = [["mcq", "اختيار من متعدد"], ["truefalse", "صح وخطأ"], ["essay", "مقالي"]];
    var html = '<div class="form-card">' +
      '<div class="field"><label>الصف / المرحلة</label><select id="aiGrade">' + gradeOptions() + "</select></div>" +
      '<div class="field"><label>الدرس</label><select id="aiLesson">' + lessonOptions() + "</select></div>" +
      '<div class="field"><label>أو اكتب موضوع الدرس</label><input type="text" id="aiTopic" placeholder="مثال: التمثيل الضوئي"></div>' +
      '<div class="field-row"><div class="field"><label>عدد الأسئلة</label>' +
      '<input type="number" id="aiCount" min="3" max="20" step="1" value="10" dir="ltr"></div>' +
      '<div class="field"><label>الصعوبة</label><select id="aiDiff">' +
      '<option value="easy">سهل</option><option value="medium" selected>متوسط</option>' +
      '<option value="hard">متقدم</option></select></div></div>' +
      '<div class="field"><label>أنواع الأسئلة</label><div class="chips" style="padding:0">' +
      types.map(function (x) {
        return '<button type="button" class="chip' + (AI.examTypes[x[0]] ? " on" : "") + '" data-qtype="' + x[0] + '">' + x[1] + "</button>";
      }).join("") + "</div></div>" +
      '<button class="btn btn-primary btn-block" id="aiGenExam">توليد الامتحان</button>' +
      '<div class="hint" style="margin-top:10px">الامتحان بيتولد بنموذج إجابة، وتقدر تطبعه أو تحفظه PDF باسم المنصة واسمك.</div>' +
      "</div>";
    if (AI.exam) html += examPreviewHtml(AI.exam);
    return html;
  }

  function examPreviewHtml(ex) {
    var qs = ex.questions || [];
    var total = qs.reduce(function (s, q) { return s + (Number(q.points) > 0 ? Number(q.points) : 1); }, 0);
    var html = '<div class="form-card" style="margin-top:14px">' +
      '<div class="ai-res-head"><b>' + esc(ex.title || "الامتحان") + "</b>" +
      '<span class="pill">' + qs.length + " سؤال · " + total + " درجة</span></div>";
    qs.forEach(function (q, i) {
      html += '<div class="ai-q"><div class="ai-q-t"><span class="n">' + (i + 1) + "</span>" + esc(q.text) + "</div>";
      if (q.type === "mcq" && q.options) {
        html += '<div class="ai-opts">' + q.options.map(function (o) {
          var right = String(o).trim() === String(q.answer || "").trim();
          return '<span class="ai-opt' + (right ? " right" : "") + '">' + esc(o) + "</span>";
        }).join("") + "</div>";
      } else if (q.type === "truefalse") {
        html += '<div class="ai-opts"><span class="ai-opt right">' + esc(q.answer) + "</span></div>";
      } else {
        html += '<div class="ai-ans">' + esc(q.answer) + "</div>";
      }
      html += "</div>";
    });
    html += '<div class="form-actions" style="display:flex;gap:8px;margin-top:12px">' +
      '<button class="btn btn-primary" id="aiPrintExam" style="flex:1">طباعة الامتحان</button>' +
      '<button class="btn btn-ghost" id="aiPrintKey" style="flex:1">نموذج الإجابة</button></div>' +
      '<div class="form-actions" style="margin-top:8px">' +
      '<button class="btn btn-accent btn-block" id="aiSaveExam">حفظ الامتحان على درس</button></div>' +
      "</div>";
    return html;
  }

  function memoTabHtml() {
    var html = '<div class="form-card">' +
      '<div class="field"><label>الصف / المرحلة</label><select id="aiGradeM">' + gradeOptions() + "</select></div>" +
      '<div class="field"><label>الدرس</label><select id="aiLessonM">' + lessonOptions() + "</select></div>" +
      '<div class="field"><label>أو اكتب الموضوع</label><input type="text" id="aiTopicM" placeholder="مثال: دورة الماء في الطبيعة"></div>' +
      '<div class="field"><label>طول المذكرة</label><select id="aiLen">' +
      '<option value="short">مختصرة</option><option value="medium" selected>متوسطة</option>' +
      '<option value="long">مفصلة</option></select></div>' +
      '<button class="btn btn-primary btn-block" id="aiGenMemo">توليد المذكرة</button>' +
      '<div class="hint" style="margin-top:10px">المذكرة بتطلع بعنوان وأهداف وشرح مقسم وأمثلة وأسئلة تقييم — جاهزة للطباعة.</div>' +
      "</div>";
    if (AI.memo) html += memoPreviewHtml(AI.memo);
    return html;
  }

  function memoPreviewHtml(m) {
    var html = '<div class="form-card" style="margin-top:14px">' +
      '<div class="ai-res-head"><b>' + esc(m.title || "المذكرة") + '</b><span class="pill">مذكرة شرح</span></div>';
    if (m.objectives && m.objectives.length) {
      html += '<div class="ai-sub">الأهداف</div><ul class="ai-list">' +
        m.objectives.map(function (o) { return "<li>" + esc(o) + "</li>"; }).join("") + "</ul>";
    }
    (m.sections || []).forEach(function (s) {
      html += '<div class="ai-sec"><b>' + esc(s.heading || "") + "</b><p>" + esc(s.body || "") + "</p></div>";
    });
    if (m.examples && m.examples.length) {
      html += '<div class="ai-sub">أمثلة</div><ul class="ai-list">' +
        m.examples.map(function (e) { return "<li>" + esc(e) + "</li>"; }).join("") + "</ul>";
    }
    if (m.quick_questions && m.quick_questions.length) {
      html += '<div class="ai-sub">أسئلة سريعة</div>' + m.quick_questions.map(function (q, i) {
        return '<div class="ai-qa"><b>' + (i + 1) + ". " + esc(q.q) + '</b><span>' + esc(q.a) + "</span></div>";
      }).join("");
    }
    html += '<div class="form-actions" style="margin-top:12px">' +
      '<button class="btn btn-primary btn-block" id="aiPrintMemo">طباعة المذكرة</button></div>' +
      '<div class="form-actions" style="margin-top:8px">' +
      '<button class="btn btn-accent btn-block" id="aiSaveMemo">حفظ المذكرة على درس</button></div></div>';
    return html;
  }

  function gradeNameOf(id) {
    var g = (AI.grades || []).filter(function (x) { return x.id === id; })[0];
    return g ? g.name : "";
  }

  /* نص الدرجة: بيفضّل درجة المدرس النهائية، وبعدها الآلية */
  function attemptScoreText(a) {
    if (!a) return "";
    var total = a.points_total != null ? Number(a.points_total) : Number(a.total || 0);
    var got = a.review_points != null ? Number(a.review_points)
      : (a.points != null ? Number(a.points) : Number(a.correct || 0));
    if (!total) return "";
    return num1(got) + " من " + num1(total);
  }

  function certTabHtml() {
    var today = new Date();
    var iso = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    var d = AI.cert || {};
    var students = AI.students || [];
    var stOpts = '<option value="">— اكتب الاسم تحت (من غير ربط بحساب) —</option>' +
      students.map(function (st) {
        return '<option value="' + esc(st.id) + '"' + (d.student_id === st.id ? " selected" : "") + ">" +
          esc(st.full_name) + (st.grade_id ? " · " + esc(gradeNameOf(st.grade_id)) : "") + "</option>";
      }).join("");
    var html = '<div class="form-card">' +
      '<div class="field"><label>الطالب</label><select id="aiCertStudent">' + stOpts + "</select>" +
      '<div class="hint">لو اخترت طالب من حسابات المنصة، الشهادة بتتحفظ مربوطة بيه وبنتيجته.</div></div>' +
      '<div class="field"><label>النتيجة اللي اتكريم عليها (اختياري)</label>' +
      '<select id="aiCertAttempt"><option value="">— من غير ربط بنتيجة —</option></select>' +
      '<div class="hint">بتتحمّل نتايج الطالب اللي فوق.</div></div>' +
      '<div class="field"><label>اسم الطالب على الشهادة</label><input type="text" id="aiCertName" list="aiStudents" value="' + esc(d.name || "") + '" placeholder="اكتب اسم الطالب">' +
      '<datalist id="aiStudents">' + students.map(function (st) {
        return '<option value="' + esc(st.full_name) + '"></option>';
      }).join("") + "</datalist></div>" +
      '<div class="field-row"><div class="field"><label>الصف</label><input type="text" id="aiCertGrade" value="' + esc(d.grade || "") + '" placeholder="الصف الثاني الإعدادي"></div>' +
      '<div class="field"><label>المركز / الترتيب (اختياري)</label><input type="text" id="aiCertRank" value="' + esc(d.rank || "") + '" placeholder="المركز الأول"></div></div>' +
      '<div class="field"><label>سبب التكريم</label><textarea id="aiCertReason" placeholder="تقديرًا لـ ...">' +
      esc(d.reason || "تقديرًا لاجتهاده وتفوقه في مادة العلوم، وحصوله على الدرجة النهائية في امتحان الشهر.") + "</textarea></div>" +
      '<div class="field"><label>التاريخ</label><input type="date" id="aiCertDate" dir="ltr" value="' + esc(d.date || iso) + '"></div>' +
      '<button class="btn btn-primary btn-block" id="aiMakeCert">معاينة الشهادة</button>' +
      '<div class="hint" style="margin-top:10px">الشهادة مقاس A4 عرضي، جاهزة للطباعة أو الحفظ PDF.</div>' +
      "</div>";
    if (AI.cert) {
      html += '<div class="form-card" style="margin-top:14px"><div class="ai-res-head"><b>معاينة الشهادة</b>' +
        '<span class="pill">A4 عرضي</span></div>' +
        '<div class="cert-preview" id="certPreview"></div>' +
        '<div class="form-actions" style="margin-top:12px;display:flex;gap:8px">' +
        '<button class="btn btn-ghost" id="aiPrintCert" style="flex:1">طباعة</button>' +
        '<button class="btn btn-primary" id="aiSaveCert" style="flex:1">حفظ الشهادة</button></div>' +
        (AI.cert.student_id ? "" : '<div class="hint" style="margin-top:8px">الشهادة دي من غير ربط بطالب — لو عايزها تتسجل في سجل الشهادات، اختار الطالب من القايمة فوق.</div>') +
        "</div>";
    }
    /* سجل الشهادات المحفوظة */
    var certs = AI.certs || [];
    html += '<div class="sec-head" style="padding:18px 0 8px"><h2>سجل الشهادات</h2>' +
      '<span class="pill">' + certs.length + "</span></div>";
    if (!certs.length) {
      html += '<div class="empty" style="padding:18px">مفيش شهادات محفوظة لسه.</div>';
    } else {
      html += '<div class="list">';
      certs.forEach(function (c, i) {
        html += '<div class="file-row"><div class="ico">' + icon("user", 16) + '</div><div class="body">' +
          "<b>" + esc(c.student_name || "طالب") + "</b><span>" +
          esc(c.grade_name || "") + (c.score_text ? " · " + esc(c.score_text) : "") +
          (c.cert_date ? " · " + esc(mkDate(c.cert_date)) : "") + "</span></div>" +
          '<button class="mini" data-cert-print="' + i + '" aria-label="طباعة">' + icon("eye", 15) + "</button>" +
          '<button class="mini danger" data-cert-del="' + i + '" aria-label="حذف">' + icon("trash", 15) + "</button></div>";
      });
      html += "</div>";
    }
    return html;
  }

  function bindAssistant() {
    view.querySelectorAll("[data-aitab]").forEach(function (b) {
      b.onclick = function () {
        var t = b.getAttribute("data-aitab");
        if (t === AI.tab) return;
        AI.tab = t;
        drawAssistant();
      };
    });

    var gsel = document.getElementById("aiGrade") || document.getElementById("aiGradeM");
    if (gsel) {
      gsel.onchange = function () {
        var id = this.value;
        lessonsOfGrade(id).then(function (ls) {
          AI.lessons = ls || [];
          var lsel = document.getElementById("aiLesson") || document.getElementById("aiLessonM");
          if (lsel) lsel.innerHTML = lessonOptions();
        }).catch(function () {});
      };
    }

    view.querySelectorAll("[data-qtype]").forEach(function (c) {
      c.onclick = function () {
        var k = c.getAttribute("data-qtype");
        AI.examTypes[k] = !AI.examTypes[k];
        c.classList.toggle("on", AI.examTypes[k]);
      };
    });

    var ge = document.getElementById("aiGenExam");
    if (ge) ge.onclick = generateExam;
    var gm = document.getElementById("aiGenMemo");
    if (gm) gm.onclick = generateMemo;

    var pe = document.getElementById("aiPrintExam");
    if (pe) pe.onclick = function () {
      if (!AI.exam) return;
      AIPRINT.open(AIPRINT.exam(AI.exam, printCtx(), false));
    };
    var pk = document.getElementById("aiPrintKey");
    if (pk) pk.onclick = function () {
      if (!AI.exam) return;
      AIPRINT.open(AIPRINT.exam(AI.exam, printCtx(), true));
    };
    var pm = document.getElementById("aiPrintMemo");
    if (pm) pm.onclick = function () {
      if (!AI.memo) return;
      AIPRINT.open(AIPRINT.memo(AI.memo, printCtx()));
    };

    var se = document.getElementById("aiSaveExam");
    if (se) se.onclick = function () { saveAiExamToLesson(); };
    var sm = document.getElementById("aiSaveMemo");
    if (sm) sm.onclick = function () { saveAiMemoToLesson(); };

    var mc = document.getElementById("aiMakeCert");
    if (mc) mc.onclick = makeCert;
    var pc = document.getElementById("aiPrintCert");
    if (pc) pc.onclick = function () {
      if (!AI.cert) return;
      AIPRINT.open(AIPRINT.cert(AI.cert, printCtx()));
    };

    /* الشهادة: اختيار طالب من الحسابات، ونتيجته، والحفظ في السجل */
    var cs = document.getElementById("aiCertStudent");
    if (cs) {
      cs.onchange = function () {
        var st = (AI.students || []).filter(function (x) { return x.id === cs.value; })[0];
        var nameEl = document.getElementById("aiCertName");
        var gradeEl = document.getElementById("aiCertGrade");
        if (st) {
          if (nameEl) nameEl.value = st.full_name;
          if (gradeEl) gradeEl.value = gradeNameOf(st.grade_id);
          loadCertAttempts(st.id);
        } else {
          var at = document.getElementById("aiCertAttempt");
          if (at) at.innerHTML = '<option value="">— من غير ربط بنتيجة —</option>';
        }
      };
      if (AI.cert && AI.cert.student_id) loadCertAttempts(AI.cert.student_id);
    }
    var ca = document.getElementById("aiCertAttempt");
    if (ca) {
      ca.onchange = function () {
        var a = (AI.certAttempts || []).filter(function (x) { return x.id === ca.value; })[0];
        var reason = document.getElementById("aiCertReason");
        var score = attemptScoreText(a);
        if (a && reason) {
          var line = score ? ("وحصوله على " + score + " في امتحان " + mkDate(a.created_at)) : "";
          if (line) reason.value = "تقديرًا لاجتهاده وتفوقه في مادة العلوم، " + line + ".";
        }
      };
      if (AI.cert && AI.cert.attempt_id) ca.value = AI.cert.attempt_id;
    }
    var sc = document.getElementById("aiSaveCert");
    if (sc) sc.onclick = saveCert;
    view.querySelectorAll("[data-cert-print]").forEach(function (b) {
      b.onclick = function () {
        var c = (AI.certs || [])[+b.getAttribute("data-cert-print")];
        if (!c) return;
        AIPRINT.open(AIPRINT.cert({
          name: c.student_name, grade: c.grade_name, rank: c.rank,
          reason: c.reason, date: c.cert_date
        }, printCtx()));
      };
    });
    view.querySelectorAll("[data-cert-del]").forEach(function (b) {
      b.onclick = function () {
        var c = (AI.certs || [])[+b.getAttribute("data-cert-del")];
        if (!c || !confirm("تحذف شهادة «" + (c.student_name || "") + "» من السجل؟")) return;
        API.deleteCertificate(c.id).then(function () {
          toast("اتمسحت");
          screenAssistant("cert");
        }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
      };
    });
    if (AI.cert && AI.tab === "cert") renderCertPreview();
  }

  function generateExam() {
    if (AI.busy) return;
    var gradeId = document.getElementById("aiGrade").value;
    var g = AI.grades.filter(function (x) { return x.id === gradeId; })[0];
    var lessonSel = document.getElementById("aiLesson").value;
    var topic = document.getElementById("aiTopic").value.trim();
    var lesson = lessonSel || topic;
    if (!lesson) { toast("اختار الدرس أو اكتب الموضوع"); return; }
    var types = Object.keys(AI.examTypes).filter(function (k) { return AI.examTypes[k]; });
    if (!types.length) { toast("اختار نوع سؤال واحد على الأقل"); return; }
    var count = Math.max(3, Math.min(20, Number(document.getElementById("aiCount").value) || 10));
    var difficulty = document.getElementById("aiDiff").value;

    var btn = document.getElementById("aiGenExam");
    btn.disabled = true;
    btn.textContent = "جاري التوليد…";
    AI.busy = true;
    API.aiExam({
      grade: g ? g.name : "", lesson: lesson, count: count, types: types, difficulty: difficulty
    }).then(function (r) {
      AI.busy = false;
      AI.exam = r.exam;
      toast("الامتحان جاهز");
      drawAssistant();
    }).catch(function (e) {
      AI.busy = false;
      btn.disabled = false;
      btn.textContent = "توليد الامتحان";
      toast("مشكلة: " + errMsg(e));
    });
  }

  function generateMemo() {
    if (AI.busy) return;
    var gradeId = document.getElementById("aiGradeM").value;
    var g = AI.grades.filter(function (x) { return x.id === gradeId; })[0];
    var topic = document.getElementById("aiTopicM").value.trim() || document.getElementById("aiLessonM").value;
    if (!topic) { toast("اختار الدرس أو اكتب الموضوع"); return; }
    var btn = document.getElementById("aiGenMemo");
    btn.disabled = true;
    btn.textContent = "جاري الكتابة…";
    AI.busy = true;
    API.aiMemo({
      grade: g ? g.name : "", topic: topic, length: document.getElementById("aiLen").value
    }).then(function (r) {
      AI.busy = false;
      AI.memo = r.memo;
      toast("المذكرة جاهزة");
      drawAssistant();
    }).catch(function (e) {
      AI.busy = false;
      btn.disabled = false;
      btn.textContent = "توليد المذكرة";
      toast("مشكلة: " + errMsg(e));
    });
  }

  /* ---------------- حفظ امتحان/مذكرة المساعد على درس ----------------
     قبل كده المساعد كان بيطبع بس، والامتحان مش بيوصل للطلبة. دلوقتي بيتحفظ
     على الدرس اللي المدرس يختاره بالرقم (مش بالاسم). */
  function allLessonsForPick() {
    return API.listGrades().then(function (grades) {
      grades = grades || [];
      var gids = grades.map(function (g) { return g.id; });
      if (!gids.length) return { grades: grades, units: [], lessons: [] };
      return API.listUnitsForGrades(gids).then(function (units) {
        units = units || [];
        var uids = units.map(function (u) { return u.id; });
        if (!uids.length) return { grades: grades, units: units, lessons: [] };
        return API.listLessonsForUnits(uids).then(function (lessons) {
          return { grades: grades, units: units, lessons: lessons || [] };
        });
      });
    });
  }

  function pickLessonModal(title, onPick) {
    allLessonsForPick().then(function (data) {
      var grades = {}, units = {};
      data.grades.forEach(function (g) { grades[g.id] = g.name; });
      data.units.forEach(function (u) { units[u.id] = { title: u.title, grade: grades[u.grade_id] || "" }; });
      var list = data.lessons.filter(function (l) { return units[l.unit_id]; });
      if (!list.length) { toast("مفيش دروس في المنصة لسه — ضيف درس الأول"); return; }
      modal({
        title: title,
        fields: [{
          key: "lesson", label: "الدرس", type: "select", value: list[0].id,
          options: list.map(function (l) {
            var u = units[l.unit_id];
            return { v: l.id, t: (u.grade ? u.grade + " · " : "") + u.title + " · " + l.title };
          }),
          hint: "بيتحفظ على الدرس ده، والطالب بيشوفه في صفحة الدرس."
        }],
        submit: "حفظ",
        onSubmit: function (v, close) {
          var l = list.filter(function (x) { return x.id === v.lesson; })[0];
          if (!l) { toast("اختار درس"); return; }
          return onPick(l, close);
        }
      });
    }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
  }

  /* تحويل امتحان المساعد لنفس شكل أسئلة المنصة */
  function aiExamToRows(ex) {
    return (ex.questions || []).map(function (q) {
      var kind = q.type === "essay" ? "essay" : (q.type === "truefalse" ? "tf" : "mcq");
      var row = {
        text: String(q.text || "").trim(),
        kind: kind,
        options: kind === "tf" ? ["صح", "غلط"] : (q.options || []),
        answer: q.answer
      };
      if (kind === "essay") row.keywords = kwFromAnswer(q.answer);
      return row;
    }).filter(function (q) { return q.text; });
  }

  function saveAiExamToLesson() {
    if (!AI.exam) return;
    var rows = aiExamToRows(AI.exam);
    if (!rows.length) { toast("الامتحان مفيهوش أسئلة"); return; }
    pickLessonModal("حفظ الامتحان على درس", function (l, close) {
      return API.bookSaveExams({ id: l.id, title: l.title }, [{ title: AI.exam.title || ("امتحان " + l.title), questions: rows }])
        .then(function (saved) {
          close();
          var n = (saved || []).length;
          toast(n ? "الامتحان اتحفظ على «" + l.title + "» — الطالب هيشوفه" : "مفيش امتحان اتحفظ");
        });
    });
  }

  /* مذكرة المساعد بتيجي مقسمة (أهداف/أقسام/أمثلة/أسئلة)، وبنحولها لنفس صيغة
     المذكرة اللي EDU_MEMO بيعرضها ويطبعها. */
  function aiMemoToText(m) {
    var out = [];
    out.push("# " + String(m.title || "مذكرة").trim());
    if (m.objectives && m.objectives.length) {
      out.push("## أهداف الدرس");
      m.objectives.forEach(function (o) { out.push("- " + String(o).trim()); });
    }
    (m.sections || []).forEach(function (sec) {
      var h = String(sec.heading || "").trim();
      if (h) out.push("## " + h);
      String(sec.body || "").split(/\n+/).forEach(function (p) {
        var t = p.trim();
        if (t) out.push(t);
      });
    });
    if (m.examples && m.examples.length) {
      out.push("## أمثلة");
      m.examples.forEach(function (e) { out.push("- " + String(e).trim()); });
    }
    if (m.quick_questions && m.quick_questions.length) {
      out.push("## أسئلة سريعة");
      m.quick_questions.forEach(function (q) {
        out.push("- " + String(q.q || "").trim() + " (الإجابة: " + String(q.a || "").trim() + ")");
      });
    }
    return out.join("\n");
  }

  function saveAiMemoToLesson() {
    if (!AI.memo) return;
    var text = aiMemoToText(AI.memo);
    if (text.length < 40) { toast("المذكرة فاضية"); return; }
    pickLessonModal("حفظ المذكرة على درس", function (l, close) {
      return API.update("lessons", l.id, { memo: text }).then(function () {
        close();
        toast("المذكرة اتحفظت على «" + l.title + "» — الطالب هيشوفها في صفحة الدرس");
      });
    });
  }

  function makeCert() {
    var name = document.getElementById("aiCertName").value.trim();
    if (!name) { toast("اكتب اسم الطالب"); return; }
    var stSel = document.getElementById("aiCertStudent");
    var atSel = document.getElementById("aiCertAttempt");
    var stId = stSel ? stSel.value : "";
    var atId = atSel ? atSel.value : "";
    var at = (AI.certAttempts || []).filter(function (x) { return x.id === atId; })[0] || null;
    AI.cert = {
      name: name,
      grade: document.getElementById("aiCertGrade").value.trim(),
      rank: document.getElementById("aiCertRank").value.trim(),
      reason: document.getElementById("aiCertReason").value.trim(),
      date: document.getElementById("aiCertDate").value,
      student_id: stId || null,
      attempt_id: atId || null,
      score_text: attemptScoreText(at)
    };
    drawAssistant();
  }

  /* نتايج الطالب اللي الشهادة ممكن تتربط بيها */
  function loadCertAttempts(studentId) {
    var sel = document.getElementById("aiCertAttempt");
    if (!sel) return;
    sel.innerHTML = '<option value="">جاري التحميل…</option>';
    API.listAttempts(studentId).then(function (rows) {
      AI.certAttempts = rows || [];
      sel.innerHTML = '<option value="">— من غير ربط بنتيجة —</option>' +
        AI.certAttempts.map(function (a) {
          var score = attemptScoreText(a);
          return '<option value="' + esc(a.id) + '">' + esc(mkDate(a.created_at)) +
            (score ? " · " + esc(score) : "") + (a.needs_review ? " · مستنية تصحيح" : "") + "</option>";
        }).join("");
      if (AI.cert && AI.cert.attempt_id) sel.value = AI.cert.attempt_id;
    }).catch(function () {
      sel.innerHTML = '<option value="">— مش قادر أجيب النتايج —</option>';
    });
  }

  /* حفظ الشهادة: مربوطة بالطالب والنتيجة، وبتفضل في السجل للطباعة تاني */
  function saveCert() {
    if (!AI.cert) return;
    var name = (document.getElementById("aiCertName").value || "").trim();
    if (!name) { toast("اكتب اسم الطالب"); return; }
    var stSel = document.getElementById("aiCertStudent");
    var atSel = document.getElementById("aiCertAttempt");
    var row = {
      student_id: stSel && stSel.value ? stSel.value : null,
      attempt_id: atSel && atSel.value ? atSel.value : null,
      student_name: name,
      grade_name: (document.getElementById("aiCertGrade").value || "").trim() || null,
      rank: (document.getElementById("aiCertRank").value || "").trim() || null,
      reason: (document.getElementById("aiCertReason").value || "").trim() || null,
      score_text: AI.cert.score_text || null,
      cert_date: document.getElementById("aiCertDate").value || null
    };
    var btn = document.getElementById("aiSaveCert");
    if (btn) { btn.disabled = true; btn.textContent = "بنحفظ…"; }
    API.saveCertificate(row).then(function () {
      toast(row.student_id ? "الشهادة اتحفظت في سجل الطالب" : "الشهادة اتحفظت في السجل");
      return API.listCertificates().catch(function () { return AI.certs || []; });
    }).then(function (list) {
      AI.certs = list || [];
      AI.cert = null;
      drawAssistant();
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = "حفظ الشهادة"; }
      var msg = String((e && e.message) || "") + " " + String((e && e.data && e.data.message) || "");
      toast(/PGRST204|schema cache|does not exist|relation/i.test(msg)
        ? "جدول الشهادات لسه مش موجود — شغّل ملف supabase/upgrade-fixes-jan2027.sql في Supabase"
        : ("مشكلة: " + errMsg(e)));
    });
  }

  function renderCertPreview() {
    var box = document.getElementById("certPreview");
    if (!box) return;
    var html = AIPRINT.cert(AI.cert, printCtx());
    var f = document.createElement("iframe");
    f.setAttribute("scrolling", "no");
    f.style.cssText = "width:1123px;height:794px;border:0;transform-origin:top right;background:#fff";
    box.appendChild(f);
    f.srcdoc = html;
    function fit() {
      var w = box.clientWidth || 320;
      var s = w / 1123;
      f.style.transform = "scale(" + s + ")";
      box.style.height = Math.round(794 * s) + "px";
    }
    fit();
    if (!window.__certFit) {
      window.__certFit = true;
      window.addEventListener("resize", function () {
        var b2 = document.getElementById("certPreview");
        if (!b2) return;
        var fr = b2.querySelector("iframe");
        if (!fr) return;
        var sc = (b2.clientWidth || 320) / 1123;
        fr.style.transform = "scale(" + sc + ")";
        b2.style.height = Math.round(794 * sc) + "px";
      });
    }
  }

  /* ---------------- إعدادات المساعد داخل صفحة الإعدادات ---------------- */
  function fillAISettings() {
    var box = document.getElementById("aiSettings");
    if (!box) return;
    Promise.all([
      API.aiStatus().catch(function (e) { return { ok: false, error: errMsg(e) }; }),
      API.aiUsage().catch(function () { return null; })
    ]).then(function (r) {
      var st = r[0] || {};
      var us = r[1];
      var html = "";
      if (st.ok === false) {
        html += '<div class="alert-card danger" style="cursor:default"><span>' + icon("key", 18) + "</span>" +
          esc(st.error || "تعذّر قراءة حالة المفتاح") + "</div>";
      }
      html += '<div class="kv"><span class="k">الحالة</span><span class="v">' +
        (st.configured ? "المفتاح متسجل ✓ (ينتهي بـ " + esc(st.last4 || "----") + ")" : "مفيش مفتاح متسجل") +
        "</span></div>";
      html += '<div class="kv"><span class="k">الموديل</span><span class="v" dir="ltr" style="text-align:left">' +
        esc(st.model || "gemini-3.5-flash-lite") + "</span></div>";
      if (st.source) {
        html += '<div class="kv"><span class="k">مكان المفتاح</span><span class="v">' +
          (st.source === "secret" ? "أسرار دالة الحافة (الأفضل)" : "جدول ai_config") + "</span></div>";
      }
      if (us) {
        html += '<div class="kv"><span class="k">أسئلة النهاردة</span><span class="v">' +
          (us.total || 0) + " سؤال · حد الطالب " + (us.student_limit || 15) + " في اليوم</span></div>";
      }
      html += '<div class="field" style="margin-top:14px"><label>مفتاح Gemini</label>' +
        '<input type="password" id="aiKey" dir="ltr" autocomplete="off" placeholder="AIza…">' +
        '<div class="hint">الصقه هنا مرة واحدة واضغط «حفظ المفتاح». بيتخزن في قاعدة البيانات ومش بيظهر تاني، ' +
        "والطالب مش بيشوفه في أي حالة. تقدر تجيبه من aistudio.google.com/apikey.</div></div>" +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">' +
        '<button class="btn btn-primary" id="aiSaveKey">حفظ المفتاح</button>' +
        '<button class="btn btn-ghost" id="aiTestKey">اختبار المفتاح</button>' +
        (st.configured ? '<button class="btn btn-ghost" id="aiClearKey" style="grid-column:1/-1">حذف المفتاح</button>' : "") +
        "</div>" +
        '<div class="field" style="margin-top:14px"><label>حد الأسئلة اليومي للطالب</label>' +
        '<input type="number" id="aiLimit" min="1" max="100" dir="ltr" value="' + (st.student_limit || 15) + '">' +
        '<div class="hint">المدرس مش محدود. الحد ده بيحمي الحد المجاني بتاع Google.</div></div>' +
        '<button class="btn btn-ghost btn-block" id="aiSaveLimit">حفظ الحد</button>';
      box.innerHTML = html;

      var sk = document.getElementById("aiSaveKey");
      if (sk) sk.onclick = function () {
        var v = document.getElementById("aiKey").value.trim();
        if (!v) { toast("الصق المفتاح الأول"); return; }
        this.disabled = true;
        API.aiSaveKey(v).then(function () {
          toast("تم حفظ المفتاح");
          fillAISettings();
        }).catch(function (e) {
          toast("مشكلة: " + errMsg(e));
          sk.disabled = false;
        });
      };
      var tk = document.getElementById("aiTestKey");
      if (tk) tk.onclick = function () {
        this.disabled = true;
        var b = this;
        b.textContent = "جاري الاختبار…";
        API.aiTest().then(function (r) {
          toast("المفتاح شغال ✓ (" + (r.text || "تم") + ")");
          b.disabled = false; b.textContent = "اختبار المفتاح";
        }).catch(function (e) {
          toast("مشكلة: " + errMsg(e));
          b.disabled = false; b.textContent = "اختبار المفتاح";
        });
      };
      var ck = document.getElementById("aiClearKey");
      if (ck) ck.onclick = function () {
        if (!confirm("تحذف مفتاح Gemini؟ المساعد هيقف لحد ما تحط مفتاح جديد.")) return;
        API.aiClearKey().then(function () { toast("تم الحذف"); fillAISettings(); })
          .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
      };
      var sl = document.getElementById("aiSaveLimit");
      if (sl) sl.onclick = function () {
        API.aiSaveLimit(document.getElementById("aiLimit").value).then(function () {
          toast("تم حفظ الحد");
          fillAISettings();
        }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
      };
    });
  }

  /* ---------------- غرف المحادثة ---------------- */
  function screenChats() {
    setTop("المحادثات", "غرفة لكل صف", "#/");
    view.innerHTML = "";
    window.EDU_CHAT.mountRooms(view, {
      onOpen: function (gid) { location.hash = "#/chat/" + gid; }
    });
  }

  function screenChat(gradeId) {
    setTop("المحادثة", "غرفة الصف", "#/chats");
    view.innerHTML = "";
    window.EDU_CHAT.mount(view, {
      mode: "teacher",
      gradeId: gradeId,
      gradeName: "غرفة الصف",
      gradeSub: "المدرس — كل رسايل الصف هنا"
    });
    // اسم الصف الحقيقي (بيوصل بعد ما الغرف تتحمّل)
    API.chatRooms().then(function (rows) {
      var g = (rows || []).filter(function (x) { return x.grade_id === gradeId; })[0];
      if (!g) return;
      var n = document.getElementById("chName");
      if (n) n.textContent = g.grade_name;
      setTop("المحادثة", g.stage_name || "غرفة الصف", "#/chats");
    }).catch(function () {});
  }

  /* ---------------- مذكرات وامتحانات الصفوف ----------------
     الملفات دي مربوطة بالصف نفسه مش بدرس: المدرس بيرفع
     مذكرة شرح / مراجعة / أسئلة / امتحان، وكل طلبة الصف
     بيشوفوها ويحمّلوها من صفحة «مذكرات وامتحانات الصف». */
  /* آخر فصل اختاره المدرس وهو بيرفع مذكرة — بيفضل مختار */
  var MK_TERM = "term1";
  function mkKinds() { return window.EDU.MATERIAL_KINDS; }
  function mkOf(k) { return window.EDU.materialKind(k); }
  function mkCounts(list) {
    return mkKinds().map(function (k) {
      var n = list.filter(function (m) { return m.kind === k.key; }).length;
      return n ? n + " " + k.label : "";
    }).filter(function (x) { return !!x; }).join(" · ");
  }
  function mkDate(iso) {
    if (!iso) return "";
    try { return new Date(iso).toLocaleDateString("ar-EG", { day: "numeric", month: "long" }); }
    catch (e) { return String(iso).slice(0, 10); }
  }
  function mkErr(e) {
    var m = String((e && e.message) || e || "");
    if (/does not exist|schema cache|find the table|relation|PGRST/i.test(m)) {
      return "جدول مذكرات الصفوف لسه مش موجود في قاعدة البيانات — شغّل ملف supabase/upgrade-materials.sql في Supabase الأول";
    }
    return errMsg(e);
  }

  /* قايمة الصفوف: كل صف وكام ملف فيه */
  function screenMaterials() {
    setTop("مذكرات وامتحانات الصفوف", "شرح · مراجعة · أسئلة · امتحانات", "#/");
    view.innerHTML = loadingHtml();
    Promise.all([API.listStages(), API.listGrades(), API.listMaterials()]).then(function (r) {
      var stages = r[0] || [], grades = r[1] || [], mats = r[2] || [];
      function gradeRow(g) {
        var mine = mats.filter(function (m) { return m.grade_id === g.id; });
        return '<a class="row" href="#/grade/' + esc(g.id) + '/materials" style="text-decoration:none;color:inherit">' +
          '<div class="ico">' + icon("upload", 17) + "</div>" +
          '<div class="body"><b>' + esc(g.name) + "</b><span>" +
          (mine.length ? esc(mkCounts(mine)) : "لسه مفيش مذكرات — اضغط للرفع") + "</span></div>" +
          '<div class="arrow">' + icon("next", 18) + "</div></a>";
      }
      var html = '<div class="section" style="padding-top:14px">';
      if (!grades.length) html += '<div class="empty" style="padding:20px">ضيف صفوف الأول من «إدارة المحتوى».</div>';
      stages.forEach(function (st) {
        var gs = grades.filter(function (g) { return g.stage_id === st.id; });
        if (!gs.length) return;
        html += '<div class="section-title"><span class="dot"></span>' + esc(st.name) + "</div>";
        html += '<div class="list">' + gs.map(gradeRow).join("") + "</div>";
      });
      var orphans = grades.filter(function (g) {
        return !stages.some(function (st) { return st.id === g.stage_id; });
      });
      if (orphans.length) html += '<div class="list" style="margin-top:12px">' + orphans.map(gradeRow).join("") + "</div>";
      html += "</div>";
      html += '<div class="foot" style="margin-top:22px">المذكرات هنا بتظهر لكل طلبة الصف — مش جوه درس معيّن.</div>';
      view.innerHTML = html;
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">' + esc(mkErr(e)) + "</div>";
    });
  }

  /* مذكرات صف واحد: رفع + تعديل + إخفاء + حذف */
  function screenGradeMaterials(gradeId) {
    setTop("مذكرات الصف", "شرح · مراجعة · أسئلة · امتحانات · كتاب الأضواء", "#/materials");
    view.innerHTML = loadingHtml();
    Promise.all([API.getGrade(gradeId), API.listMaterials(gradeId)]).then(function (r) {
      var grade = r[0], mats = r[1] || [];
      if (!grade) { location.hash = "#/materials"; return; }
      setTop(grade.name, "مذكرات وامتحانات الصف", "#/materials");

      var html = '<div class="section" style="padding-top:14px">';

      /* رفع ملف جديد */
      html += '<div class="form-card" style="margin-bottom:16px">' +
        '<div class="field"><label>نوع الملف</label><div class="chips" id="mkChips" style="padding:0">' +
        mkKinds().map(function (k, i) {
          return '<button type="button" class="chip' + (i === 0 ? " on" : "") + '" data-mk="' + k.key + '">' + esc(k.label) + "</button>";
        }).join("") + "</div></div>" +
        '<div class="field"><label>الفصل الدراسي</label><select id="mkTerm">' +
        E.TERMS.map(function (t) {
          return '<option value="' + t.key + '"' + (t.key === MK_TERM ? " selected" : "") + ">" + esc(t.label) + "</option>";
        }).join("") + "</select></div>" +
        '<div class="field"><label>اسم الملف اللي هيظهر للطلبة (اختياري)</label>' +
        '<input type="text" id="mkTitle" placeholder="مثال: مراجعة الوحدة الأولى"></div>' +
        '<div class="up-box"><input type="file" id="mkFile" accept="application/pdf" multiple>' +
        '<label for="mkFile"><span class="ic">' + icon("upload", 22) + "</span>ارفع ملفات PDF (تقدر تختار أكتر من ملف مرة واحدة)</label>" +
        '<div class="hint" style="margin-top:6px">أقصى حجم 50 ميجا للملف · PDF بس · كل الملفات المختارة بتروح لنفس النوع والفصل اللي فوق</div></div>' +
        '<div id="mkProg" class="hint" style="margin-top:8px;display:none;white-space:pre-wrap"></div>' +
        "</div>";

      /* الملفات المرفوعة، مجمّعة بالنوع */
      mkKinds().forEach(function (k) {
        var mine = mats.filter(function (m) { return m.kind === k.key; });
        html += '<div class="sec-head" style="padding:6px 0 8px"><h2>' + esc(k.label) +
          '</h2><span class="pill">' + mine.length + "</span></div>";
        html += '<div class="list">';
        if (!mine.length) html += '<div class="empty" style="padding:16px">مفيش ملفات ' + esc(k.label) + " لسه.</div>";
        mine.forEach(function (m) {
          var i = mats.indexOf(m);
          var stamp = m.branded_path
            ? '<i class="pill okp">نسخة موسومة</i>'
            : (m.stamp_status === "failed" ? '<i class="pill warn">الوسم ما اتعملش</i>' : "");
          html += '<div class="file-row" style="flex-wrap:wrap">' +
            '<div class="ico">PDF</div>' +
            '<div class="body"><b>' + esc(m.title) + "</b><span>" +
            esc(E.termShort(m.term)) +
            (m.size_bytes ? " · " + E.fmtSize(m.size_bytes) : "") +
            (mkDate(m.created_at) ? " · " + esc(mkDate(m.created_at)) : "") +
            (m.is_published === false ? " · مخفي" : "") +
            (stamp ? " " + stamp : "") +
            (m.stamp_status === "failed" && m.stamp_error ? " · " + esc(m.stamp_error) : "") +
            "</span></div>" +
            '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;width:100%;justify-content:flex-end">' +
              (m.kind === "book"
                ? '<button class="mini-btn" data-mbopen="' + i + '">' + icon("eye", 13) + " افتح الكتاب</button>"
                : (m.branded_path
                  ? '<button class="mini-btn" data-mopen="' + i + '">' + icon("eye", 13) + " افتح الموسومة</button>" +
                    '<button class="mini" data-mdl="' + i + '" title="نزّل النسخة الموسومة" aria-label="تنزيل النسخة الموسومة">' + icon("download", 15) + "</button>"
                  : '<button class="mini-btn" data-mstamp="' + i + '">' + icon("stamp", 13) + " اعمل نسخة موسومة</button>")) +
              '<button class="mini" data-meye="' + i + '" title="' +
              (m.is_published === false ? "إظهار للطلبة" : "إخفاء عن الطلبة") + '" aria-label="إظهار أو إخفاء">' +
              icon("eye", 15) + "</button>" +
              '<button class="mini" data-medit="' + i + '" aria-label="تعديل">' + icon("pen", 15) + "</button>" +
              '<button class="mini danger" data-mdel="' + i + '" aria-label="حذف">' + icon("trash", 15) + "</button>" +
            "</div></div>";
        });
        html += "</div>";
      });
      html += '<div class="foot" style="margin-top:22px">أي ملف ترفعه هنا بيظهر لكل طلبة ' + esc(grade.name) + " فورًا، والطالب بيفتح النسخة الموسومة " +
        "(اسم المنصة والعلامة المائية على كل صفحة) جوه المنصة من غير تحميل.</div>";
      html += "</div>";
      view.innerHTML = html;

      /* الفصل المختار بيفضل محفوظ للرفعة اللي بعدها */
      var termInput = document.getElementById("mkTerm");
      if (termInput) termInput.onchange = function () { MK_TERM = E.termKey(termInput.value); };

      /* اختيار النوع */
      var picked = "explain";
      view.querySelectorAll("[data-mk]").forEach(function (b) {
        b.onclick = function () {
          picked = b.getAttribute("data-mk");
          view.querySelectorAll("[data-mk]").forEach(function (x) { x.classList.toggle("on", x === b); });
        };
      });

      /* الرفع — ملفات متعددة: واحد ورا التاني على نفس النوع والفصل */
      var fileInput = document.getElementById("mkFile");
      var progBox = document.getElementById("mkProg");
      var busy = false;

      function normTitle(s) {
        return String(s == null ? "" : s)
          .replace(/[أإآ]/g, "ا")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();
      }
      function setProg(txt) {
        if (!progBox) return;
        progBox.style.display = txt ? "" : "none";
        progBox.textContent = txt || "";
      }

      fileInput.onchange = function () {
        if (busy) return;
        var files = Array.prototype.slice.call(fileInput.files || []);
        if (!files.length) return;

        var termSel = E.termKey((document.getElementById("mkTerm") || {}).value);
        MK_TERM = termSel;
        var titleInput = document.getElementById("mkTitle");
        var singleTitle = (titleInput && titleInput.value || "").trim();
        var kind = picked;

        var okCount = 0, skipCount = 0, failList = [];
        var usedTitles = mats.map(function (m) { return normTitle(m.title); });
        var pos = nextPos(mats);
        var idx = 0;

        busy = true;
        fileInput.disabled = true;
        setProg("جاري الرفع… 0 من " + files.length);

        function finish() {
          busy = false;
          fileInput.disabled = false;
          fileInput.value = "";
          var msg = "خلص: " + okCount + " ملف اترفع";
          if (skipCount) msg += " · " + skipCount + " موجود قبل كده واتخطى";
          if (failList.length) msg += " · " + failList.length + " فشل: " + failList.join("، ");
          setProg(msg);
          toast(msg.length > 140 ? msg.slice(0, 140) + "…" : msg);
          if (okCount) screenGradeMaterials(gradeId);
          else if (titleInput) titleInput.value = "";
        }

        function next() {
          if (idx >= files.length) return finish();
          var f = files[idx];
          idx++;
          setProg("جاري الرفع… " + idx + " من " + files.length + " — " + f.name);

          if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") { failList.push(f.name + " (مش PDF)"); return next(); }
          if (f.size > 50 * 1024 * 1024) { failList.push(f.name + " (أكبر من 50 ميجا)"); return next(); }

          var title = (files.length === 1 && singleTitle) ? singleTitle : f.name.replace(/\.pdf$/i, "");
          if (usedTitles.indexOf(normTitle(title)) >= 0) { skipCount++; return next(); }

          API.upload(f, kind === "book" ? "books" : "materials", kind === "book" ? E.BUCKET_BOOKS : null).then(function (path) {
            return API.create("grade_materials", {
              grade_id: gradeId, kind: kind, title: title, storage_path: path,
              size_bytes: f.size, is_published: true, position: pos, term: termSel
            }).then(function (row) {
              okCount++;
              usedTitles.push(normTitle(title));
              pos++;
              mats.push(row);
              /* كتاب الأضواء بيفضل زي ما هو في مخزنه الخاص — من غير نسخة موسومة */
              if (kind === "book") return "book";
              return stampMaterial(row).catch(function () { return "failed"; });
            }, function (err) {
              /* لو الصف ما اتسجلش، بنمسح الملف من نفس المخزن اللي اترفع فيه */
              return API.deleteStorage(path, kind === "book" ? E.BUCKET_BOOKS : null).catch(function () {}).then(function () { throw err; });
            });
          }).then(function () {
            next();
          }).catch(function (e) {
            failList.push(f.name + " (" + String(mkErr(e) || "").replace(/\s+/g, " ").slice(0, 60) + ")");
            next();
          });
        }

        next();
      };

      /* إظهار / إخفاء */
      view.querySelectorAll("[data-meye]").forEach(function (el) {
        el.onclick = function () {
          var m = mats[+el.getAttribute("data-meye")];
          var makeVisible = m.is_published === false;
          API.update("grade_materials", m.id, { is_published: makeVisible })
            .then(function () { toast(makeVisible ? "بقى ظاهر للطلبة" : "اتخفى عن الطلبة"); screenGradeMaterials(gradeId); })
            .catch(function (e) { toast("مشكلة: " + mkErr(e)); });
        };
      });

      /* تعديل الاسم والنوع */
      view.querySelectorAll("[data-medit]").forEach(function (el) {
        el.onclick = function () {
          var m = mats[+el.getAttribute("data-medit")];
          modal({
            title: "تعديل الملف",
            fields: [
              { key: "title", label: "اسم الملف اللي هيظهر للطلبة", value: m.title },
              { key: "kind", label: "النوع", type: "select", value: m.kind,
                options: mkKinds().map(function (k) { return { v: k.key, t: k.label }; }) },
              { key: "term", label: "الفصل الدراسي", type: "select", value: E.termOf(m),
                options: E.TERMS.map(function (t) { return { v: t.key, t: t.label }; }) }
            ],
            onSubmit: function (v, close) {
              if (!v.title) { toast("اكتب اسم الملف"); return; }
              return API.update("grade_materials", m.id, { title: v.title, kind: v.kind, term: E.termKey(v.term) })
                .then(function () { close(); toast("تم"); screenGradeMaterials(gradeId); });
            }
          });
        };
      });

      /* النسخة الموسومة: فتح / تنزيل / إعادة المحاولة */
      view.querySelectorAll("[data-mopen]").forEach(function (el) {
        el.onclick = function () {
          var m = mats[+el.getAttribute("data-mopen")];
          openStored(m.branded_path, m.title);
        };
      });
      view.querySelectorAll("[data-mbopen]").forEach(function (el) {
        el.onclick = function () {
          var m = mats[+el.getAttribute("data-mbopen")];
          openStored(m.storage_path, m.title, E.BUCKET_BOOKS);
        };
      });
      view.querySelectorAll("[data-mdl]").forEach(function (el) {
        el.onclick = function () {
          var m = mats[+el.getAttribute("data-mdl")];
          downloadStored(m.branded_path, (m.title || "ملف") + " — نسخة موسومة");
        };
      });
      view.querySelectorAll("[data-mstamp]").forEach(function (el) {
        el.onclick = function () {
          var m = mats[+el.getAttribute("data-mstamp")];
          el.disabled = true;
          toast("بنعمل النسخة الموسومة…");
          stampMaterial(m).then(function (res) {
            if (res === "stamped") toast("النسخة الموسومة جاهزة");
            else toast("الوسم ما اتعملش: " + res);
            screenGradeMaterials(gradeId);
          });
        };
      });

      /* حذف */
      view.querySelectorAll("[data-mdel]").forEach(function (el) {
        el.onclick = function () {
          var m = mats[+el.getAttribute("data-mdel")];
          if (!confirm("تحذف «" + m.title + "»؟ الطلبة مش هيشوفوه تاني.")) return;
          API.remove("grade_materials", m.id).then(function () {
            return API.deleteStorage(m.storage_path, m.kind === "book" ? E.BUCKET_BOOKS : null).catch(function () {});
          }).then(function () {
            if (m.branded_path) return API.deleteStorage(m.branded_path).catch(function () {});
          }).then(function () { toast("تم الحذف"); screenGradeMaterials(gradeId); })
            .catch(function (e) { toast("مشكلة: " + mkErr(e)); });
        };
      });
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">' + esc(mkErr(e)) + "</div>";
    });
  }

  /* فتح أو تنزيل ملف من التخزين (الروابط موقّعة، فبنطلبها وقت الضغط) */
  function openStored(path, title, bucket) {
    if (!path) { toast("مفيش ملف"); return; }
    toast("بنجهّز الملف…");
    API.fileUrl(path, bucket).then(function (url) {
      if (!url) throw new Error("الملف مش متاح");
      var w = window.open(url, "_blank");
      if (!w) throw new Error("المتصفح منع فتح التاب — جرّب تنزيله");
    }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
  }

  function downloadStored(path, title, bucket) {
    if (!path) { toast("مفيش ملف"); return; }
    toast("بنجهّز التنزيل…");
    API.fileUrl(path, bucket).then(function (url) {
      if (!url) throw new Error("الملف مش متاح");
      return fetch(url, { cache: "force-cache" }).then(function (r) {
        if (!r.ok) throw new Error("تعذّر تحميل الملف (" + r.status + ")");
        return r.blob();
      });
    }).then(function (blob) {
      var a = document.createElement("a");
      var u = URL.createObjectURL(blob);
      a.href = u;
      a.download = String(title || "ملف").replace(/[\\/:*?"<>|]/g, " ") + ".pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 5000);
    }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
  }

  /* النسخة الموسومة لمذكرات وامتحانات الصف.
     الأصل ما بيتغيّرش، والنسخة بتتحفظ في branded/ وبتتحط في branded_path.
     لو الوسم فشل، الملف بيفضل مرفوع وشغال والسبب بيتسجل عشان المدرس يعيد. */
  function stampMaterial(m) {
    if (!window.EDU_BOOK || !window.EDU_BOOK.stampImages) return Promise.resolve("no-book");
    var name = (settings && (settings.watermark_text || settings.site_title)) || "منصة التميز في العلوم";
    var sub = (settings && settings.teacher_name) || "";
    var imgs = window.EDU_BOOK.stampImages(name, sub);
    return API.stampPdf(m.storage_path, imgs.mark, imgs.footer, 0.12).then(function (r) {
      if (!r || r.ok === false) throw new Error((r && r.error) || "الوسم ما اتعملش");
      return API.update("grade_materials", m.id, {
        branded_path: r.path, stamp_status: "stamped", stamp_error: null, page_count: r.pages || null
      }).then(function () { return "stamped"; });
    }).catch(function (e) {
      var why = String((e && e.message) || e);
      var msg = String((e && e.message) || "") + " " + String((e && e.data && e.data.message) || "");
      if (/PGRST204|schema cache|column .* does not exist/i.test(msg)) {
        why = "قاعدة البيانات لسه مش متعرّفة على النسخة الموسومة — شغّل ملف supabase/upgrade-fixes-jan2027.sql";
      }
      return API.update("grade_materials", m.id, { stamp_status: "failed", stamp_error: why })
        .catch(function () { return null; })
        .then(function () { return why; });
    });
  }

  /* ---------------- مذكرات كمصدر (PDF) ----------------
     المدرس بيرفع مذكرة على الدرس أو الوحدة:
       - بنقرا نصها في المتصفح (pdf.js) وبيتخزن كمصدر لتوليد الامتحانات.
       - بنفصل الأسئلة عن إجاباتها بنداء واحد؛ الإجابات للمدرس بس.
       - بنعمل نسخة موسومة من الـPDF نفسه (اسم المنصة + العلامة المائية)
         في دالة الحافة stamp، والأصل ما بيتغيّرش.
     الطالب بيشوف الأسئلة بس (من غير إجابات) لو المدرس نشرها. */
  function kwFromAnswer(t) {
    var stop = ["اللي", "التي", "الذي", "عندما", "لان", "حتي", "لكن", "كذلك", "ايضا",
      "هذا", "هذه", "ذلك", "تلك", "يكون", "تكون", "يحدث", "من", "في", "علي", "عن", "مع",
      "الي", "او", "ثم", "قد", "ما", "لا", "ان", "هو", "هي"];
    var out = [];
    String(t || "").split(/[^\u0621-\u064Aa-zA-Z0-9]+/).forEach(function (w) {
      var n = E.qNorm ? E.qNorm(w) : w;
      if (n.length < 4 || stop.indexOf(n) > -1) return;
      if (out.some(function (x) { return (E.qNorm ? E.qNorm(x) : x) === n; })) return;
      out.push(w);
    });
    return out.slice(0, 6);
  }

  function sourcesPanel(owner, hostId) {
    var host = document.getElementById(hostId);
    if (!host) return;
    API.listSources(owner).then(function (list) {
      var rows = list || [];
      var html = '<p class="small muted" style="margin-bottom:10px;line-height:1.9">' +
        "ارفع مذكرة PDF (أسئلة أو شرح): المنصة بتقرا نصها وتستخدمه كمصدر للامتحانات، وبتعمل نسخة موسومة باسم المنصة. " +
        "ولو فيها إجابات، بتتفصل وتتحفظ للمدرس بس — الطالب بيشوف الأسئلة لوحده. " +
        "أسئلة الرسم بتتولد من صفحات المذكرة نفسها.</p>";

      if (!rows.length) html += '<div class="empty" style="padding:16px">مفيش مذكرات مرفوعة هنا.</div>';

      rows.forEach(function (src, i) {
        var qs = Array.isArray(src.questions) ? src.questions : [];
        var withA = qs.filter(function (q) { return q && q.answer; }).length;
        var line = qs.length
          ? (qs.length === 1 ? "سؤال واحد" : (qs.length === 2 ? "سؤالين" : qs.length + (qs.length <= 10 ? " أسئلة" : " سؤال"))) +
            (withA ? " · " + withA + " بإجابة محفوظة" : " · من غير إجابات")
          : "لسه ما اتفصلتش أسئلة";
        html += '<div class="rv-item">' +
          '<div class="rv-head"><b>' + esc(src.title || "مذكرة") + "</b>" +
            '<span class="pill">' + (src.page_count ? src.page_count + " صفحة" : "PDF") + "</span>" +
            (src.is_published ? '<span class="pill okp">أسئلتها ظاهرة للطالب</span>' : "") +
            (src.branded_path ? '<span class="pill okp">نسخة موسومة</span>' : "") +
            (src.status === "stamp_failed" ? '<span class="pill warn">الوسم ما اتعملش</span>' : "") +
          "</div>" +
          '<div class="small muted" style="margin-bottom:8px">' + esc(line) +
            (src.answers_found ? " · فيها إجابات" : "") + "</div>" +
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
            '<button class="mini-btn" data-src-qs="' + i + '">' + icon("eye", 14) + " الأسئلة</button>" +
            '<button class="mini-btn" data-src-split="' + i + '">' + icon("pen", 14) + " فصل الإجابات</button>" +
            '<button class="mini-btn" data-src-exam="' + i + '">' + icon("quiz", 14) + " امتحان من المذكرة</button>" +
            (withA ? '<button class="mini-btn" data-src-add="' + i + '">' + icon("plus", 14) + " ضيف لامتحان</button>" : "") +
            '<button class="mini-btn" data-src-stamp="' + i + '">' + icon("upload", 14) + " نسخة موسومة</button>" +
            (src.branded_path ? '<button class="mini-btn" data-src-open="' + i + '">' + icon("eye", 14) + " افتح الموسومة</button>" : "") +
            '<button class="mini-btn" data-src-pub="' + i + '">' + (src.is_published ? "اخفي الأسئلة" : "انشر الأسئلة للطالب") + "</button>" +
            '<button class="mini danger" data-src-del="' + i + '">' + icon("trash", 14) + "</button>" +
          "</div></div>";
      });

      html += '<div class="up-box" style="margin-top:10px"><input type="file" id="srcFile" accept="application/pdf,.pdf">' +
        '<label for="srcFile"><span class="ic">' + icon("upload", 22) + "</span>ارفع مذكرة PDF كمصدر</label>" +
        '<div class="hint" style="margin-top:6px">لو الملف صور مسكانر، بنستخرج النص منه تلقائيًا (أول ١٥ صفحة).</div></div>';

      host.innerHTML = html;

      var f = document.getElementById("srcFile");
      if (f) f.onchange = function () {
        var file = f.files && f.files[0];
        if (!file) return;
        if (file.size > 40 * 1024 * 1024) { toast("الملف أكبر من ٤٠ ميجا"); return; }
        uploadSource(owner, file);
      };

      host.querySelectorAll("[data-src-qs]").forEach(function (b) {
        b.onclick = function () { showSourceQuestions(rows[+b.getAttribute("data-src-qs")]); };
      });
      host.querySelectorAll("[data-src-split]").forEach(function (b) {
        b.onclick = function () { splitSource(rows[+b.getAttribute("data-src-split")], owner); };
      });
      host.querySelectorAll("[data-src-exam]").forEach(function (b) {
        b.onclick = function () { examFromSource(rows[+b.getAttribute("data-src-exam")], owner); };
      });
      host.querySelectorAll("[data-src-add]").forEach(function (b) {
        b.onclick = function () { addMemoQuestions(rows[+b.getAttribute("data-src-add")], owner); };
      });
      host.querySelectorAll("[data-src-stamp]").forEach(function (b) {
        b.onclick = function () { stampSource(rows[+b.getAttribute("data-src-stamp")], owner); };
      });
      host.querySelectorAll("[data-src-open]").forEach(function (b) {
        b.onclick = function () {
          var src = rows[+b.getAttribute("data-src-open")];
          openStored(src.branded_path, src.title);
        };
      });
      host.querySelectorAll("[data-src-pub]").forEach(function (b) {
        b.onclick = function () {
          var src = rows[+b.getAttribute("data-src-pub")];
          if (!src.questions || !src.questions.length) { toast("افصل الأسئلة الأول"); return; }
          API.updateSource(src.id, { is_published: !src.is_published })
            .then(function () { sourcesPanel(owner, hostId); })
            .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
      });
      host.querySelectorAll("[data-src-del]").forEach(function (b) {
        b.onclick = function () {
          var src = rows[+b.getAttribute("data-src-del")];
          if (!confirm("تحذف المذكرة «" + (src.title || "") + "»؟ الملف نفسه بيفضل على التخزين.")) return;
          API.deleteSource(src.id).then(function () { sourcesPanel(owner, hostId); })
            .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
      });
    }).catch(function (e) {
      var m = String((e && e.message) || "") + " " + String((e && e.data && e.data.message) || "");
      host.innerHTML = /PGRST204|schema cache|does not exist/i.test(m)
        ? '<div class="error-box">قاعدة البيانات لسه مش متعرّفة على مذكرات المصدر — شغّل ملف supabase/upgrade-memo-sources.sql في Supabase وبعدها حدّث الصفحة.</div>'
        : '<div class="error-box">' + esc(errMsg(e)) + "</div>";
    });
  }

  /* مذكرة مسكانر (مفيش نص): بنرسم الصفحات ونبعتها للاستخراج ٣ صفحات
     في المرة، وبنجمع النص. أول ١٥ صفحة — الباقي نادر في مذكرة درس. */
  function memoOcr(doc) {
    if (!window.EDU_BOOK || !window.EDU_BOOK.pageImages) {
      return Promise.reject(new Error("ملف book.js مش محمّل"));
    }
    var total = Math.min(doc.pageCount || 1, 15);
    var nums = [];
    for (var i = 1; i <= total; i++) nums.push(i);
    var parts = [];
    var chain = Promise.resolve();
    var chunks = [];
    for (var k = 0; k < nums.length; k += 3) chunks.push(nums.slice(k, k + 3));
    chunks.forEach(function (chunk, ci) {
      chain = chain.then(function () {
        toast("بنستخرج نص الصفحات " + chunk[0] + "–" + chunk[chunk.length - 1] + " (" + (ci + 1) + "/" + chunks.length + ")…");
        return window.EDU_BOOK.pageImages(chunk, doc.pdf).then(function (imgs) {
          if (!imgs || !imgs.length) return null;
          return API.aiOcr({ pages: imgs }).then(function (r) {
            ((r && r.pages) || []).forEach(function (p) {
              if (p && p.text) parts.push(String(p.text).trim());
            });
          });
        });
      });
    });
    return chain.then(function () { return parts.filter(Boolean).join("\n"); });
  }

  function uploadSource(owner, file) {
    if (!window.EDU_BOOK || !window.EDU_BOOK.readPdf) { toast("ملف book.js مش محمّل"); return; }
    toast("بنقرا الملف…");
    window.EDU_BOOK.readPdf(file).then(function (doc) {
      var flat = String(doc.text || "").replace(/\s+/g, " ").trim();
      /* نص قليل جدًا معناها مذكرة مسكانر: بنستخرج النص من صور الصفحات */
      var textP = flat.length >= 80
        ? Promise.resolve(doc.text)
        : memoOcr(doc).then(function (txt) {
            if (String(txt || "").replace(/\s+/g, " ").trim().length < 40) {
              throw new Error("المذكرة صور ومقدرناش نستخرج منها نص واضح — جرّب صور أوضح أو نسخة فيها نص");
            }
            return txt;
          });
      return textP.then(function (txt) {
        return API.upload(file, "pdfs").then(function (path) {
          return API.saveSource({
            lesson_id: owner.kind === "lesson" ? owner.id : null,
            unit_id: owner.kind === "unit" ? owner.id : null,
            title: file.name.replace(/\.pdf$/i, ""),
            storage_path: path,
            page_count: doc.pageCount,
            text: txt,
            status: "new",
            is_published: false
          });
        });
      });
    }).then(function () {
      toast("اتحفظت المذكرة");
      sourcesPanel(owner, owner.kind === "unit" ? "unitSrcBox" : "srcBox");
    }).catch(function (e) {
      var m = String((e && e.message) || "") + " " + String((e && e.data && e.data.message) || "");
      if (/PGRST204|schema cache|does not exist/i.test(m)) {
        toast("قاعدة البيانات لسه مش متعرّفة على مذكرات المصدر — شغّل ملف supabase/upgrade-memo-sources.sql");
        return;
      }
      toast("مشكلة: " + errMsg(e));
    });
  }

  function showSourceQuestions(src) {
    var qs = Array.isArray(src.questions) ? src.questions : [];
    var back = document.createElement("div");
    back.className = "modal-backdrop";
    back.innerHTML = '<div class="modal" style="max-width:640px"><h3>' + esc(src.title || "مذكرة") + "</h3>" +
      '<div class="small muted" style="margin-bottom:10px">' + (qs.length ? qs.length + " سؤال — الإجابات دي للمدرس بس" : "لسه ما اتفصلتش أسئلة") + "</div>" +
      '<div style="max-height:60vh;overflow:auto">' +
      (qs.length ? qs.map(function (q, i) {
        return '<div class="q-req"><div class="q-req-h">سؤال ' + (i + 1) +
          (q.page ? '<span class="q-pts">صفحة ' + esc(String(q.page)) + "</span>" : "") + "</div>" +
          '<div class="q-req-p">' + esc(q.text || "") + "</div>" +
          rvAns("الإجابة", q.answer, true) + "</div>";
      }).join("") : '<div class="empty">مفيش أسئلة</div>') +
      "</div>" +
      '<div class="form-actions"><button class="btn btn-primary" id="srcQsClose">تمام</button></div></div>';
    document.body.appendChild(back);
    back.querySelector("#srcQsClose").onclick = function () { back.remove(); };
    back.addEventListener("click", function (e) { if (e.target === back) back.remove(); });
  }

  function splitSource(src, owner) {
    if (!window.EDU_BOOK || !window.EDU_BOOK.memoQuestions) { toast("ملف book.js مش محمّل"); return; }
    toast("بنفصل الأسئلة عن الإجابات…");
    window.EDU_BOOK.memoQuestions(src.title, src.text).then(function (r) {
      return API.updateSource(src.id, {
        questions: r.questions || [],
        answers_found: !!r.answers_found
      }).then(function () {
        var n = (r.questions || []).length;
        var wa = (r.questions || []).filter(function (q) { return q.answer; }).length;
        var st = (r && r.stats) || {};
        var extra = "";
        if (st.truncated_chars > 0) extra = " — بس النص أطول من الحد، اتقرا " + Math.round((st.used_chars || 0) / 1000) + " ألف حرف من " + Math.round((st.chars || 0) / 1000);
        else if (st.parts > 1) extra = " — النص اتقسم على " + st.parts + " دفعات واتقرا كله";
        toast("اتفصلت " + n + " سؤال" + (wa ? " · " + wa + " بإجابة" : " · من غير إجابات") + extra);
        sourcesPanel(owner, owner.kind === "unit" ? "unitSrcBox" : "srcBox");
      });
    }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
  }

  function examFromSource(src, owner) {
    if (!window.EDU_BOOK || !window.EDU_BOOK.examsFromSource) { toast("ملف book.js مش محمّل"); return; }
    modal({
      title: "امتحان من المذكرة",
      fields: [
        { key: "count", label: "عدد الامتحانات", value: "2", hint: "كل امتحان بيتحفظ لوحده." },
        { key: "questions", label: "أسئلة لكل امتحان", value: "20" },
        { key: "essay", label: "عدد الأسئلة المقالية", value: "4" },
        { key: "diagram", label: "أسئلة رسم (من صفحات المذكرة)", value: "2",
          hint: "بتتولد من صفحات المذكرة اللي فيها شكل. لو المذكرة صور مسكانر من غير نص، الأسئلة دي بتتشال." }
      ],
      submit: "ولّد",
      onSubmit: function (v, close) {
        close();
        window.EDU_BOOK.examsFromSource(
          { kind: owner.kind, id: owner.id, title: owner.title },
          src,
          {
            count: Math.max(1, Math.min(4, Number(v.count) || 2)),
            questions: Math.max(16, Math.min(25, Number(v.questions) || 20)),
            essay: Math.max(0, Math.min(8, Number(v.essay) || 0)),
            diagram: Math.max(0, Math.min(4, Number(v.diagram) || 0)),
            gradeId: owner.gradeId || null,
            gradeName: owner.gradeName || "",
            after: function () { sourcesPanel(owner, owner.kind === "unit" ? "unitSrcBox" : "srcBox"); }
          }
        ).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
      }
    });
  }

  function addMemoQuestions(src, owner) {
    var qs = (Array.isArray(src.questions) ? src.questions : []).filter(function (q) { return q && q.text; });
    var withA = qs.filter(function (q) { return q.answer; });
    if (!withA.length) { toast("مفيش أسئلة بإجابات في المذكرة"); return; }
    var load = owner.kind === "unit" ? API.listUnitQuizzes(owner.id) : API.listQuizzes(owner.id);
    load.then(function (list) {
      var exams = list || [];
      if (!exams.length) { toast("اعمل امتحان الأول (من قسم الامتحانات)"); return; }
      modal({
        title: "أضف أسئلة المذكرة لامتحان",
        fields: [
          { key: "quiz", label: "الامتحان", type: "select", value: exams[0].id,
            options: exams.map(function (z) { return { v: z.id, t: z.title || "امتحان" }; }) },
          { key: "n", label: "كام سؤال (بالترتيب من أول المذكرة)", value: String(Math.min(withA.length, 10)),
            hint: "بيتضافوا كأسئلة مقالية، والإجابة اللي في المذكرة هي الإجابة النموذجية." }
        ],
        onSubmit: function (v, close) {
          var quiz = exams.filter(function (z) { return z.id === v.quiz; })[0];
          if (!quiz) { toast("اختار امتحان"); return; }
          var n = Math.max(1, Math.min(withA.length, Number(v.n) || withA.length));
          var picked = withA.slice(0, n);
          return API.getQuestions(quiz.id).then(function (old) {
            var pos = nextPos(old || []);
            var rows = picked.map(function (q, i) {
              return {
                question_text: q.text,
                kind: "essay",
                options: [],
                correct_index: 0,
                model_answer: q.answer,
                keywords: kwFromAnswer(q.answer),
                position: pos + i
              };
            });
            /* مرة واحدة: يا الأسئلة كلها بتتضاف يا مفيش حاجة */
            return API.addQuestions(quiz.id, rows).then(function (n) {
              if (!n) throw new Error("الأسئلة ما اتضافتش — جرّب تاني");
              return n;
            });
          }).then(function (added) {
            close();
            toast("اتضاف " + (added || picked.length) + " سؤال للامتحان");
            if (owner.kind === "unit") { if (owner.afterUnit) owner.afterUnit(); }
            sourcesPanel(owner, owner.kind === "unit" ? "unitSrcBox" : "srcBox");
          });
        }
      });
    }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
  }

  function stampSource(src, owner) {
    if (!window.EDU_BOOK || !window.EDU_BOOK.stampImages) { toast("ملف book.js مش محمّل"); return; }
    var name = (settings && (settings.watermark_text || settings.site_title)) || "منصة التميز في العلوم";
    var sub = (settings && settings.teacher_name) || "";
    var imgs = window.EDU_BOOK.stampImages(name, sub);
    toast("بنعمل النسخة الموسومة…");
    API.stampPdf(src.storage_path, imgs.mark, imgs.footer, 0.12).then(function (r) {
      if (!r || r.ok === false) throw new Error((r && r.error) || "الوسم ما اتعملش");
      return API.updateSource(src.id, { branded_path: r.path, status: "stamped", stamp_error: null })
        .then(function () { return r; });
    }).then(function (r) {
      toast("النسخة الموسومة جاهزة (" + r.pages + " صفحة)");
      sourcesPanel(owner, owner.kind === "unit" ? "unitSrcBox" : "srcBox");
    }).catch(function (e) {
      var why = String((e && e.message) || e);
      API.updateSource(src.id, { status: "stamp_failed", stamp_error: why }).catch(function () {});
      toast("الوسم ما اتعملش: " + why + " — الملف الأصلي زي ما هو");
      sourcesPanel(owner, owner.kind === "unit" ? "unitSrcBox" : "srcBox");
    });
  }

  /* ---------------- مراجعة المقالي ----------------
     الأسئلة المقالية وأسئلة الرسم مش بتتصحح نهائيًا آليًا: الطالب بياخد
     تقدير آلي، والشاشة دي بتعرض إجابته جنب الإجابة النموذجية والمدرس بيكتب
     درجة كل سؤال من ١. الدرجة الكلية بتتحسب في الدالة على قاعدة البيانات. */
  function num1(n) {
    var x = Number(n);
    if (!isFinite(x)) x = 0;
    var r = Math.round(x * 100) / 100;
    return String(r).replace(/\.0+$/, "").replace(/(\.\d)0$/, "$1");
  }
  function rvAns(title, body, good) {
    return '<div class="ans-box' + (good ? " ok" : "") + '"><div class="ans-h">' + esc(title) + "</div>" +
      '<div class="ans-b">' + (String(body || "").trim() ? esc(body) : '<span class="muted">مفيش إجابة</span>') + "</div></div>";
  }

  function screenReview() {
    setTop("مراجعة المقالي", "إجابات الطلبة في الأسئلة المقالية وأسئلة الرسم", "#/");
    view.innerHTML = loadingHtml();
    Promise.all([API.listReviewAttempts({ limit: 60 }), API.listStudents()]).then(function (r) {
      var attempts = (r[0] || []).filter(function (a) {
        return a.grade && (a.grade.details || []).some(function (d) { return d.kind === "essay" || d.kind === "diagram"; });
      });
      var names = {};
      (r[1] || []).forEach(function (st) { names[st.id] = st.full_name; });
      var pending = attempts.filter(function (a) { return a.needs_review; }).length;
      var html = '<div class="sec-head"><h2>مراجعة المقالي</h2>' +
        (pending ? '<span class="pill warn">' + pending + " مستنية تصحيح</span>"
                 : '<span class="pill okp">كله اتصحح</span>') + "</div>";
      if (!attempts.length) {
        html += '<div class="empty" style="padding:26px">مفيش إجابات مقالية لسه.</div>';
        view.innerHTML = html;
        return;
      }
      html += '<div style="margin-bottom:10px"><button class="mini-btn" id="goBatch">' + icon("chart", 14) + " تصحيح سؤال واحد لكل الطلبة</button></div>";
      html += '<p class="small muted" style="margin-bottom:12px;line-height:1.9">الدرجة الآلية تقدير على تغطية الكلمات المفتاحية — مش تصحيح نهائي. ' +
        "اكتب درجة كل سؤال من ١، وفي سؤال الرسم اكتب درجة كل مطلوب لوحده (ودرجة السؤال متوسطهم)، والدرجة الكلية بتتحسب لوحدها.</p>";

      attempts.forEach(function (a) {
        var det = (a.grade.details || []).filter(function (d) { return d.kind === "essay" || d.kind === "diagram"; });
        var tot = a.points_total != null ? a.points_total : a.total;
        var now = a.review_points != null ? a.review_points : a.points;
        html += '<div class="rv-item" data-att="' + esc(a.id) + '">' +
          '<div class="rv-head"><b>' + esc(names[a.student_id] || "طالب") + "</b> · " +
            esc((a.grade && a.grade.title) || "امتحان") + " · " + esc(timeAgo(a.created_at)) +
            '<span class="pill ' + (a.needs_review ? "warn" : "okp") + '">' +
            (a.needs_review ? "مستني تصحيح" : "اتصحح") + "</span></div>" +
          '<div class="small muted" style="margin-bottom:8px">الدرجة الحالية: ' + num1(now) + " من " + num1(tot) +
            (a.reviewed_at ? " · اتراجع " + esc(timeAgo(a.reviewed_at)) : "") + "</div>";

        det.forEach(function (d) {
          html += '<div class="q-req">' +
            '<div class="q-req-h">' + (d.kind === "essay" ? "مقالي" : "رسم") +
              '<span class="q-pts">تقدير آلي ' + num1(d.auto_points) + " من 1</span></div>" +
            '<div class="q-req-p">' + esc(d.text || "") + "</div>";
          if (d.kind === "essay") {
            html += rvAns("إجابة الطالب", d.given, false) + rvAns("الإجابة النموذجية", d.model_answer, true);
            html += '<div class="rv-mark"><label>درجة السؤال</label>' +
              '<input type="number" inputmode="decimal" min="0" max="1" step="0.25" data-mark="' + esc(d.question_id) + '" value="' +
              (a.review && a.review[d.question_id] != null ? esc(String(a.review[d.question_id])) : "") + '" placeholder="—">' +
              '<span class="rv-auto">من 1</span></div>';
          } else {
            /* كل مطلوب له درجة لوحده، ودرجة السؤال متوسطهم */
            (d.parts || []).forEach(function (pt, pi) {
              var mk = d.question_id + "#" + pi;
              html += '<div class="q-req-p" style="font-weight:700">مطلوب ' + (pi + 1) + ": " + esc(pt.prompt || "") + "</div>" +
                rvAns("إجابة الطالب", pt.given, false) + rvAns("الإجابة النموذجية", pt.answer, true) +
                '<div class="rv-mark"><label>درجة مطلوب ' + (pi + 1) + "</label>" +
                '<input type="number" inputmode="decimal" min="0" max="1" step="0.25" data-mark="' + esc(mk) + '" value="' +
                (a.review && a.review[mk] != null ? esc(String(a.review[mk])) : "") + '" placeholder="—">' +
                '<span class="rv-auto">من 1 · تقدير آلي ' + num1(pt.auto_points) + "</span></div>";
            });
          }
          html += "</div>";
        });

        html += '<div style="display:flex;justify-content:flex-end;margin-top:8px">' +
          '<button class="btn btn-primary btn-sm" data-save="1">حفظ درجات المحاولة</button></div></div>';
      });
      view.innerHTML = html;
      var gb = document.getElementById("goBatch");
      if (gb) gb.onclick = function () { screenBatchReview(); };

      view.querySelectorAll("[data-save]").forEach(function (b) {
        b.onclick = function () {
          var card = b.closest("[data-att]");
          var id = card.getAttribute("data-att");
          var marks = {};
          card.querySelectorAll("[data-mark]").forEach(function (inp) {
            var v = String(inp.value || "").trim();
            if (v !== "") marks[inp.getAttribute("data-mark")] = Math.max(0, Math.min(1, Number(v) || 0));
          });
          if (!Object.keys(marks).length) { toast("اكتب درجة سؤال واحد على الأقل"); return; }
          b.disabled = true;
          b.textContent = "بنحفظ…";
          API.teacherReviewAttempt(id, marks).then(function (res) {
            toast("تم الحفظ · " + num1(res && res.points) + " من " + num1(res && res.total));
            screenReview();
          }).catch(function (e) {
            b.disabled = false;
            b.textContent = "حفظ درجات المحاولة";
            toast("مشكلة: " + errMsg(e));
          });
        };
      });
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">' + esc(errMsg(e)) + "</div>";
    });
  }

  /* ---------------- تصحيح دفعات: سؤال واحد لكل الطلبة ----------------
     المدرس بيفتح امتحان، ويشوف إجابات كل الطلبة على نفس السؤال جنب بعض
     ويدّي الدرجة لكل واحد، ويحفظ الكل مرة واحدة. */
  function screenBatchReview(quizId) {
    setTop("تصحيح دفعات", "سؤال واحد · كل الطلبة", "#/review");
    view.innerHTML = loadingHtml();
    Promise.all([API.listReviewAttempts({ limit: 200 }), API.listStudents()]).then(function (r) {
      var all = (r[0] || []).filter(function (a) {
        return a.grade && (a.grade.details || []).some(function (d) { return d.kind === "essay" || d.kind === "diagram"; });
      });
      var names = {};
      (r[1] || []).forEach(function (st) { names[st.id] = st.full_name; });
      var byQuiz = {};
      all.forEach(function (a) {
        if (!a.quiz_id) return;
        var q = byQuiz[a.quiz_id] || (byQuiz[a.quiz_id] = { id: a.quiz_id, title: (a.grade && a.grade.title) || "امتحان", list: [] });
        q.list.push(a);
      });
      var keys = Object.keys(byQuiz);

      if (!quizId) {
        var html = '<div class="sec-head"><h2>تصحيح دفعات</h2><span class="pill">' + keys.length + " امتحان</span></div>" +
          '<p class="small muted" style="margin-bottom:12px;line-height:1.9">اختار الامتحان، وهتلاقي كل الطلبة على نفس السؤال في شاشة واحدة.</p>';
        if (!keys.length) html += '<div class="empty" style="padding:24px">مفيش إجابات مقالية لسه.</div>';
        html += '<div class="list">';
        keys.forEach(function (k) {
          var q = byQuiz[k];
          var pending = q.list.filter(function (a) { return a.needs_review; }).length;
          html += '<div class="file-row" data-bq="' + esc(k) + '" role="button" tabindex="0"><div class="ico">' + icon("quiz", 16) + "</div>" +
            '<div class="body"><b>' + esc(q.title) + "</b><span>" + q.list.length + " محاولة" +
            (pending ? " · " + pending + " مستنية تصحيح" : " · كله اتصحح") + "</span></div>" +
            '<div class="arrow">' + icon("next", 18) + "</div></div>";
        });
        html += "</div>";
        view.innerHTML = '<div class="section" style="padding-top:14px">' + html + "</div>";
        view.querySelectorAll("[data-bq]").forEach(function (el) {
          el.onclick = function () { screenBatchReview(el.getAttribute("data-bq")); };
        });
        return;
      }

      var group = byQuiz[quizId];
      if (!group) { location.hash = "#/review"; return; }
      API.getQuestions(quizId).then(function (qs) {
        var questions = (qs || []).filter(function (q) { return q.kind === "essay" || q.kind === "diagram"; });
        var html = '<div class="sec-head"><h2>' + esc(group.title) + '</h2><span class="pill">' + group.list.length + " محاولة</span></div>" +
          '<p class="small muted" style="margin-bottom:12px;line-height:1.9">اكتب درجة كل طالب من ١ جنب إجابته، وبعدين احفظ الكل مرة واحدة.</p>';
        questions.forEach(function (q, qi) {
          html += '<div class="batch-q"><div class="qstat-h"><span class="n">سؤال ' + (qi + 1) + "</span><span>" + esc(q.question_text) + "</span></div>";
          if (q.model_answer) {
            html += '<div class="small muted" style="margin:6px 0">الإجابة النموذجية: ' + esc(q.model_answer) + "</div>";
          }
          group.list.forEach(function (a) {
            var d = ((a.grade && a.grade.details) || []).filter(function (x) { return x.question_id === q.id; })[0];
            if (!d) return;
            var given = d.kind === "diagram"
              ? (Array.isArray(d.parts) ? d.parts.map(function (pt, i) { return "(" + (i + 1) + ") " + (pt.given || "—"); }).join("\n") : "")
              : (d.given || "—");
            var mark = a.review && a.review[q.id] != null ? a.review[q.id] : "";
            html += '<div class="batch-a" data-att="' + esc(a.id) + '">' +
              '<div class="batch-a-h">' + esc(names[a.student_id] || "طالب") +
                '<span class="pill ' + (a.needs_review ? "warn" : "okp") + '">' + (a.needs_review ? "مستني" : "اتصحح") + "</span>" +
                '<span style="margin-inline-start:auto">تقدير آلي: ' + num1(d.points) + "</span></div>" +
              '<div class="small" style="white-space:pre-line;margin-bottom:6px">' + esc(String(given || "").slice(0, 600)) + "</div>" +
              '<div class="field" style="margin:0"><label>الدرجة من ١</label>' +
              '<input type="number" min="0" max="1" step="0.25" data-mark="' + esc(q.id) + '" value="' + esc(mark) + '" dir="ltr"></div>' +
              "</div>";
          });
          html += "</div>";
        });
        html += '<div class="form-actions" style="display:flex;gap:8px">' +
          '<button class="btn btn-ghost" id="bqBack">رجوع</button>' +
          '<button class="btn btn-primary" id="bqSave" style="flex:1">حفظ كل الدرجات</button></div>';
        view.innerHTML = '<div class="section" style="padding-top:14px">' + html + "</div>";
        document.getElementById("bqBack").onclick = function () { screenBatchReview(); };
        document.getElementById("bqSave").onclick = function () {
          var btn = this;
          var byAttempt = {};
          view.querySelectorAll("[data-mark]").forEach(function (inp) {
            var v = String(inp.value || "").trim();
            if (v === "") return;
            var att = inp.closest("[data-att]").getAttribute("data-att");
            (byAttempt[att] = byAttempt[att] || {})[inp.getAttribute("data-mark")] = Math.max(0, Math.min(1, Number(v) || 0));
          });
          var ids = Object.keys(byAttempt);
          if (!ids.length) { toast("اكتب درجة واحدة على الأقل"); return; }
          btn.disabled = true;
          btn.textContent = "بنحفظ…";
          var done = 0, failed = 0;
          var chain = Promise.resolve();
          ids.forEach(function (id) {
            chain = chain.then(function () {
              return API.teacherReviewAttempt(id, byAttempt[id]).then(function () { done++; })
                .catch(function () { failed++; });
            });
          });
          chain.then(function () {
            toast("اتحفظ " + done + " محاولة" + (failed ? " · " + failed + " مشيوا بخطأ" : ""));
            screenBatchReview(quizId);
          });
        };
      }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">' + esc(errMsg(e)) + "</div>";
    });
  }

  /* ---------------- استيراد كتاب الوزارة ---------------- */
  /* كروت الأرقام (زي اللي في الصفحة الرئيسية) */
  function statsCards(items) {
    return '<div class="stats stats-4">' + (items || []).map(function (x) {
      return '<div class="stat"><b>' + esc(String(x.v)) + "</b><span>" + esc(x.t) + "</span></div>";
    }).join("") + "</div>";
  }

  /* ---------------- التقارير: الصف والطالب ----------------
     من المحاولات وفتحات الدروس: المتوسط، آخر دخول، مين مش مسلّم، ومين
     مستواه نزل (متوسط آخر ٣ محاولات أقل من اللي قبلهم بفرق واضح). */
  function pctOfAttempt(a) {
    var got = a.review_points != null ? Number(a.review_points) : (a.points != null ? Number(a.points) : Number(a.correct || 0));
    var tot = a.points_total != null ? Number(a.points_total) : Number(a.total || 0);
    return tot ? Math.round(got / tot * 100) : null;
  }

  function studentStats(students, attempts, views) {
    var byStudent = {};
    students.forEach(function (st) {
      byStudent[st.id] = { st: st, attempts: [], views: [], avg: null, last: null, trend: 0 };
    });
    attempts.forEach(function (a) {
      var r = byStudent[a.student_id];
      if (!r) return;
      var p = pctOfAttempt(a);
      if (p != null) r.attempts.push({ pct: p, at: a.created_at });
    });
    views.forEach(function (v) {
      var r = byStudent[v.student_id];
      if (!r) return;
      if (!r.last || String(v.viewed_at) > String(r.last)) r.last = v.viewed_at;
    });
    Object.keys(byStudent).forEach(function (id) {
      var r = byStudent[id];
      r.attempts.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
      var ps = r.attempts.map(function (x) { return x.pct; });
      r.avg = ps.length ? Math.round(ps.reduce(function (a, b) { return a + b; }, 0) / ps.length) : null;
      if (ps.length >= 4) {
        var last3 = ps.slice(0, 3), prev = ps.slice(3, 6);
        if (prev.length) {
          var la = last3.reduce(function (a, b) { return a + b; }, 0) / last3.length;
          var pa = prev.reduce(function (a, b) { return a + b; }, 0) / prev.length;
          r.trend = Math.round(la - pa);
        }
      }
      r.count = r.attempts.length;
    });
    return byStudent;
  }

  function screenReports(tab, gradeId, studentId) {
    RT.tab = tab || RT.tab || "class";
    RT.gradeId = gradeId || RT.gradeId || "";
    RT.studentId = studentId || RT.studentId || "";
    setTop("التقارير", "الصف · الطالب", "#/");
    view.innerHTML = loadingHtml();
    Promise.all([
      API.listGrades(), API.listStudents(), API.listAttempts(null, 2000).catch(function () { return []; }),
      API.listViews().catch(function () { return []; })
    ]).then(function (r) {
      RT.grades = r[0] || [];
      var students = r[1] || [], attempts = r[2] || [], views = r[3] || [];
      var stats = studentStats(students, attempts, views);
      var tabs = '<div class="tabs">' +
        '<button class="tab' + (RT.tab === "class" ? " active" : "") + '" data-rtab="class">تقرير صف</button>' +
        '<button class="tab' + (RT.tab === "student" ? " active" : "") + '" data-rtab="student">تقرير طالب</button>' +
        "</div>";
      var body = RT.tab === "student"
        ? reportStudentHtml(stats)
        : reportClassHtml(stats);
      view.innerHTML = '<div class="section" style="padding-top:14px">' + tabs + body + "</div>";
      view.querySelectorAll("[data-rtab]").forEach(function (b) {
        b.onclick = function () { screenReports(b.getAttribute("data-rtab")); };
      });
      var gsel = document.getElementById("rtGrade");
      if (gsel) gsel.onchange = function () { screenReports("class", gsel.value); };
      var ssel = document.getElementById("rtStudent");
      if (ssel) ssel.onchange = function () { screenReports("student", RT.gradeId, ssel.value); };
      view.querySelectorAll("[data-rgo]").forEach(function (b) {
        b.onclick = function () { screenReports("student", RT.gradeId, b.getAttribute("data-rgo")); };
      });
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">' + esc(errMsg(e)) + "</div>";
    });
  }

  function reportClassHtml(stats) {
    var grades = RT.grades || [];
    if (!grades.length) return '<div class="empty">مفيش صفوف.</div>';
    var gid = RT.gradeId || grades[0].id;
    RT.gradeId = gid;
    var list = Object.keys(stats).map(function (k) { return stats[k]; })
      .filter(function (r) { return r.st.grade_id === gid; });
    var withAvg = list.filter(function (r) { return r.avg != null; });
    var avg = withAvg.length ? Math.round(withAvg.reduce(function (a, r) { return a + r.avg; }, 0) / withAvg.length) : 0;
    var active7 = list.filter(function (r) { return r.last && (Date.now() - new Date(r.last).getTime()) < 7 * 864e5; }).length;
    var noSub = list.filter(function (r) { return !r.count; }).length;
    var down = list.filter(function (r) { return r.trend <= -10; });

    var html = '<div class="field"><label>الصف</label><select id="rtGrade">' + grades.map(function (g) {
      return '<option value="' + esc(g.id) + '"' + (g.id === gid ? " selected" : "") + ">" + esc(g.name) + "</option>";
    }).join("") + "</select></div>";
    html += statsCards([
      { v: list.length, t: "طالب" },
      { v: avg + "%", t: "متوسط الصف" },
      { v: active7, t: "فتحوا آخر ٧ أيام" },
      { v: noSub, t: "مسلّموش حاجة" }
    ]);
    if (down.length) {
      html += '<div class="error-box" style="margin-top:12px">مستواهم نزل: ' +
        down.map(function (r) { return esc(r.st.full_name) + " (" + r.trend + ")"; }).join(" · ") + "</div>";
    }
    html += '<div class="sec-head" style="padding:16px 0 8px"><h2>الطلبة</h2><span class="pill">' + list.length + "</span></div>";
    html += '<div class="list">';
    list.sort(function (a, b) { return (b.avg == null ? -1 : b.avg) - (a.avg == null ? -1 : a.avg); });
    list.forEach(function (r) {
      var col = r.avg == null ? "var(--muted)" : (r.avg >= 75 ? "var(--ok)" : r.avg >= 50 ? "var(--accent)" : "var(--danger)");
      html += '<div class="file-row"><div class="ico" style="background:var(--card-2);color:' + col + ';font-size:12px;font-weight:800">' +
        (r.avg == null ? "—" : r.avg + "%") + "</div>" +
        '<div class="body"><b>' + esc(r.st.full_name) + "</b><span>" +
        (r.count ? r.count + " امتحان" : "مسلّمش حاجة") +
        (r.last ? " · آخر دخول " + esc(timeAgo(r.last)) : " · ما فتحش حاجة") +
        (r.trend <= -10 ? ' · <i class="pill warn">نزل ' + r.trend + "</i>" : (r.trend >= 10 ? ' · <i class="pill okp">اتحسن +' + r.trend + "</i>" : "")) +
        "</span></div>" +
        '<button class="mini" data-rgo="' + esc(r.st.id) + '" aria-label="تقرير الطالب">' + icon("chart", 15) + "</button></div>";
    });
    html += "</div>";
    return html;
  }

  function reportStudentHtml(stats) {
    var list = Object.keys(stats).map(function (k) { return stats[k]; });
    var grades = {}, gnames = {};
    (RT.grades || []).forEach(function (g) { gnames[g.id] = g.name; });
    var sid = RT.studentId || (list[0] && list[0].st.id) || "";
    RT.studentId = sid;
    var me = list.filter(function (r) { return r.st.id === sid; })[0];
    var opts = list.slice().sort(function (a, b) { return String(a.st.full_name).localeCompare(String(b.st.full_name), "ar"); })
      .map(function (r) {
        return '<option value="' + esc(r.st.id) + '"' + (r.st.id === sid ? " selected" : "") + ">" +
          esc(r.st.full_name) + " · " + esc(gnames[r.st.grade_id] || "") + "</option>";
      }).join("");
    var html = '<div class="field"><label>الطالب</label><select id="rtStudent">' + opts + "</select></div>";
    if (!me) return html + '<div class="empty">مفيش طلبة.</div>';
    var attempts = me.attempts || [];
    html += statsCards([
      { v: me.avg == null ? "—" : me.avg + "%", t: "المتوسط" },
      { v: me.count || 0, t: "امتحانات" },
      { v: me.last ? timeAgo(me.last) : "لسه", t: "آخر دخول" }
    ]);
    if (me.trend) {
      html += '<div class="small" style="margin-top:10px;line-height:1.9">' +
        (me.trend < 0 ? "المستوى نزل " + Math.abs(me.trend) + " نقطة في آخر محاولات." : "المستوى اتحسن " + me.trend + " نقطة في آخر محاولات.") + "</div>";
    }
    html += '<div class="sec-head" style="padding:16px 0 8px"><h2>آخر النتايج</h2></div><div class="list">';
    if (!attempts.length) html += '<div class="empty" style="padding:16px">مسلّمش أي امتحان.</div>';
    attempts.slice(0, 12).forEach(function (a) {
      var col = a.pct >= 75 ? "var(--ok)" : a.pct >= 50 ? "var(--accent)" : "var(--danger)";
      html += '<div class="file-row"><div class="ico" style="background:var(--card-2);color:' + col + ';font-size:12px;font-weight:800">' +
        a.pct + '%</div><div class="body"><b>' + esc(mkDate(a.at)) + "</b><span>" + esc(timeAgo(a.at)) + "</span></div></div>";
    });
    html += "</div>";
    return html;
  }

  var RT = { tab: "class", gradeId: "", studentId: "", grades: [] };

  function screenBook() {
    setTop("استيراد كتاب", "من PDF لفصول ودروس في المنصة", "#/");
    view.innerHTML = "";
    if (window.EDU_BOOK) window.EDU_BOOK.mount(view);
    else view.innerHTML = '<div class="error-box">ملف book.js مش محمّل.</div>';
  }

  /* ---------------- التوجيه ---------------- */
  /* ---------------- بنك الأسئلة ---------------- */
  var bankRows = [], bankPicked = {}, bankKind = "", bankQ = "";

  function bankKindLabel(k) {
    return ({ mcq: "اختيار من متعدد", tf: "صح/خطأ", essay: "مقالي", diagram: "رسم" })[k] || "سؤال";
  }

  function screenBank() {
    setTop("بنك الأسئلة", "كل سؤال اتولد أو اتكتب محفوظ هنا", "#/");
    view.innerHTML = loadingHtml();
    API.bankList({ limit: 300 }).then(function (rows) {
      bankRows = rows || [];
      paintBank();
    }).catch(function (e) {
      var m = String((e && e.message) || "") + " " + String((e && e.data && e.data.message) || "");
      view.innerHTML = /PGRST205|PGRST204|does not exist|schema cache/i.test(m)
        ? '<div class="error-box">قاعدة البيانات لسه مش متعرّفة على بنك الأسئلة — شغّل ملف <b>supabase/upgrade-stage3.sql</b> في Supabase وبعدها حدّث الصفحة.</div>'
        : '<div class="error-box">' + esc(errMsg(e)) + "</div>";
    });
  }

  function paintBank() {
    var rows = bankRows.filter(function (r) {
      if (bankKind && r.kind !== bankKind) return false;
      if (bankQ && E.qNorm(r.question_text || "").indexOf(E.qNorm(bankQ)) < 0) return false;
      return true;
    });
    var picked = Object.keys(bankPicked).filter(function (k) { return bankPicked[k]; }).length;
    var counts = { all: bankRows.length, mcq: 0, tf: 0, essay: 0, diagram: 0 };
    bankRows.forEach(function (r) { if (counts[r.kind] != null) counts[r.kind]++; });
    var chips = [
      ['', 'الكل (' + counts.all + ')'],
      ['mcq', 'اختيار (' + counts.mcq + ')'],
      ['tf', 'صح/خطأ (' + counts.tf + ')'],
      ['essay', 'مقالي (' + counts.essay + ')'],
      ['diagram', 'رسم (' + counts.diagram + ')']
    ].map(function (c) {
      return '<button class="mini-btn' + (bankKind === c[0] ? ' on' : '') + '" data-bk-kind="' + c[0] + '">' + esc(c[1]) + "</button>";
    }).join(" ");

    var html = '<div class="section"><div class="form-card">' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">' + chips + '</div>' +
      '<div class="field" style="margin-bottom:10px"><input type="search" id="bkQ" placeholder="دوّر في نص السؤال…" value="' + esc(bankQ) + '"></div>' +
      '<div class="small muted" style="margin-bottom:10px">' + rows.length + " سؤال معروض · المحدد " + picked + '</div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="btn btn-primary" id="bkAdd"' + (picked ? "" : " disabled") + '>' + icon("plus", 16) + " ضيف المحدد لامتحان</button>" +
        '<button class="mini-btn" id="bkSelAll">تحديد الكل المعروض</button>' +
        '<button class="mini-btn" id="bkSelNone">إلغاء التحديد</button>' +
      "</div></div></div>";

    html += '<div class="section" style="margin-top:12px">';
    if (!rows.length) {
      html += '<div class="empty">' + (bankRows.length
        ? "مفيش نتايج بالفلتر ده"
        : "البنك فاضي لسه. أي امتحان بتعمله (من المساعد أو من كتاب الوزارة أو من مذكرة) أسئلته بتتحفظ هنا تلقائي، وتقدر ترجع تستخدمها في أي امتحان تاني.") + "</div>";
    } else {
      rows.forEach(function (r) {
        var on = !!bankPicked[r.id];
        html += '<div class="q-req" style="margin-bottom:8px;border-color:' + (on ? "var(--primary)" : "var(--line)") + '">' +
          '<div class="q-req-h"><label style="display:flex;gap:8px;align-items:center;cursor:pointer">' +
            '<input type="checkbox" data-bk-pick="' + esc(r.id) + '"' + (on ? " checked" : "") + '>' +
            '<span class="q-pts">' + esc(bankKindLabel(r.kind)) + '</span>' +
            (r.used_count ? '<span class="q-pts">استُخدم ' + r.used_count + ' مرة</span>' : "") +
          "</label>" +
          '<button class="mini danger" data-bk-del="' + esc(r.id) + '">' + icon("trash", 14) + "</button></div>" +
          '<div class="q-req-p">' + esc(r.question_text || "") + "</div>";
        if (Array.isArray(r.options) && r.options.length) {
          html += '<div class="small muted" style="margin-top:6px">' + r.options.map(function (o, i) {
            return (i === Number(r.correct_index) ? "✓ " : "· ") + esc(o);
          }).join(" &nbsp; ") + "</div>";
        }
        if (r.model_answer) {
          html += '<div class="small muted" style="margin-top:6px">الإجابة: ' + esc(String(r.model_answer).slice(0, 180)) + "</div>";
        }
        html += "</div>";
      });
    }
    html += "</div>";
    view.innerHTML = html;

    view.querySelectorAll("[data-bk-kind]").forEach(function (b) {
      b.onclick = function () { bankKind = b.getAttribute("data-bk-kind"); paintBank(); };
    });
    var q = document.getElementById("bkQ");
    if (q) q.oninput = function () { bankQ = q.value; paintBank(); };
    view.querySelectorAll("[data-bk-pick]").forEach(function (b) {
      b.onchange = function () {
        bankPicked[b.getAttribute("data-bk-pick")] = b.checked;
        paintBank();
      };
    });
    view.querySelectorAll("[data-bk-del]").forEach(function (b) {
      b.onclick = function () {
        if (!confirm("تشيل السؤال من البنك؟ (الامتحانات اللي فيه مش هتتأثر)")) return;
        API.bankDelete(b.getAttribute("data-bk-del")).then(function () {
          bankRows = bankRows.filter(function (x) { return x.id !== b.getAttribute("data-bk-del"); });
          delete bankPicked[b.getAttribute("data-bk-del")];
          toast("اتشال");
          paintBank();
        }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
      };
    });
    var all = document.getElementById("bkSelAll");
    if (all) all.onclick = function () {
      rows.forEach(function (r) { bankPicked[r.id] = true; });
      paintBank();
    };
    var none = document.getElementById("bkSelNone");
    if (none) none.onclick = function () { bankPicked = {}; paintBank(); };
    var add = document.getElementById("bkAdd");
    if (add) add.onclick = function () { bankAddToQuiz(); };
  }

  function bankAddToQuiz() {
    var picked = bankRows.filter(function (r) { return bankPicked[r.id]; });
    if (!picked.length) { toast("اختار سؤال الأول"); return; }
    API.listAllQuizzes().then(function (list) {
      var exams = (list || []).slice();
      if (!exams.length) { toast("مفيش امتحانات لسه — اعمل امتحان الأول"); return; }
      modal({
        title: "ضيف " + picked.length + " سؤال لامتحان",
        fields: [
          { key: "quiz", label: "الامتحان", type: "select", value: exams[0].id,
            options: exams.map(function (z) { return { v: z.id, t: (z.title || "امتحان") + (z.lesson_title ? " — " + z.lesson_title : (z.unit_title ? " — " + z.unit_title : "")) }; }) },
        ],
        submit: "ضيف",
        onSubmit: function (v, close) {
          var quiz = exams.filter(function (z) { return z.id === v.quiz; })[0];
          if (!quiz) { toast("اختار امتحان"); return; }
          return API.getQuestions(quiz.id).then(function (old) {
            return (old || []).reduce(function (m, q) { return Math.max(m, Number(q.position) || 0); }, 0);
          }).then(function (base) {
            var rows = picked.map(function (r, i) {
              return {
                question_text: r.question_text, kind: r.kind,
                options: Array.isArray(r.options) ? r.options : [],
                correct_index: Number(r.correct_index) || 0,
                model_answer: r.model_answer || null,
                keywords: Array.isArray(r.keywords) ? r.keywords : [],
                requirements: Array.isArray(r.requirements) ? r.requirements : [],
                figure_path: r.figure_path || null,
                figure_caption: r.figure_caption || null,
                position: base + i + 1
              };
            });
            return API.addQuestions(quiz.id, rows).then(function (n) {
              API.bankUsed(picked.map(function (r) { return r.id; }));
              close();
              bankPicked = {};
              toast("اتضاف " + n + " سؤال لـ«" + (quiz.title || "امتحان") + "»");
              paintBank();
            });
          }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        }
      });
    }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
  }

  /* ---------------- سجل التغييرات ---------------- */
  var auditTable = "";
  var AUDIT_NAMES = {
    quizzes: "امتحان", questions: "سؤال", grade_materials: "ملف", lessons: "درس", units: "وحدة",
    lesson_files: "ملف درس", lesson_sources: "مذكرة", students: "طالب", certificates: "شهادة",
    homework: "واجب", quiz_attempts: "درجة", question_bank: "بنك أسئلة"
  };
  function auditActionLabel(a) {
    return ({ insert: "إضافة", update: "تعديل", delete: "حذف", review: "تصحيح" })[a] || a;
  }

  function screenAudit() {
    setTop("سجل التغييرات", "مين عدّل أو حذف إيه وامتى", "#/");
    view.innerHTML = loadingHtml();
    API.auditList({ limit: 200, table: auditTable || null }).then(function (rows) {
      var list = rows || [];
      var tables = Object.keys(AUDIT_NAMES);
      var html = '<div class="section"><div class="form-card">' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
        '<button class="mini-btn' + (auditTable === "" ? " on" : "") + '" data-au-t="">الكل</button>' +
        tables.map(function (t) {
          return '<button class="mini-btn' + (auditTable === t ? " on" : "") + '" data-au-t="' + t + '">' + esc(AUDIT_NAMES[t]) + "</button>";
        }).join("") + "</div>" +
        '<p class="small muted">كل تعديل أو حذف في الامتحانات والأسئلة والملفات والطلاب والدرجات بيتسجل هنا تلقائي بإيميل اللي عمله. السجل نفسه محدش يقدر يعدله من المنصة.</p>' +
        "</div></div>";
      html += '<div class="section" style="margin-top:12px">';
      if (!list.length) html += '<div class="empty">مفيش أحداث مسجلة لسه</div>';
      list.forEach(function (r) {
        var when = r.at ? new Date(r.at) : null;
        html += '<div class="q-req" style="margin-bottom:8px">' +
          '<div class="q-req-h"><span class="q-pts">' + esc(auditActionLabel(r.action)) + '</span>' +
          '<span class="q-pts">' + esc(AUDIT_NAMES[r.table_name] || r.table_name) + '</span>' +
          '<span class="small muted">' + esc(when ? when.toLocaleString("ar-EG") : "") + "</span></div>" +
          '<div class="q-req-p">' + esc(String(r.summary || "").slice(0, 240)) + "</div>" +
          '<div class="small muted" style="margin-top:4px">' + esc(r.actor || "—") + "</div></div>";
      });
      html += "</div>";
      view.innerHTML = html;
      view.querySelectorAll("[data-au-t]").forEach(function (b) {
        b.onclick = function () { auditTable = b.getAttribute("data-au-t"); screenAudit(); };
      });
    }).catch(function (e) {
      var m = String((e && e.message) || "") + " " + String((e && e.data && e.data.message) || "");
      view.innerHTML = /PGRST205|PGRST204|does not exist|schema cache/i.test(m)
        ? '<div class="error-box">السجل لسه مش متعرّف في قاعدة البيانات — شغّل ملف <b>supabase/upgrade-stage3.sql</b>.</div>'
        : '<div class="error-box">' + esc(errMsg(e)) + "</div>";
    });
  }

  /* ---------------- النسخة الاحتياطية ---------------- */
  function screenBackup() {
    setTop("النسخ الاحتياطي", "نسخة من كل بيانات المنصة في ملف واحد", "#/");
    var last = "";
    try { last = localStorage.getItem("edu_last_backup") || ""; } catch (e) {}
    view.innerHTML = '<div class="section"><div class="form-card">' +
      '<h2 style="font-size:17px;font-weight:800;margin-bottom:6px">نزّل نسخة</h2>' +
      '<p class="small muted" style="margin-bottom:12px">ملف JSON فيه المراحل والصفوف والوحدات والدروس والامتحانات والأسئلة والطلبة والدرجات والملفات والواجبات والإعدادات. احفظه على جهازك أو على جوجل درايف.</p>' +
      (last ? '<div class="hint" style="margin-bottom:10px">آخر نسخة: ' + esc(new Date(last).toLocaleString("ar-EG")) + "</div>" : "") +
      '<button class="btn btn-primary btn-block" id="bkExport">' + icon("download", 16) + " نزّل النسخة الآن</button>" +
      '<div class="hint" style="margin-top:8px">الملف فيه بيانات الطلبة، خليه في مكان أمين.</div>' +
      "</div></div>" +
      '<div class="section" style="margin-top:14px"><div class="form-card">' +
      '<h2 style="font-size:17px;font-weight:800;margin-bottom:6px">استرجاع من نسخة</h2>' +
      '<p class="small muted" style="margin-bottom:12px">بيضيف اللي ناقص بس. أي حاجة موجودة عندك دلوقتي مش بتتغيّرش ومش بتتمسح — يعني آمن إنك تجربه.</p>' +
      '<div class="up-box"><input type="file" id="bkFile" accept="application/json,.json">' +
      '<label for="bkFile"><span class="ic">' + icon("upload", 22) + "</span>اختار ملف النسخة</label></div>" +
      '<div id="bkReport" style="margin-top:10px"></div>' +
      "</div></div>";

    var btn = document.getElementById("bkExport");
    btn.onclick = function () {
      btn.disabled = true;
      btn.textContent = "بنجهّز النسخة…";
      API.backupExport(function (t) { btn.textContent = "بنجهّز: " + (AUDIT_NAMES[t] || t) + "…"; }).then(function (data) {
        var blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "نسخة-المنصة-" + new Date().toISOString().slice(0, 10) + ".json";
        document.body.appendChild(a); a.click(); a.remove();
        try { localStorage.setItem("edu_last_backup", new Date().toISOString()); } catch (e) {}
        var n = 0;
        Object.keys(data.tables || {}).forEach(function (t) { n += (data.tables[t] || []).length || 0; });
        toast("النسخة جاهزة — " + n + " صف بيانات");
        screenBackup();
      }).catch(function (e) {
        toast("مشكلة: " + errMsg(e));
        btn.disabled = false; btn.textContent = "نزّل النسخة الآن";
      });
    };

    var f = document.getElementById("bkFile");
    f.onchange = function () {
      var file = f.files && f.files[0];
      if (!file) return;
      var rep = document.getElementById("bkReport");
      file.text().then(function (txt) { return JSON.parse(txt); }).then(function (data) {
        if (!data || !data.tables) throw new Error("الملف ده مش نسخة من المنصة");
        var n = 0;
        Object.keys(data.tables).forEach(function (t) { n += (data.tables[t] || []).length || 0; });
        if (!confirm("الملف فيه " + n + " صف. نضيف اللي ناقص بس؟ (مش هيتمسح أي حاجة عندك)")) return;
        rep.innerHTML = '<div class="hint">بنضيف…</div>';
        return API.backupImport(data, function (t) {
          rep.innerHTML = '<div class="hint">بنضيف: ' + esc(AUDIT_NAMES[t] || t) + "…</div>";
        }).then(function (r) {
          rep.innerHTML = '<div class="ok-box">تم: اتضاف ' + r.added + " صف · اتخطى " + r.skipped +
            (r.failed && r.failed.length ? "<br>جداول مش اتضافت: " + esc(r.failed.join(" · ")) : "") + "</div>";
          API.auditNote("restore", "backup", null, "استرجاع نسخة: " + r.added + " صف");
        });
      }).catch(function (e) { rep.innerHTML = '<div class="error-box">' + esc(errMsg(e)) + "</div>"; });
    };
  }

  /* ---------------- المدرس المساعد ---------------- */
  function screenTeam() {
    setTop("المدرس المساعد", "مين يقدر يدخل بحساب المدرس", "#/");
    view.innerHTML = loadingHtml();
    Promise.all([API.assistants(), API.myRole(), API.getSettings()]).then(function (r) {
      var list = r[0] || [], role = r[1], s = r[2] || {};
      var me = (E.currentUser && E.currentUser()) || {};
      var owner = (me.user && me.user.email) || "";
      var isOwner = role === "owner";
      var html = '<div class="section"><div class="form-card">' +
        '<h2 style="font-size:17px;font-weight:800;margin-bottom:6px">إيه اللي بيقدر يعمله المساعد؟</h2>' +
        '<p class="small muted" style="margin-bottom:10px">بيدخل بإيميله وكلمة السر بتاعته (لازم تعمله حساب في Supabase ← Authentication ← Users). بيقدر يضيف ويعدّل محتوى وامتحانات ودرجات ومحادثات.</p>' +
        '<ul class="small muted" style="margin:0 0 6px;padding-inline-start:18px">' +
        "<li>مش بيشوف ولا يغيّر إعدادات المنصة (رقم الدفع، مفتاح الذكاء الاصطناعي، الاسم).</li>" +
        "<li>مش بيضيف أو يشيل مساعدين — ده لصاحب الحساب بس.</li>" +
        "<li>اختيار «مشاهدة فقط» بيديله قراءة التقارير والدرجات من غير أي تعديل.</li>" +
        "</ul>" +
        '<div class="hint">إنت داخل بـ: ' + esc(owner || "—") + "</div>" +
        "</div></div>";

      html += '<div class="section" style="margin-top:14px"><div class="form-card">' +
        '<h2 style="font-size:17px;font-weight:800;margin-bottom:8px">المساعدين الحاليين</h2>';
      if (!list.length) html += '<div class="empty" style="margin-bottom:10px">مفيش مساعدين لسه</div>';
      list.forEach(function (a) {
        html += '<div class="q-req" style="margin-bottom:8px"><div class="q-req-h">' +
          '<b style="font-size:13px" dir="ltr">' + esc(a.email) + "</b>" +
          '<span class="q-pts">' + (a.role === "viewer" ? "مشاهدة فقط" : "مساعد") + "</span>" +
          (isOwner ? '<button class="mini danger" data-tm-del="' + esc(a.email) + '">' + icon("trash", 14) + "</button>" : "") +
          "</div>" + (a.note ? '<div class="small muted">' + esc(a.note) + "</div>" : "") + "</div>";
      });
      html += "</div></div>";

      if (isOwner) {
        html += '<div class="section" style="margin-top:14px"><div class="form-card">' +
          '<h2 style="font-size:17px;font-weight:800;margin-bottom:8px">ضيف مساعد</h2>' +
          '<div class="field"><label>إيميل المساعد</label><input type="text" id="tmEmail" dir="ltr" placeholder="name@example.com"></div>' +
          '<div class="field"><label>الصلاحية</label><select id="tmRole"><option value="assistant">مساعد — يضيف ويعدّل</option><option value="viewer">مشاهدة فقط</option></select></div>' +
          '<div class="field"><label>ملاحظة (اختياري)</label><input type="text" id="tmNote" placeholder="مثال: مساعد مادة العلوم"></div>' +
          '<button class="btn btn-primary btn-block" id="tmAdd">ضيف</button>' +
          '<div class="hint" style="margin-top:8px">لو ظهرت رسالة خطأ إن الجدول مش موجود، شغّل ملف <b>supabase/upgrade-stage3.sql</b> في Supabase.</div>' +
          "</div></div>";
      } else {
        html += '<div class="section" style="margin-top:14px"><div class="form-card"><div class="hint">إدارة المساعدين لصاحب الحساب بس.</div></div></div>';
      }
      view.innerHTML = html;

      view.querySelectorAll("[data-tm-del]").forEach(function (b) {
        b.onclick = function () {
          var em = b.getAttribute("data-tm-del");
          if (!confirm("تشيل صلاحية «" + em + "»؟")) return;
          API.removeAssistant(em).then(function () { toast("اتشالت"); screenTeam(); })
            .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
      });
      var add = document.getElementById("tmAdd");
      if (add) add.onclick = function () {
        var em = document.getElementById("tmEmail").value.trim();
        var rl = document.getElementById("tmRole").value;
        var nt = document.getElementById("tmNote").value.trim();
        if (!em) { toast("اكتب الإيميل"); return; }
        API.addAssistant(em, rl, nt).then(function () {
          toast("اتضاف — لازم يكون له حساب في Supabase بنفس الإيميل");
          screenTeam();
        }).catch(function (e) { toast("مشكلة: " + errMsg(e)); });
      };
    }).catch(function (e) {
      var m = String((e && e.message) || "") + " " + String((e && e.data && e.data.message) || "");
      view.innerHTML = /PGRST205|PGRST204|does not exist|schema cache/i.test(m)
        ? '<div class="error-box">جدول المساعدين لسه مش متعرّف — شغّل ملف <b>supabase/upgrade-stage3.sql</b>.</div>'
        : '<div class="error-box">' + esc(errMsg(e)) + "</div>";
    });
  }

  function route() {
    var h = location.hash.replace(/^#/, "") || "/";
    var p = h.split("/").filter(Boolean);
    window.scrollTo(0, 0);
    if (!p.length) return screenHome();
    if (p[0] === "stages") return screenStages();
    if (p[0] === "students") return screenStudents();
    if (p[0] === "student") return screenStudent(p[1]);
    if (p[0] === "stage") return screenStage(p[1]);
    if (p[0] === "materials") return screenMaterials();
    if (p[0] === "grade" && p[2] === "materials") return screenGradeMaterials(p[1]);
    if (p[0] === "grade") return screenGrade(p[1]);
    if (p[0] === "unit") return screenUnit(p[1]);
    if (p[0] === "lesson") return screenLesson(p[1]);
    if (p[0] === "assistant") return screenAssistant(p[1]);
    if (p[0] === "book") return screenBook();
    if (p[0] === "review") return screenReview();
    if (p[0] === "reports") return screenReports(p[1], p[2], p[3]);
    if (p[0] === "batch") return screenBatchReview(p[1]);
    if (p[0] === "chats") return screenChats();
    if (p[0] === "chat") return screenChat(p[1]);
    if (p[0] === "settings") return screenSettings();
    if (p[0] === "bank") return screenBank();
    if (p[0] === "audit") return screenAudit();
    if (p[0] === "backup") return screenBackup();
    if (p[0] === "team") return screenTeam();
    if (p[0] === "themes") return screenThemes();
    return screenHome();
  }

  function start() {
    var bar = document.getElementById("demoBar");
    if (bar) bar.hidden = E.LIVE;
    API.getSettings().then(function (s) {
      settings = s;
      if (E.applyTheme) E.applyTheme(settings);
      window.addEventListener("hashchange", route);
      route();
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">تعذّر التحميل: ' + esc(e.message || e) + "</div>";
    });
  }

  if (!E.LIVE) {
    start();
  } else if (E.hasSession()) {
    /* التحقق من الجلسة عند فتح اللوحة.
       ممنوع نطرد المدرس بسبب خطأ شبكة أو خطأ في جدول — ده كان بيخلي
       الدخول يضيع لوحده. بنطرده بس لما السيرفر يقول صريح إنه مش مدرس. */
    API.whoami().then(function (me) {
      if (me && me.kind === "teacher") return start();
      if (me && me.kind && me.kind !== "teacher") { E.logout(); screenLogin(); return; }
      sessionRetry();
    }).catch(function (e) {
      sessionRetry(e);
    });
    function sessionRetry(e) {
      view.innerHTML = '<div class="error-box">تعذّر التحقق من الجلسة' +
        (e && e.message ? ": " + esc(e.message) : "") +
        '<br><br><button class="btn btn-primary" id="sessRetry">إعادة المحاولة</button>' +
        ' <button class="btn" id="sessOut">خروج وإدخال تاني</button></div>';
      var r = document.getElementById("sessRetry");
      if (r) r.onclick = function () { location.reload(); };
      var o = document.getElementById("sessOut");
      if (o) o.onclick = function () { E.logout(); location.reload(); };
    }
  } else {
    screenLogin();
  }
})();
