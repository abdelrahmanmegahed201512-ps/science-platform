/* =========================================================
   المنصة التعليمية — ملفات الطباعة (امتحان · مذكرة · شهادة)
   بيبني صفحة HTML كاملة جاهزة للطباعة أو الحفظ PDF، بنفس
   هوية المنصة (اسمها + اسم المدرس + لونها).
   ========================================================= */
(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function nl2br(s) {
    return esc(s).replace(/\n/g, "<br>");
  }

  /* ---------------- الإطار العام ---------------- */
  function ctxOf(c) {
    c = c || {};
    return {
      site: c.site || "منصة التميز في العلوم",
      teacher: c.teacher || "د. عبد الرحمن مجاهد",
      headline: c.headline || "مدرس العلوم",
      brand: c.brand || "#0d9488",
      brandDark: c.brandDark || "#0f766e",
      logo: (String(c.teacher || "ع").replace(/^[\u0600-\u06FF]{1,3}\.\s*/, "").trim().charAt(0) || "ع")
    };
  }

  function fontHref() {
    try { return new URL("assets/fonts/cairo.css", location.href).href; }
    catch (e) { return "assets/fonts/cairo.css"; }
  }

  function watermark(text, color) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="190">' +
      '<text x="150" y="100" font-family="Cairo,Tahoma,sans-serif" font-size="15" fill="' + color +
      '" fill-opacity="0.07" text-anchor="middle" transform="rotate(-28 150 100)">' + esc(text) + "</text></svg>";
    return 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '")';
  }

  function shell(o) {
    var c = o.ctx;
    var page = o.landscape ? "@page{size:A4 landscape;margin:0}" : "@page{size:A4 portrait;margin:0}";
    var pad = o.landscape ? "10mm" : "12mm 13mm 14mm";
    var css = page + `
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0}
body{font-family:'Cairo',Tahoma,Arial,sans-serif;color:#0f172a;font-size:11.5pt;line-height:1.95;background:#fff}
.sheet{position:relative;z-index:1;padding:${pad}}
.wm{position:fixed;inset:0;z-index:0;background-image:${watermark(o.wm || c.site, c.brand)};
  background-repeat:repeat;pointer-events:none}
.brandbar{display:flex;align-items:center;gap:10px;border-bottom:2.5px solid ${c.brand};padding-bottom:7px;margin-bottom:12px}
.logo{width:34px;height:34px;border-radius:11px;background:${c.brand};color:#fff;display:flex;
  align-items:center;justify-content:center;font-weight:800;font-size:15pt;flex:0 0 auto}
.who b{display:block;font-size:13pt;color:${c.brandDark};line-height:1.4}
.who span{display:block;font-size:9pt;color:#64748b}
.tag{margin-inline-start:auto;font-size:9pt;font-weight:700;color:${c.brandDark};
  background:${c.brand}1a;border:1px solid ${c.brand}44;border-radius:999px;padding:3px 11px;white-space:nowrap}
h1.doc{font-size:17pt;margin:6px 0 2px;color:#0f172a}
.meta{font-size:9.5pt;color:#475569;margin-bottom:10px}
.rule{height:1px;background:#e2e8f0;margin:10px 0}
.students-line{display:flex;gap:18px;font-size:10pt;color:#334155;border:1px dashed #cbd5e1;
  border-radius:8px;padding:7px 11px;margin:10px 0 14px}
.students-line span{flex:1}
.q{margin:0 0 13px;break-inside:avoid;page-break-inside:avoid}
.q .head{display:flex;gap:7px;align-items:flex-start}
.q .num{flex:0 0 auto;width:22px;height:22px;border-radius:7px;background:${c.brand};color:#fff;
  font-size:9.5pt;font-weight:800;display:flex;align-items:center;justify-content:center;margin-top:2px}
.q .txt{flex:1;font-weight:600}
.q .pts{font-size:8.5pt;color:#94a3b8;white-space:nowrap;margin-inline-start:6px;font-weight:600}
.opts{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px;margin:6px 0 0 29px}
.opt{display:flex;gap:7px;align-items:flex-start;font-size:10.5pt;color:#1e293b}
.opt .b{flex:0 0 auto;width:19px;height:19px;border-radius:50%;border:1.4px solid #94a3b8;
  font-size:8.5pt;display:flex;align-items:center;justify-content:center;color:#475569;margin-top:2px}
.tf{display:flex;gap:10px;margin:6px 0 0 29px;font-size:10.5pt}
.tf .b{display:inline-flex;align-items:center;gap:6px}
.tf .box{width:14px;height:14px;border:1.4px solid #94a3b8;border-radius:4px;display:inline-block}
.lines{margin:6px 0 0 29px}
.lines i{display:block;border-bottom:1px dotted #cbd5e1;height:20px}
.foot{margin-top:16px;border-top:1px solid #e2e8f0;padding-top:7px;font-size:8.5pt;color:#94a3b8;
  display:flex;justify-content:space-between}
.pagebreak{page-break-before:always;break-before:page}
.key-item{margin:0 0 10px;break-inside:avoid}
.key-item .a{color:${c.brandDark};font-weight:700}
h2.sec{font-size:12.5pt;color:${c.brandDark};margin:14px 0 6px;display:flex;align-items:center;gap:8px}
h2.sec:before{content:"";width:4px;height:15px;border-radius:2px;background:${c.brand};display:inline-block}
.obj{margin:0;padding-inline-start:20px;font-size:10.5pt}
.obj li{margin-bottom:4px}
.body p{margin:0 0 8px;font-size:10.8pt}
.ex{background:${c.brand}0f;border:1px solid ${c.brand}33;border-radius:10px;padding:9px 12px;margin:10px 0}
.ex b{display:block;font-size:10pt;color:${c.brandDark};margin-bottom:4px}
.ex ul{margin:0;padding-inline-start:18px;font-size:10.3pt}
.qa{border:1px solid #e2e8f0;border-radius:10px;padding:9px 12px;margin-top:10px}
.qa .row{font-size:10.3pt;margin-bottom:6px}
.qa .row b{color:${c.brandDark}}
.qa .row span{color:#334155}
`;
    return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
      "<title>" + esc(o.title || c.site) + "</title>" +
      '<link rel="stylesheet" href="' + fontHref() + '">' +
      "<style>" + css + "</style></head><body>" +
      '<div class="wm" aria-hidden="true"></div><div class="sheet">' + o.body + "</div></body></html>";
  }

  function brandbar(c, tag) {
    return '<div class="brandbar"><div class="logo">' + esc(c.logo) + "</div>" +
      '<div class="who"><b>' + esc(c.site) + "</b><span>" + esc(c.teacher) + " · " + esc(c.headline) + "</span></div>" +
      '<div class="tag">' + esc(tag) + "</div></div>";
  }

  function foot(c) {
    return '<div class="foot"><span>' + esc(c.site) + " · " + esc(c.teacher) + "</span><span>" + esc(c.headline) + "</span></div>";
  }

  var LETTERS = ["أ", "ب", "ج", "د", "هـ"];

  /* ---------------- الامتحان ---------------- */
  function examQuestions(exam) {
    var out = "";
    (exam.questions || []).forEach(function (q, i) {
      var pts = Number(q.points) > 0 ? Number(q.points) : 1;
      out += '<div class="q"><div class="head"><div class="num">' + (i + 1) + "</div>" +
        '<div class="txt">' + nl2br(q.text) +
        '<span class="pts">(' + (pts === 1 ? "درجة واحدة" : pts + " درجات") + ")</span></div></div>";
      if (q.type === "mcq" && Array.isArray(q.options) && q.options.length) {
        out += '<div class="opts">' + q.options.map(function (o, oi) {
          return '<div class="opt"><span class="b">' + (LETTERS[oi] || oi + 1) + "</span><span>" + nl2br(o) + "</span></div>";
        }).join("") + "</div>";
      } else if (q.type === "truefalse") {
        out += '<div class="tf"><span class="b"><i class="box"></i> صح</span><span class="b"><i class="box"></i> خطأ</span></div>';
      } else {
        out += '<div class="lines"><i></i><i></i><i></i></div>';
      }
      out += "</div>";
    });
    return out;
  }

  function exam(exam, ctx, withAnswers) {
    var c = ctxOf(ctx);
    var total = (exam.questions || []).reduce(function (s, q) { return s + (Number(q.points) > 0 ? Number(q.points) : 1); }, 0);
    var body = brandbar(c, withAnswers ? "نموذج الإجابة" : "امتحان") +
      '<h1 class="doc">' + esc(exam.title || "امتحان مادة العلوم") + "</h1>" +
      '<div class="meta">' + esc(exam.instructions || "") + "</div>";
    if (!withAnswers) {
      body += '<div class="students-line"><span>الاسم: ................................</span>' +
        "<span>الصف: ................................</span>" +
        "<span>الدرجة: " + (total || "—") + "</span></div>";
    } else {
      body += '<div class="meta">الدرجة الكلية: ' + (total || "—") + "</div>";
    }

    if (withAnswers) {
      body += '<h2 class="sec">الإجابات النموذجية</h2>';
      (exam.questions || []).forEach(function (q, i) {
        body += '<div class="key-item"><b>' + (i + 1) + ".</b> " + nl2br(q.text) +
          '<div class="a">الإجابة: ' + nl2br(q.answer || "—") + "</div></div>";
      });
      body += foot(c);
      return shell({ ctx: c, body: body, title: "نموذج إجابة — " + (exam.title || "") });
    }

    body += examQuestions(exam) + foot(c);
    return shell({ ctx: c, body: body, title: exam.title || "امتحان" });
  }

  /* ---------------- المذكرة ---------------- */
  function memo(m, ctx) {
    var c = ctxOf(ctx);
    var body = brandbar(c, "مذكرة شرح") +
      '<h1 class="doc">' + esc(m.title || "مذكرة شرح") + "</h1>" +
      '<div class="meta">إعداد: ' + esc(c.teacher) + " · " + esc(c.site) + "</div>";

    if (Array.isArray(m.objectives) && m.objectives.length) {
      body += '<h2 class="sec">أهداف الدرس</h2><ul class="obj">' +
        m.objectives.map(function (o) { return "<li>" + nl2br(o) + "</li>"; }).join("") + "</ul>";
    }
    (m.sections || []).forEach(function (s) {
      body += '<h2 class="sec">' + esc(s.heading || "") + "</h2>" +
        '<div class="body"><p>' + nl2br(s.body || "") + "</p></div>";
    });
    if (Array.isArray(m.examples) && m.examples.length) {
      body += '<div class="ex"><b>أمثلة من الحياة</b><ul>' +
        m.examples.map(function (e) { return "<li>" + nl2br(e) + "</li>"; }).join("") + "</ul></div>";
    }
    if (Array.isArray(m.quick_questions) && m.quick_questions.length) {
      body += '<h2 class="sec">أسئلة تقييم سريعة</h2><div class="qa">' +
        m.quick_questions.map(function (q, i) {
          return '<div class="row"><b>' + (i + 1) + ". " + nl2br(q.q || "") + '</b><br><span>الإجابة: ' +
            nl2br(q.a || "") + "</span></div>";
        }).join("") + "</div>";
    }
    body += foot(c);
    return shell({ ctx: c, body: body, title: m.title || "مذكرة شرح" });
  }

  /* ---------------- الشهادة ---------------- */
  function cert(data, ctx) {
    var c = ctxOf(ctx);
    var d = data || {};
    var dateStr = "";
    if (d.date) {
      try {
        var dt = new Date(String(d.date) + "T12:00:00");
        dateStr = isNaN(dt.getTime()) ? String(d.date)
          : dt.toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" });
      } catch (e) { dateStr = String(d.date); }
    }
    var body =
      '<div style="border:2.5px solid ' + c.brand + ';border-radius:16px;padding:16px 18px;min-height:178mm;' +
      'display:flex;flex-direction:column;justify-content:space-between;position:relative;overflow:hidden">' +
      '<div style="position:absolute;inset:6px;border:1px solid ' + c.brand + '55;border-radius:12px;pointer-events:none"></div>' +
      '<div style="display:flex;align-items:center;gap:10px;position:relative">' +
      '<div class="logo" style="width:40px;height:40px;border-radius:12px;font-size:16pt">' + esc(c.logo) + "</div>" +
      '<div class="who" style="line-height:1.5"><b style="font-size:14pt">' + esc(c.site) + "</b>" +
      '<span style="font-size:9.5pt;color:#64748b">' + esc(c.teacher) + " · " + esc(c.headline) + "</span></div>" +
      '<div style="margin-inline-start:auto;font-size:9pt;color:#94a3b8">' + esc(dateStr) + "</div></div>" +

      '<div style="text-align:center;position:relative;margin:6px 0">' +
      '<div style="font-size:13pt;color:' + c.brandDark + ';letter-spacing:6px;font-weight:700">شهادة تقدير</div>' +
      '<div style="font-size:10.5pt;color:#64748b;margin-top:4px">Certificate of Appreciation</div>' +
      '<div style="width:70px;height:3px;border-radius:2px;background:' + c.brand + ';margin:10px auto"></div>' +
      '<div style="font-size:11pt;color:#334155">تُمنح هذه الشهادة إلى</div>' +
      '<div style="font-size:26pt;font-weight:800;color:' + c.brandDark + ';margin:8px 0 2px;line-height:1.5">' +
      esc(d.name || "اسم الطالب") + "</div>" +
      (d.grade ? '<div style="font-size:11pt;color:#475569">' + esc(d.grade) + "</div>" : "") +
      '<div style="font-size:11.5pt;color:#334155;margin:16px auto 0;max-width:150mm;line-height:2.1">' +
      nl2br(d.reason || "تقديرًا لاجتهاده وتفوقه في مادة العلوم") + "</div>" +
      (d.rank ? '<div style="margin-top:10px;display:inline-block;background:' + c.brand + '14;color:' + c.brandDark +
        ';border:1px solid ' + c.brand + '44;border-radius:999px;padding:4px 16px;font-size:10.5pt;font-weight:700">' +
        esc(d.rank) + "</div>" : "") +
      "</div>" +

      '<div style="display:flex;align-items:flex-end;justify-content:space-between;position:relative">' +
      '<div style="text-align:center;min-width:60mm"><div style="border-top:1.5px solid #cbd5e1;padding-top:6px;' +
      'font-size:10.5pt;font-weight:700">' + esc(c.teacher) + '</div><div style="font-size:8.5pt;color:#94a3b8">' +
      esc(c.headline) + "</div></div>" +
      '<div style="text-align:center;min-width:45mm"><div style="border-top:1.5px solid #cbd5e1;padding-top:6px;' +
      'font-size:10pt;color:#64748b">التاريخ</div><div style="font-size:9.5pt;color:#94a3b8">' + esc(dateStr) + "</div></div>" +
      "</div></div>";
    return shell({ ctx: c, body: body, title: "شهادة تقدير — " + (d.name || ""), landscape: true, wm: c.site });
  }

  /* ---------------- الطباعة ---------------- */
  function open(html) {
    var w = null;
    try { w = window.open("", "_blank"); } catch (e) { w = null; }
    if (w && w.document) {
      w.document.open();
      w.document.write(html);
      w.document.close();
      setTimeout(function () {
        try { w.focus(); w.print(); } catch (e) {}
      }, 800);
      return true;
    }
    // لو المتصفح منع النافذة: نطبع من إطار مخفي
    var old = document.getElementById("printFrame");
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var f = document.createElement("iframe");
    f.id = "printFrame";
    f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0";
    document.body.appendChild(f);
    f.onload = function () {
      setTimeout(function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) {} }, 300);
    };
    f.srcdoc = html;
    return true;
  }

  window.AIPRINT = { exam: exam, memo: memo, cert: cert, open: open, ctxOf: ctxOf };
})();
