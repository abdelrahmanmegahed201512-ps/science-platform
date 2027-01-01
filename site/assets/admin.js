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
      API.chatUnread(true).catch(function () { return 0; })
    ]).then(function (r) {
      var stages = r[0], grades = r[1], units = r[2], lessons = r[3], students = r[4] || [], requests = r[5] || [];
      var chatNew = Number(r[6]) || 0;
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
    API.getUnit(unitId).then(function (unit) {
      if (!unit) { location.hash = "#/stages"; return; }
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
        }
      });
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">' + esc(e.message || e) + "</div>";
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

  /* ---------------- محرر الدرس ---------------- */
  function screenLesson(lessonId) {
    view.innerHTML = loadingHtml();
    Promise.all([API.getLesson(lessonId), API.listFiles(lessonId), API.getQuiz(lessonId)]).then(function (r) {
      var l = r[0], files = r[1], quiz = r[2];
      if (!l) { view.innerHTML = '<div class="error-box">الدرس مش موجود</div>'; return; }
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

      /* الامتحان */
      html += '<div class="sec-head" style="padding:22px 0 10px"><h2>امتحان الدرس</h2>' +
        (quiz ? '<button class="mini" id="editQuizTitle" aria-label="تعديل">' + icon("pen", 15) + '</button><button class="mini danger" id="delQuiz" aria-label="حذف">' + icon("trash", 15) + "</button>" : "") +
        "</div>";
      if (!quiz) {
        html += '<div class="empty" style="padding:22px">مفيش امتحان على الدرس ده.<br><br>' +
          '<button class="btn btn-accent btn-sm" id="newQuiz">+ أنشئ امتحان</button></div>';
      } else {
        html += '<div class="list" id="qList">';
        html += '<div class="quiz-card" style="margin:0 0 10px"><h3>' + icon("quiz", 19) + " " + esc(quiz.title || "امتحان قصير") + "</h3>" +
          '<p id="qCount">جاري تحميل الأسئلة…</p></div>';
        html += "</div>";
        html += '<button class="btn btn-primary btn-block" id="addQ" style="margin-top:10px">+ إضافة سؤال</button>';
      }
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

      if (!quiz) {
        document.getElementById("newQuiz").onclick = function () {
          API.create("quizzes", { lesson_id: l.id, title: "امتحان " + l.title, is_published: true })
            .then(function () { toast("تم إنشاء الامتحان"); screenLesson(l.id); })
            .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
      } else {
        document.getElementById("editQuizTitle").onclick = function () {
          modal({
            title: "عنوان الامتحان",
            fields: [{ key: "title", label: "العنوان", value: quiz.title || "" }],
            onSubmit: function (v, close) {
              return API.update("quizzes", quiz.id, { title: v.title || "امتحان قصير" })
                .then(function () { close(); screenLesson(l.id); });
            }
          });
        };
        document.getElementById("delQuiz").onclick = function () {
          if (!confirm("تحذف الامتحان بكل أسئلته؟")) return;
          API.remove("quizzes", quiz.id).then(function () { toast("تم الحذف"); screenLesson(l.id); })
            .catch(function (e) { toast("مشكلة: " + errMsg(e)); });
        };
        API.getQuestions(quiz.id).then(function (questions) {
          var box = document.getElementById("qList");
          if (!box) return;
          var cnt = document.getElementById("qCount");
          if (cnt) cnt.textContent = questions.length ? questions.length + " أسئلة · التصحيح فوري" : "لسه مفيش أسئلة";
          var list = "";
          questions.forEach(function (q, i) {
            list += '<div class="q-row"><div class="n">' + (i + 1) + "</div>" +
              '<div class="body"><b>' + esc(q.question_text) + "</b><span>الصح: " +
              esc((q.options || [])[q.correct_index] || "—") + "</span></div>" +
              '<button class="mini" data-qedit="' + i + '" aria-label="تعديل">' + icon("pen", 15) + "</button>" +
              '<button class="mini danger" data-qdel="' + i + '" aria-label="حذف">' + icon("trash", 15) + "</button></div>";
          });
          box.insertAdjacentHTML("beforeend", list);
          box.querySelectorAll("[data-qedit]").forEach(function (el) {
            el.onclick = function () { editQuestion(quiz.id, questions[+el.getAttribute("data-qedit")], l.id); };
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
        document.getElementById("addQ").onclick = function () { editQuestion(quiz.id, null, l.id); };
      }
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">حصلت مشكلة: ' + esc(e.message || e) + "</div>";
    });
  }

  function editQuestion(quizId, q, lessonId) {
    var opts = q && Array.isArray(q.options) ? q.options : [];
    modal({
      title: q ? "تعديل السؤال" : "إضافة سؤال",
      fields: [
        { key: "text", label: "نص السؤال", type: "textarea", value: q ? q.question_text : "" },
        { key: "o0", label: "الاختيار الأول", value: opts[0] || "" },
        { key: "o1", label: "الاختيار الثاني", value: opts[1] || "" },
        { key: "o2", label: "الاختيار الثالث", value: opts[2] || "" },
        { key: "o3", label: "الاختيار الرابع (اختياري)", value: opts[3] || "" },
        {
          key: "correct", label: "الإجابة الصح", type: "select", value: String(q ? q.correct_index : 0),
          options: [{ v: "0", t: "الاختيار الأول" }, { v: "1", t: "الاختيار الثاني" }, { v: "2", t: "الاختيار الثالث" }, { v: "3", t: "الاختيار الرابع" }]
        }
      ],
      onSubmit: function (v, close) {
        if (!v.text) { toast("اكتب نص السؤال"); return; }
        var options = [v.o0, v.o1, v.o2, v.o3].filter(function (x) { return x && x.length; });
        if (options.length < 2) { toast("لازم اختيارين على الأقل"); return; }
        var ci = Number(v.correct);
        if (ci >= options.length) { toast("الإجابة الصح لازم تكون اختيار مكتوب"); return; }
        var row = { question_text: v.text, options: options, correct_index: ci };
        var p = q ? API.update("questions", q.id, row)
          : API.getQuestions(quizId).then(function (list) {
            return API.create("questions", Object.assign({ quiz_id: quizId, position: nextPos(list) }, row));
          });
        return p.then(function () { close(); toast("تم الحفظ"); screenLesson(lessonId); });
      }
    });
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
    API.getSettings().then(function (s) {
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

  function screenAssistant(tab) {
    AI.tab = tab || AI.tab || "exam";
    setTop("المساعد", "امتحانات · مذكرات · شهادات", "#/");
    view.innerHTML = loadingHtml();
    Promise.all([API.listGrades(), API.listStudents()]).then(function (r) {
      AI.grades = r[0] || [];
      AI.students = r[1] || [];
      var first = AI.grades[0];
      return (first ? API.listLessons(first.id) : Promise.resolve([])).then(function (ls) {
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
      '<button class="btn btn-primary btn-block" id="aiPrintMemo">طباعة المذكرة</button></div></div>';
    return html;
  }

  function certTabHtml() {
    var today = new Date();
    var iso = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    var d = AI.cert || {};
    var html = '<div class="form-card">' +
      '<div class="field"><label>اسم الطالب</label><input type="text" id="aiCertName" list="aiStudents" value="' + esc(d.name || "") + '" placeholder="اكتب اسم الطالب">' +
      '<datalist id="aiStudents">' + AI.students.map(function (s) {
        return '<option value="' + esc(s.full_name) + '"></option>';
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
        '<div class="form-actions" style="margin-top:12px">' +
        '<button class="btn btn-primary btn-block" id="aiPrintCert">طباعة الشهادة</button></div></div>';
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
        API.listLessons(id).then(function (ls) {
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

    var mc = document.getElementById("aiMakeCert");
    if (mc) mc.onclick = makeCert;
    var pc = document.getElementById("aiPrintCert");
    if (pc) pc.onclick = function () {
      if (!AI.cert) return;
      AIPRINT.open(AIPRINT.cert(AI.cert, printCtx()));
    };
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

  function makeCert() {
    var name = document.getElementById("aiCertName").value.trim();
    if (!name) { toast("اكتب اسم الطالب"); return; }
    AI.cert = {
      name: name,
      grade: document.getElementById("aiCertGrade").value.trim(),
      rank: document.getElementById("aiCertRank").value.trim(),
      reason: document.getElementById("aiCertReason").value.trim(),
      date: document.getElementById("aiCertDate").value
    };
    drawAssistant();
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
    setTop("مذكرات الصف", "شرح · مراجعة · أسئلة · امتحانات", "#/materials");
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
        '<div class="up-box"><input type="file" id="mkFile" accept="application/pdf">' +
        '<label for="mkFile"><span class="ic">' + icon("upload", 22) + "</span>ارفع ملف PDF</label>" +
        '<div class="hint" style="margin-top:6px">أقصى حجم 50 ميجا · PDF بس</div></div>' +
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
          html += '<div class="file-row"><div class="ico">PDF</div><div class="body"><b>' + esc(m.title) + "</b><span>" +
            esc(E.termShort(m.term)) +
            (m.size_bytes ? " · " + E.fmtSize(m.size_bytes) : "") +
            (mkDate(m.created_at) ? " · " + esc(mkDate(m.created_at)) : "") +
            (m.is_published === false ? " · مخفي" : "") + "</span></div>" +
            '<button class="mini" data-meye="' + i + '" title="' +
            (m.is_published === false ? "إظهار للطلبة" : "إخفاء عن الطلبة") + '" aria-label="إظهار أو إخفاء">' +
            icon("eye", 15) + "</button>" +
            '<button class="mini" data-medit="' + i + '" aria-label="تعديل">' + icon("pen", 15) + "</button>" +
            '<button class="mini danger" data-mdel="' + i + '" aria-label="حذف">' + icon("trash", 15) + "</button></div>";
        });
        html += "</div>";
      });
      html += '<div class="foot" style="margin-top:22px">أي ملف ترفعه هنا بيظهر لكل طلبة ' + esc(grade.name) + " فورًا.</div>";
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

      /* الرفع */
      var fileInput = document.getElementById("mkFile");
      fileInput.onchange = function () {
        var f = fileInput.files && fileInput.files[0];
        if (!f) return;
        if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") { toast("الملف لازم يكون PDF"); fileInput.value = ""; return; }
        if (f.size > 50 * 1024 * 1024) { toast("الملف أكبر من 50 ميجا"); fileInput.value = ""; return; }
        var title = (document.getElementById("mkTitle").value || "").trim() || f.name.replace(/\.pdf$/i, "");
        var termSel = E.termKey((document.getElementById("mkTerm") || {}).value);
        MK_TERM = termSel;
        fileInput.disabled = true;
        toast("جاري رفع الملف…");
        var upPath = null;
        API.upload(f, "materials").then(function (path) {
          upPath = path;
          return API.create("grade_materials", {
            grade_id: gradeId, kind: picked, title: title, storage_path: path,
            size_bytes: f.size, is_published: true, position: nextPos(mats), term: termSel
          });
        }).then(function () {
          toast("تم الرفع — الطلبة هيشوفوه");
          screenGradeMaterials(gradeId);
        }).catch(function (e) {
          if (upPath) API.deleteStorage(upPath).catch(function () {});
          fileInput.disabled = false;
          fileInput.value = "";
          toast("مشكلة: " + mkErr(e));
        });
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

      /* حذف */
      view.querySelectorAll("[data-mdel]").forEach(function (el) {
        el.onclick = function () {
          var m = mats[+el.getAttribute("data-mdel")];
          if (!confirm("تحذف «" + m.title + "»؟ الطلبة مش هيشوفوه تاني.")) return;
          API.remove("grade_materials", m.id).then(function () {
            return API.deleteStorage(m.storage_path).catch(function () {});
          }).then(function () { toast("تم الحذف"); screenGradeMaterials(gradeId); })
            .catch(function (e) { toast("مشكلة: " + mkErr(e)); });
        };
      });
    }).catch(function (e) {
      view.innerHTML = '<div class="error-box">' + esc(mkErr(e)) + "</div>";
    });
  }

  /* ---------------- استيراد كتاب الوزارة ---------------- */
  function screenBook() {
    setTop("استيراد كتاب", "من PDF لفصول ودروس في المنصة", "#/");
    view.innerHTML = "";
    if (window.EDU_BOOK) window.EDU_BOOK.mount(view);
    else view.innerHTML = '<div class="error-box">ملف book.js مش محمّل.</div>';
  }

  /* ---------------- التوجيه ---------------- */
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
    if (p[0] === "chats") return screenChats();
    if (p[0] === "chat") return screenChat(p[1]);
    if (p[0] === "settings") return screenSettings();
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
    API.whoami().then(function (me) {
      if (me && me.kind === "teacher") return start();
      E.logout();
      screenLogin();
    }).catch(function () { E.logout(); screenLogin(); });
  } else {
    screenLogin();
  }
})();
