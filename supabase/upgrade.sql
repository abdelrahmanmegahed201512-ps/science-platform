-- =========================================================
--  ترقية شاملة — كل الأعمدة اللي اتضافت بعد النسخة الأولى
--  -----------------------------------------------------
--  الصق الملف في SQL Editor واضغط Run.
--  آمن لو شغّلته أكتر من مرة: بيضيف الناقص بس، ومبيمسحش أي بيانات.
--  شغّله لو الموقع عندك شغال من قبل وظهرت رسالة
--  "Could not find the '<column>' column of 'site_settings'".
-- =========================================================

-- المظهر (اللون + الوضع الليلي)
alter table public.site_settings add column if not exists theme_color       text not null default 'teal';
alter table public.site_settings add column if not exists theme_mode        text not null default 'light';

-- خلفية الصفحات
alter table public.site_settings add column if not exists bg_path           text;
alter table public.site_settings add column if not exists bg_path_dark      text;
alter table public.site_settings add column if not exists bg_opacity        int  not null default 45;

-- العلامة المائية
alter table public.site_settings add column if not exists watermark_opacity int  not null default 16;

-- بيانات الدفع والاشتراك
alter table public.site_settings add column if not exists vodafone_cash     text;
alter table public.site_settings add column if not exists instapay          text;
alter table public.site_settings add column if not exists monthly_price     text;
alter table public.site_settings add column if not exists payment_number    text;
alter table public.site_settings add column if not exists payment_methods   text default 'فودافون كاش · إنستاباي';
alter table public.site_settings add column if not exists subscribe_note    text;

-- لو مفيش صف إعدادات أصلاً
insert into public.site_settings (id) values (1) on conflict (id) do nothing;

-- صور إثبات التحويل بتترفع في نفس الـbucket الخاص (مجلد requests/)
-- فلازم يقبل الصور كمان، وإلا الرفع بيرجع "mime type image/jpeg is not supported"
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 52428800,
        array['application/pdf','video/mp4','video/webm','video/quicktime','image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = 52428800,
      allowed_mime_types = array['application/pdf','video/mp4','video/webm','video/quicktime','image/jpeg','image/png','image/webp'];
