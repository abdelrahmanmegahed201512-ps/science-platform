/* =========================================================
   عرض المذكرة: نص + أشكال من صفحات الكتاب + خريطة ذهنية
   ---------------------------------------------------------
   المذكرة بتتخزن نص عادي فيه علامات بسيطة:
     # عنوان المذكرة
     ## عنوان قسم
     - نقطة في قايمة
     [[شكل: مسار | تعليق]]        ← صورة/رسم من صفحات الكتاب
     <<خريطة>> ... <</خريطة>>     ← الخريطة الذهنية (شجرة بالشرطات)

   الملف ده بيحوّلها لوثيقة بشكل المنصة (اسمها + علامتها المائية +
   خطها وألوانها) مش صفحة كتاب: عنوان، أقسام، أشكال مؤطّرة بتعليق،
   وخريطة ذهنية بترسم بالـHTML. بتتبع وضع المنصة (نهاري/ليلي)،
   وبتنطبع لوحدها على A4.

   العلامة المائية من نفس إعدادات المنصة: watermark_text و
   watermark_opacity (نفس اللي على فيديوهات الدروس والملفات).

   EDU_MEMO.html(memo, {title, meta})  ← HTML جاهز
   EDU_MEMO.hydrate(root)              ← بيجيب روابط الصور
   EDU_MEMO.print(memo, opts)          ← نافذة طباعة
   ========================================================= */
(function () {
  "use strict";

  var E = window.EDU || {};

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  var FIG_RE = /^\[\[\s*شكل\s*:\s*([^|\]]+?)\s*(?:\|\s*([^\]]*?)\s*)?\]\]$/;
  var MAP_OPEN = /^<<\s*(?:خريطة|خريطه|map)\s*>>$/i;
  var MAP_CLOSE = /^<<\s*\/\s*(?:خريطة|خريطه|map)\s*>>$/i;

  /* ---------------- إعدادات المنصة (الاسم + العلامة المائية) ---------------- */
  var SET = null;
  var SET_WAIT = null;

  function settings() {
    if (SET) return Promise.resolve(SET);
    if (SET_WAIT) return SET_WAIT;
    var api = E.API;
    if (!api || !api.getSettings) return Promise.resolve(null);
    SET_WAIT = api.getSettings().then(function (s) {
      SET = s || null;
      applyWatermark();
      return SET;
    }).catch(function () { return null; });
    return SET_WAIT;
  }

  function siteName() {
    return (SET && (SET.site_title || SET.watermark_text)) || "منصة التميز في العلوم";
  }
  function teacherName() {
    return (SET && SET.teacher_name) || "مذكرة شرح";
  }
  function wmText() {
    return (SET && (SET.watermark_text || SET.site_title)) || "منصة التميز في العلوم";
  }
  function wmAlpha() {
    var v = SET && SET.watermark_opacity != null ? Number(SET.watermark_opacity) : 16;
    if (!isFinite(v) || v <= 0) v = 16;
    return Math.max(0.04, Math.min(0.6, v / 100));
  }
  function brand() {
    try {
      var cs = getComputedStyle(document.documentElement);
      var b = (cs.getPropertyValue("--brand") || "").trim();
      if (b) return b;
    } catch (e) {}
    return "#0d9488";
  }

  /* بلاطة العلامة المائية — نفس فكرة علامة فيديوهات الدروس: نص مائل
     متكرر، بيتكرر ورا المحتوى ومش بيمنع أي ضغطة */
  function wmTile() {
    var t = wmText();
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150">' +
      '<text x="150" y="80" font-family="Cairo,Tahoma,sans-serif" font-size="15" font-weight="700" ' +
      'fill="#0f766e" fill-opacity="1" text-anchor="middle" transform="rotate(-26 150 80)">' + esc(t) + "</text></svg>";
    return 'url("data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '")';
  }

  function applyWatermark() {
    var nodes = document.querySelectorAll(".mv-wm");
    Array.prototype.forEach.call(nodes, function (n) {
      n.style.backgroundImage = wmTile();
      n.style.opacity = String(wmAlpha());
    });
    /* الاسم اللي في الترويسة بيتحدّث لما إعدادات المنصة توصل */
    var who = document.querySelectorAll(".mv-who b");
    Array.prototype.forEach.call(who, function (b) { b.textContent = siteName(); });
    var sub = document.querySelectorAll(".mv-who span");
    Array.prototype.forEach.call(sub, function (b) { b.textContent = teacherName(); });
  }

  /* ---------------- التنسيقات ---------------- */
  var CSS = [
    ".mv-doc{position:relative;background:var(--card);color:var(--ink);border:1px solid var(--line);border-radius:16px;overflow:hidden;line-height:1.95;font-size:15px}",
    ".mv-wm{position:absolute;inset:0;z-index:0;pointer-events:none;background-repeat:repeat;background-size:250px 125px;opacity:.16}",
    ".mv-sheet{position:relative;z-index:1;padding:12px 12px 14px}",
    ".mv-brand{display:flex;align-items:center;gap:9px;padding:10px 12px;margin:-12px -12px 12px;background:var(--card-2);border-bottom:2.5px solid var(--brand)}",
    ".mv-logo{width:34px;height:34px;border-radius:11px;background:var(--brand);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:16px;flex:0 0 auto}",
    ".mv-who{display:flex;flex-direction:column;line-height:1.45;min-width:0}",
    ".mv-who b{font-size:14px;color:var(--brand-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".mv-who span{font-size:11.5px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".mv-tag{margin-inline-start:auto;font-size:11px;font-weight:800;color:var(--brand-ink);background:var(--brand-soft);border-radius:999px;padding:3px 10px;white-space:nowrap}",
    ".mv-doc .mv-h{font-size:20px;font-weight:800;color:var(--brand-ink);margin:2px 0 4px;line-height:1.5}",
    ".mv-meta{font-size:12px;color:var(--muted);margin:0 0 10px;padding-bottom:8px;border-bottom:1px dashed var(--line)}",
    ".mv-doc .mv-sec{display:flex;align-items:center;gap:7px;font-size:16px;font-weight:800;color:var(--brand-ink);margin:16px 0 6px}",
    ".mv-doc .mv-sec::before{content:'';width:9px;height:9px;border-radius:3px;background:var(--brand);flex:0 0 auto}",
    ".mv-doc .mv-p{margin:0 0 9px}",
    ".mv-doc .mv-ul{margin:0 0 10px;padding:0;list-style:none}",
    ".mv-doc .mv-ul li{position:relative;padding-inline-start:16px;margin:0 0 5px}",
    ".mv-doc .mv-ul li::before{content:'';position:absolute;inset-inline-start:3px;top:11px;width:7px;height:7px;border-radius:50%;background:var(--brand);opacity:.55}",
    ".mv-doc .mv-fig{margin:13px 0;border:1px solid var(--line);border-radius:14px;overflow:hidden;background:#fff;box-shadow:var(--shadow);break-inside:avoid;page-break-inside:avoid}",
    ".mv-doc .mv-fig img{display:block;width:100%;height:auto;background:#fff;max-height:62vh;object-fit:contain;object-position:top}",
    ".mv-doc .mv-fig figcaption{display:flex;align-items:center;gap:6px;padding:6px 10px;font-size:12.5px;color:var(--muted);background:var(--card-2);border-top:1px solid var(--line)}",
    ".mv-doc .mv-fig figcaption b{color:var(--brand-ink);font-size:12px}",
    ".mv-map{margin:14px 0;padding:10px;border-radius:16px;background:var(--card-2);border:1px solid var(--line);break-inside:avoid;page-break-inside:avoid}",
    ".mv-map-t{font-size:12.5px;font-weight:800;color:var(--muted);margin-bottom:8px}",
    ".mv-map-c{display:block;text-align:center;font-weight:800;font-size:15px;color:#fff;background:var(--brand);border-radius:999px;padding:8px 12px;margin:0 auto 10px;max-width:100%}",
    ".mv-map-bs{display:grid;gap:8px}",
    ".mv-map-b{position:relative;border:1px solid var(--line);background:var(--card);border-radius:12px;padding:8px 10px 9px}",
    ".mv-map-b::before{content:'';position:absolute;inset-inline-start:16px;top:-9px;width:2px;height:9px;background:var(--line)}",
    ".mv-map-bt{font-weight:800;font-size:14px;color:var(--brand-ink);margin-bottom:6px}",
    ".mv-map-is{display:flex;flex-wrap:wrap;gap:6px}",
    ".mv-map-i{font-size:12.5px;line-height:1.7;background:var(--brand-soft);color:var(--brand-ink);border-radius:999px;padding:3px 10px}",
    ".mv-foot{margin-top:12px;padding-top:8px;border-top:1px dashed var(--line);font-size:11.5px;color:var(--muted);display:flex;justify-content:space-between;gap:8px}",
    "@media (max-width:420px){.mv-sheet{padding:10px}.mv-brand{margin:-10px -10px 10px;padding:9px 10px}.mv-doc .mv-h{font-size:17px}.mv-doc .mv-sec{font-size:15px}.mv-tag{font-size:10px;padding:2px 8px}}"
  ].join("");

  function ensureCss() {
    if (!document.head || document.getElementById("mvCss")) return;
    var st = document.createElement("style");
    st.id = "mvCss";
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ---------------- قراءة الخريطة الذهنية ---------------- */
  function parseMap(lines) {
    var center = "", branches = [];
    (lines || []).forEach(function (raw) {
      var line = String(raw || "").replace(/\s+$/, "");
      if (!line.trim()) return;
      var m = line.match(/^(\s*)(-{1,3}|\*{1,3}|\u2022)\s*(.+)$/);
      if (!m) {
        if (!center) center = line.trim();
        else if (branches.length) branches[branches.length - 1].items.push(line.trim());
        return;
      }
      var depth = Math.floor(m[1].replace(/\t/g, "  ").length / 2) + m[2].length - 1;
      var text = m[3].trim();
      if (depth <= 0 || !branches.length) branches.push({ t: text, items: [] });
      else branches[branches.length - 1].items.push(text);
    });
    return { center: center, branches: branches.filter(function (b) { return b.t; }) };
  }

  /* لو المذكرة مفيهاش خريطة مكتوبة: بنبنيها من عناوين الأقسام ونقطها */
  function mapFromDoc(lines) {
    var center = "";
    var branches = [];
    var cur = null;
    lines.forEach(function (raw) {
      var line = String(raw || "").trim();
      if (!line) return;
      if (/^#\s+/.test(line) && !/^##/.test(line)) { if (!center) center = line.replace(/^#\s+/, "").trim(); return; }
      if (/^##\s+/.test(line)) { cur = { t: line.replace(/^#{2,3}\s+/, "").trim(), items: [] }; branches.push(cur); return; }
      if (/^[-•*]\s+/.test(line) && cur && cur.items.length < 4) {
        cur.items.push(line.replace(/^[-•*]\s+/, "").trim());
      }
    });
    branches = branches.filter(function (b) { return b.t && b.items.length; });
    if (branches.length < 2) return null;
    return { center: center || branches[0].t, branches: branches };
  }

  function mapHtml(map, withLabel) {
    if (!map || !map.branches || !map.branches.length) return "";
    var html = '<div class="mv-map">' +
      (withLabel === false ? "" : '<div class="mv-map-t">خريطة ذهنية للدرس</div>') +
      '<div class="mv-map-c">' + esc(map.center || "الدرس") + "</div>" +
      '<div class="mv-map-bs">';
    map.branches.forEach(function (b) {
      html += '<div class="mv-map-b"><div class="mv-map-bt">' + esc(b.t) + "</div>";
      if (b.items && b.items.length) {
        html += '<div class="mv-map-is">' +
          b.items.map(function (it) { return '<span class="mv-map-i">' + esc(it) + "</span>"; }).join("") +
          "</div>";
      }
      html += "</div>";
    });
    return html + "</div></div>";
  }

  /* ---------------- تحويل نص المذكرة لوثيقة ---------------- */
  var AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
  function arNum(n) {
    return String(n).split("").map(function (d) { return AR_DIGITS.charAt(+d); }).join("");
  }

  function bodyHtml(memo) {
    var raw = String(memo == null ? "" : memo).replace(/\r/g, "");
    if (raw.charAt(0) === "{") {
      try {
        var j = JSON.parse(raw);
        if (j && typeof j.memo === "string") raw = j.memo;
      } catch (e) {}
    }
    var lines = raw.split("\n");
    var out = "";
    var para = [], list = null, map = null, mapLines = null, figNo = 0, lastHead = "";

    function flushPara() {
      if (!para.length) return;
      out += '<p class="mv-p">' + para.map(function (t) { return esc(t); }).join("<br>") + "</p>";
      para = [];
    }
    function flushList() {
      if (!list) return;
      out += '<ul class="mv-ul">' + list.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>";
      list = null;
    }
    function flushAll() { flushPara(); flushList(); }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var t = line.trim();

      if (mapLines) {
        if (MAP_CLOSE.test(t)) {
          map = parseMap(mapLines);
          out += mapHtml(map, !/خريطة/.test(lastHead));
          mapLines = null;
        } else mapLines.push(line);
        continue;
      }
      if (MAP_OPEN.test(t)) { flushAll(); mapLines = []; continue; }
      if (!t) { flushAll(); continue; }

      var fm = t.match(FIG_RE);
      if (fm) {
        flushAll();
        figNo++;
        out += '<figure class="mv-fig"><img data-fig="' + esc(fm[1]) + '" alt="' + esc(fm[2] || "شكل من الكتاب") +
          '" loading="lazy"><figcaption><b>شكل ' + arNum(figNo) + "</b>" +
          (fm[2] ? '<span>' + esc(fm[2]) + "</span>" : "") + "</figcaption></figure>";
        continue;
      }
      if (/^##\s+/.test(t) || /^###\s+/.test(t)) {
        flushAll();
        lastHead = t.replace(/^#{2,3}\s+/, "");
        out += '<div class="mv-sec">' + esc(lastHead) + "</div>";
        continue;
      }
      if (/^#\s+/.test(t)) {
        flushAll();
        out += '<div class="mv-h">' + esc(t.replace(/^#\s+/, "")) + "</div>";
        continue;
      }
      if (/^[-•*]\s+/.test(t)) {
        flushPara();
        if (!list) list = [];
        list.push(t.replace(/^[-•*]\s+/, ""));
        continue;
      }
      flushList();
      para.push(t);
    }
    if (mapLines && mapLines.length) out += mapHtml(parseMap(mapLines));
    flushAll();
    if (!map) {
      var auto = mapFromDoc(lines);
      if (auto) out += mapHtml(auto);
    }
    return out || '<p class="mv-p">مفيش نص في المذكرة.</p>';
  }

  function norm(s) {
    return String(s == null ? "" : s).replace(/[\u0610-\u061A\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
      .replace(/[^\u0600-\u06FF0-9a-zA-Z]+/g, " ").replace(/\s+/g, " ").trim();
  }

  function firstHeading(memo) {
    var lines = String(memo || "").replace(/\r/g, "").split("\n");
    for (var i = 0; i < lines.length; i++) {
      var t = lines[i].trim();
      if (!t) continue;
      if (/^#\s+/.test(t) && !/^##/.test(t)) return t.replace(/^#\s+/, "").trim();
      return "";
    }
    return "";
  }

  function html(memo, opts) {
    ensureCss();
    var o = opts || {};
    settings();
    /* لو المذكرة نفسها بادئة بعنوان الدرس، مش بنكرره فوقها */
    if (o.title && norm(firstHeading(memo)) === norm(o.title)) o = Object.assign({}, o, { title: "" });
    var site = o.site || siteName();
    var teacher = o.teacher || teacherName();
    var initial = String(teacher || site).replace(/^[\u0600-\u06FF]{1,3}\.\s*/, "").trim().charAt(0) || "ع";
    var meta = o.meta ? '<div class="mv-meta">' + esc(o.meta) + "</div>" : "";
    return '<div class="mv-doc"' + (o.id ? ' id="' + esc(o.id) + '"' : "") + ">" +
      '<div class="mv-wm" style="background-image:' + wmTile() + ";opacity:" + wmAlpha() + '"></div>' +
      '<div class="mv-sheet">' +
        '<div class="mv-brand"><div class="mv-logo">' + esc(initial) + "</div>" +
          '<div class="mv-who"><b>' + esc(site) + "</b><span>" + esc(teacher) + "</span></div>" +
          '<span class="mv-tag">مذكرة شرح</span></div>' +
        (o.title ? '<div class="mv-h">' + esc(o.title) + "</div>" : "") +
        meta +
        bodyHtml(memo) +
        '<div class="mv-foot"><span>' + esc(site) + "</span><span>مذكرة شرح" + (o.foot ? " — " + esc(o.foot) : "") + "</span></div>" +
      "</div></div>";
  }

  /* ---------------- روابط الصور ---------------- */
  function hydrate(root) {
    var box = root || document;
    var imgs = box.querySelectorAll("img[data-fig]");
    var jobs = [];
    if (imgs.length) {
      Array.prototype.forEach.call(imgs, function (img) {
        var path = img.getAttribute("data-fig") || "";
        if (!path || img.getAttribute("src")) return;
        if (/^(https?:|data:|blob:)/i.test(path)) { img.src = path; return; }
        var api = E.API;
        if (!api || !api.fileUrl) return;
        jobs.push(api.fileUrl(path).then(function (u) { if (u) img.src = u; }).catch(function () {}));
      });
    }
    return Promise.all(jobs);
  }

  /* ---------------- الطباعة ----------------
     المذكرة وثيقة لوحدها: صفحاتها بتيجي من محتواها هي، مش من صفحات الكتاب.
     بنقسّمها لصفحات A4 بنفسها، وكل صفحة ليها ترقيمها «صفحة ١ من ٣» باسم
     المنصة، والعلامة المائية بتتكرر على كل صفحة. */
  var PRINT_CSS = [
    "@page{size:A4;margin:0}",
    "*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}",
    "html,body{margin:0;padding:0;background:#fff}",
    "body{font-family:'Cairo',Tahoma,Arial,sans-serif;color:#0f172a;font-size:11.5pt;line-height:1.9}",
    ".mv-page{width:210mm;height:297mm;padding:12mm 13mm 16mm;position:relative;overflow:hidden;background:#fff;page-break-after:always;break-after:page}",
    ".mv-page:last-child{page-break-after:auto;break-after:auto}",
    ".mv-page .mv-wm{position:absolute;inset:0;background-repeat:repeat;background-size:250px 125px;pointer-events:none}",
    ".mv-page-inner{position:relative;z-index:1;height:250mm;overflow:hidden}",
    ".mv-runhead{position:relative;z-index:1;display:flex;justify-content:space-between;gap:8px;font-size:8.5pt;color:#94a3b8;border-bottom:1px solid #e3eae8;padding-bottom:2mm;margin-bottom:4mm}",
    ".mv-page-foot{position:absolute;inset-inline:13mm;bottom:6mm;z-index:1;display:flex;justify-content:space-between;gap:8px;font-size:8.5pt;color:#64748b;border-top:1px dashed #cbd5e1;padding-top:2mm}",
    ".mv-brand{display:flex;align-items:center;gap:9px;border-bottom:2.5px solid #0d9488;padding-bottom:7px;margin-bottom:10px}",
    ".mv-logo{width:32px;height:32px;border-radius:10px;background:#0d9488;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:14pt;flex:0 0 auto}",
    ".mv-who b{display:block;font-size:12.5pt;color:#0f766e}",
    ".mv-who span{display:block;font-size:9pt;color:#64748b}",
    ".mv-tag{margin-inline-start:auto;font-size:9pt;font-weight:700;color:#0f766e;background:#d7f5f0;border:1px solid #99e0d5;border-radius:999px;padding:3px 11px;white-space:nowrap}",
    ".mv-doc .mv-h,.mv-page .mv-h{font-size:17pt;font-weight:800;color:#0f766e;margin:0 0 3px;line-height:1.5}",
    ".mv-meta{font-size:9.5pt;color:#64748b;margin:0 0 8px;padding-bottom:6px;border-bottom:1px dashed #cbd5e1}",
    ".mv-page .mv-sec{font-size:12.5pt;font-weight:800;color:#0f766e;margin:11px 0 4px;border-bottom:1px solid #e3eae8;padding-bottom:3px}",
    ".mv-page .mv-p{margin:0 0 7px}",
    ".mv-page .mv-ul{margin:0 0 8px;padding:0;list-style:none}",
    ".mv-page .mv-ul li{position:relative;padding-inline-start:14px;margin:0 0 3px}",
    ".mv-page .mv-ul li::before{content:'';position:absolute;inset-inline-start:2px;top:7px;width:5px;height:5px;border-radius:50%;background:#0d9488}",
    ".mv-page .mv-fig{margin:9px 0;border:1px solid #cbd5e1;border-radius:10px;overflow:hidden;break-inside:avoid;page-break-inside:avoid}",
    ".mv-page .mv-fig img{display:block;width:100%;height:auto;max-height:110mm;object-fit:contain;object-position:top}",
    ".mv-page .mv-fig figcaption{display:flex;gap:6px;padding:4px 8px;font-size:9pt;color:#64748b;background:#f8fafc;border-top:1px solid #e3eae8}",
    ".mv-page .mv-fig figcaption b{color:#0f766e}",
    ".mv-map{margin:10px 0;padding:8px;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc;break-inside:avoid;page-break-inside:avoid}",
    ".mv-map-t{font-size:9pt;font-weight:800;color:#64748b;margin-bottom:6px}",
    ".mv-map-c{display:block;text-align:center;font-weight:800;color:#fff;background:#0d9488;border-radius:999px;padding:6px 10px;margin:0 auto 8px}",
    ".mv-map-bs{display:grid;grid-template-columns:1fr 1fr;gap:6px}",
    ".mv-map-b{border:1px solid #cbd5e1;background:#fff;border-radius:9px;padding:6px 8px}",
    ".mv-map-bt{font-weight:800;font-size:10.5pt;color:#0f766e;margin-bottom:3px}",
    ".mv-map-is{display:flex;flex-wrap:wrap;gap:4px}",
    ".mv-map-i{font-size:9pt;background:#d7f5f0;color:#0f766e;border-radius:999px;padding:2px 8px}",
    ".mv-foot{margin-top:9px;padding-top:6px;border-top:1px dashed #cbd5e1;font-size:8.5pt;color:#64748b;display:flex;justify-content:space-between;gap:8px}"
  ].join("");

  /* سكربت التقسيم: بيشتغل جوه نافذة الطباعة بعد ما الصور تحمّل */
  function pageScript() {
    return [
      "(function(){",
      "  function go(){",
      "    var doc=document.querySelector('.mv-doc');",
      "    if(!doc){try{window.print()}catch(e){}return}",
      "    var sheet=doc.querySelector('.mv-sheet');",
      "    var wm=doc.querySelector('.mv-wm');",
      "    var nodes=sheet?Array.prototype.slice.call(sheet.children):[];",
      "    var wmStyle=wm?(wm.getAttribute('style')||''):'';",
      "    var site=document.body.getAttribute('data-site')||'';",
      "    var title=document.body.getAttribute('data-title')||'';",
      "    doc.parentNode.removeChild(doc);",
      "    var pages=[];",
      "    function newPage(){",
      "      var p=document.createElement('div');p.className='mv-page';",
      "      var w=document.createElement('div');w.className='mv-wm';w.setAttribute('style',wmStyle);p.appendChild(w);",
      "      var inner=document.createElement('div');inner.className='mv-page-inner';p.appendChild(inner);",
      "      var f=document.createElement('div');f.className='mv-page-foot';",
      "      f.innerHTML='<span>'+site+'</span><span class=\"pnum\"></span>';p.appendChild(f);",
      "      document.body.appendChild(p);pages.push(p);return p;",
      "    }",
      "    var page=newPage();",
      "    var inner=page.querySelector('.mv-page-inner');",
      "    var H=inner.clientHeight;",
      "    nodes.forEach(function(n){",
      "      inner.appendChild(n);",
      "      if(inner.scrollHeight>H+2 && inner.children.length>1){",
      "        /* شكل كبير مش داخل في الباقي: بنصغّره بالقد اللي فاضل بدل ما",
      "           يهرب لصفحة جديدة ويسيب نص الصفحة فاضي */",
      "        var room=H-(inner.scrollHeight-n.offsetHeight);",
      "        if(n.className==='mv-fig'&&room>210){",
      "          var im=n.querySelector('img');",
      "          if(im){im.style.maxHeight=Math.max(140,room-34)+'px';return}",
      "        }",
      "        inner.removeChild(n);",
      "        page=newPage();",
      "        inner=page.querySelector('.mv-page-inner');",
      "        var rh=document.createElement('div');rh.className='mv-runhead';",
      "        rh.innerHTML='<span>'+site+'</span><span>'+title+'</span>';",
      "        inner.appendChild(rh);",
      "        inner.appendChild(n);",
      "      }",
      "    });",
      "    /* عنوان في آخر صفحة من غير اللي بعده: بينزل مع اللي بعده */",
      "    for(var k=0;k<pages.length-1;k++){",
      "      var innerK=pages[k].querySelector('.mv-page-inner');",
      "      var lastN=innerK.lastElementChild;",
      "      if(lastN&&lastN.className==='mv-sec'){",
      "        var nextK=pages[k+1].querySelector('.mv-page-inner');",
      "        nextK.insertBefore(lastN,nextK.children[1]||null);",
      "      }",
      "    }",
      "    var AR='٠١٢٣٤٥٦٧٨٩';",
      "    function ar(n){return String(n).split('').map(function(d){return AR.charAt(+d)}).join('')}",
      "    var total=pages.length;",
      "    pages.forEach(function(p,i){",
      "      var s=p.querySelector('.pnum');",
      "      if(s)s.textContent='صفحة '+ar(i+1)+' من '+ar(total);",
      "    });",
      "    setTimeout(function(){try{window.focus();window.print()}catch(e){}},300);",
      "  }",
      "  if(document.readyState==='complete'){setTimeout(go,150)}",
      "  else{window.addEventListener('load',function(){setTimeout(go,150)})}",
      "})();"
    ].join("\n");
  }

  function fontHref() {
    try { return new URL("assets/fonts/cairo.css", location.href).href; }
    catch (e) { return "assets/fonts/cairo.css"; }
  }

  function openWindow(docHtml) {
    var w = null;
    try { w = window.open("", "_blank"); } catch (e) { w = null; }
    if (w && w.document) {
      w.document.open();
      w.document.write(docHtml);
      w.document.close();
      return true;
    }
    var old = document.getElementById("mvPrintFrame");
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var f = document.createElement("iframe");
    f.id = "mvPrintFrame";
    /* إطار بعيد عن الشاشة بدل ٠×٠ — الطباعة منه بتطلع كاملة */
    f.style.cssText = "position:fixed;right:-10000px;top:0;width:820px;height:600px;border:0;opacity:0";
    document.body.appendChild(f);
    f.srcdoc = docHtml;
    return true;
  }

  /* بنجهّز الإعدادات وروابط الصور الأول عشان تطبع وهي ظاهرة */
  function print(memo, opts) {
    var o = opts || {};
    return settings().then(function () {
      var tmp = document.createElement("div");
      tmp.innerHTML = html(memo, o);
      return hydrate(tmp).then(function () {
        var title = o.title || "مذكرة شرح";
        var doc = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
          '<meta name="viewport" content="width=device-width,initial-scale=1">' +
          "<title>" + esc(title) + " — " + esc(siteName()) + "</title>" +
          '<link rel="stylesheet" href="' + fontHref() + '">' +
          "<style>" + PRINT_CSS + "</style></head>" +
          '<body data-site="' + esc(siteName()) + '" data-title="' + esc(title) + '">' +
          tmp.innerHTML +
          "<script>" + pageScript() + "<\/script></body></html>";
        openWindow(doc);
        return true;
      });
    });
  }

  window.EDU_MEMO = { html: html, hydrate: hydrate, print: print, css: ensureCss, settings: settings };
})();
