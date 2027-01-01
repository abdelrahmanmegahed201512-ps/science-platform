-- =========================================================
--  «منصة التميز في العلوم» — قاعدة البيانات (النسخة الكاملة)
--  -----------------------------------------------------
--  الطريقة:
--   1) افتح مشروعك على supabase.com
--   2) من القائمة الجانبية: SQL Editor ← New query
--   3) الصق الملف ده كله ← Run
--  السكربت آمن لو شغّلته أكتر من مرة: بيستخدم if not exists
--  وبيعيد بناء السياسات من الأول، فلو عندك نسخة قديمة ده
--  بيرقّيها من غير ما يمسح بياناتك.
-- =========================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------
-- 1) المحتوى
-- ---------------------------------------------------------
create table if not exists public.site_settings (
  id             int primary key default 1 check (id = 1),
  site_title     text not null default 'منصة التميز في العلوم',
  teacher_name   text not null default 'د. عبد الرحمن مجاهد',
  headline       text default 'مدرس العلوم — ابتدائي · إعدادي · ثانوي',
  bio            text,
  photo_path     text,
  phone          text,
  whatsapp       text,
  watermark_text text default 'منصة التميز في العلوم',
  updated_at     timestamptz not null default now()
);

-- أعمدة المظهر وبيانات الدفع — بتتضاف بأمان على قاعدة شغالة (idempotent)
alter table public.site_settings add column if not exists theme_color   text not null default 'teal';
alter table public.site_settings add column if not exists theme_mode    text not null default 'light';
alter table public.site_settings add column if not exists vodafone_cash text;
alter table public.site_settings add column if not exists instapay      text;
alter table public.site_settings add column if not exists monthly_price text;
alter table public.site_settings add column if not exists bg_path     text;
alter table public.site_settings add column if not exists bg_opacity  int not null default 45;
alter table public.site_settings add column if not exists watermark_opacity int not null default 16;
alter table public.site_settings add column if not exists bg_path_dark text;
alter table public.site_settings add column if not exists payment_number   text;
alter table public.site_settings add column if not exists payment_methods  text default 'فودافون كاش · إنستاباي';
alter table public.site_settings add column if not exists subscribe_note   text;

create table if not exists public.stages (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text,
  position    int  not null default 1,
  created_at  timestamptz not null default now()
);

create table if not exists public.grades (
  id         uuid primary key default gen_random_uuid(),
  stage_id   uuid not null references public.stages(id) on delete cascade,
  name       text not null,
  position   int  not null default 1,
  created_at timestamptz not null default now()
);

create table if not exists public.units (
  id           uuid primary key default gen_random_uuid(),
  grade_id     uuid not null references public.grades(id) on delete cascade,
  title        text not null,
  description  text,
  position     int  not null default 1,
  is_published boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists public.lessons (
  id           uuid primary key default gen_random_uuid(),
  unit_id      uuid not null references public.units(id) on delete cascade,
  title        text not null,
  description  text,
  video_source text not null default 'youtube' check (video_source in ('youtube','upload','none')),
  youtube_url  text,
  video_path   text,
  position     int  not null default 1,
  is_published boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists public.lesson_files (
  id           uuid primary key default gen_random_uuid(),
  lesson_id    uuid not null references public.lessons(id) on delete cascade,
  title        text not null,
  storage_path text not null,
  size_bytes   bigint,
  position     int not null default 1,
  created_at   timestamptz not null default now()
);

create table if not exists public.quizzes (
  id           uuid primary key default gen_random_uuid(),
  lesson_id    uuid not null unique references public.lessons(id) on delete cascade,
  title        text not null default 'امتحان قصير',
  is_published boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists public.questions (
  id            uuid primary key default gen_random_uuid(),
  quiz_id       uuid not null references public.quizzes(id) on delete cascade,
  question_text text not null,
  options       jsonb not null,
  correct_index int  not null default 0 check (correct_index >= 0),
  position      int  not null default 1,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------
-- 2) الحسابات: طلبة + أولياء أمور
-- ---------------------------------------------------------
create table if not exists public.students (
  id              uuid primary key default gen_random_uuid(),
  full_name       text not null,
  grade_id        uuid references public.grades(id) on delete set null,
  code            text not null,                 -- 6 خانات، محفوظة بدون شرطات
  pin_hash        text not null,
  parent_code     text not null,                 -- 8 خانات
  parent_name     text,
  phone           text,
  kind            text not null default 'present' check (kind in ('present','paid')),
  expires_at      timestamptz,
  is_active       boolean not null default true,
  failed_attempts int not null default 0,
  locked_until    timestamptz,
  created_at      timestamptz not null default now()
);
-- لو الجدول موجود من نسخة أقدم
alter table public.students add column if not exists kind       text not null default 'present';
alter table public.students add column if not exists expires_at timestamptz;

create unique index if not exists uq_students_code   on public.students(upper(code));
create unique index if not exists uq_students_pcode  on public.students(upper(parent_code));

-- ربط جلسة Supabase (المستخدم المجهول) بالطالب أو ولي الأمر
create table if not exists public.student_sessions (
  user_id    uuid primary key,
  student_id uuid not null references public.students(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.parent_sessions (
  user_id    uuid primary key,
  student_id uuid not null references public.students(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------
-- 3) التتبّع
-- ---------------------------------------------------------
create table if not exists public.lesson_views (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  lesson_id  uuid not null references public.lessons(id) on delete cascade,
  viewed_at  timestamptz not null default now()
);
create index if not exists idx_views_student on public.lesson_views(student_id, viewed_at desc);

create table if not exists public.quiz_attempts (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  quiz_id    uuid references public.quizzes(id) on delete set null,
  lesson_id  uuid references public.lessons(id) on delete set null,
  correct    int not null default 0,
  total      int not null default 0,
  answers    jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_attempts_student on public.quiz_attempts(student_id, created_at desc);

-- طلبات الاشتراك / التفعيل (دفع يدوي: فودافون كاش أو إنستاباي)
create table if not exists public.subscription_requests (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid references public.students(id) on delete set null,
  full_name   text not null,
  grade_id    uuid references public.grades(id) on delete set null,
  phone       text,
  method      text default 'vodafone',      -- vodafone | instapay | other
  reference   text,                          -- رقم التحويل أو ملاحظة
  proof_path  text,                          -- صورة إثبات التحويل
  provider    text not null default 'manual',-- manual الآن، وأي بوابة دفع بعدين تكتب اسمها
  status      text not null default 'pending' check (status in ('pending','approved','rejected')),
  note        text,
  created_at  timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists idx_requests_status on public.subscription_requests(status, created_at desc);

-- فهارس المحتوى
create index if not exists idx_grades_stage   on public.grades(stage_id, position);
create index if not exists idx_units_grade    on public.units(grade_id, position);
create index if not exists idx_lessons_unit   on public.lessons(unit_id, position);
create index if not exists idx_files_lesson   on public.lesson_files(lesson_id, position);
create index if not exists idx_questions_quiz on public.questions(quiz_id, position);
create index if not exists idx_students_grade on public.students(grade_id);

-- صف الإعدادات الوحيد
insert into public.site_settings (id, bio)
values (1, 'بشرح العلوم بأسلوب بسيط ومرتب: فيديو لكل درس، ملازم PDF تفتحها جوه المنصة، وامتحان قصير بعد كل درس تشوف نتيجته في نفس اللحظة.')
on conflict (id) do nothing;

-- ---------------------------------------------------------
-- 4) دوال مساعدة
-- ---------------------------------------------------------

-- إعدادات داخلية مش مقروءة من الموقع (RLS مفعّل من غير أي policy،
-- فمحدش يقدر يقراها غير الدوال اللي تحت). الإيميل هنا هو إيميل
-- المدرس الوحيد اللي بيتعامل كمالك للمنصة.
create table if not exists public.app_config (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
alter table public.app_config enable row level security;
insert into public.app_config (key, value)
values ('teacher_email', 'abdelrahmanmegahed201512@gmail.com')
on conflict (key) do nothing;

-- المدرس = الحساب اللي إيمه بالظبط الإيميل اللي في app_config
-- (أي حساب تاني — حتى لو معمول بإيميل — مش مدرس)
create or replace function public.is_teacher()
returns boolean
language sql stable security definer set search_path = public
as $$
  select lower(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email', ''))
       = coalesce(
           (select lower(value) from public.app_config where key = 'teacher_email'),
           'abdelrahmanmegahed201512@gmail.com'
         );
$$;

-- الطالب أو ولي الأمر المرتبط بالمستخدم الحالي
create or replace function public.my_student_id()
returns uuid
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select student_id from public.student_sessions where user_id = auth.uid()),
    (select student_id from public.parent_sessions  where user_id = auth.uid())
  );
$$;

-- حالة الاشتراك: حضوري = دائم، مدفوع = لحد تاريخ الانتهاء
create or replace function public.student_is_active(p_active boolean, p_kind text, p_expires timestamptz)
returns boolean
language sql stable
as $$
  select coalesce(p_active, false)
     and (
       coalesce(p_kind, 'present') = 'present'
       or (p_expires is not null and p_expires > now())
     );
$$;

create or replace function public.student_status(p_active boolean, p_kind text, p_expires timestamptz)
returns text
language sql stable
as $$
  select case
    when not coalesce(p_active, false) then 'suspended'
    when coalesce(p_kind, 'present') = 'present' then 'active'
    when p_expires is null then 'pending'
    when p_expires > now() then 'active'
    else 'expired'
  end;
$$;

-- هل المستخدم الحالي يقدر يشوف محتوى الصف ده؟
create or replace function public.can_see_grade(gid uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_teacher()
      or exists (
        select 1 from public.student_sessions ss
        join public.students st on st.id = ss.student_id
        where ss.user_id = auth.uid()
          and st.grade_id = gid
          and public.student_is_active(st.is_active, st.kind, st.expires_at)
      )
      or exists (
        select 1 from public.parent_sessions ps
        join public.students st on st.id = ps.student_id
        where ps.user_id = auth.uid()
          and st.grade_id = gid
          and public.student_is_active(st.is_active, st.kind, st.expires_at)
      );
$$;

-- هل المستخدم الحالي يقدر يقرأ الملف ده من التخزين؟
create or replace function public.can_read_file(p_path text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_teacher()
      or exists (
        select 1 from public.lesson_files f
        join public.lessons l on l.id = f.lesson_id
        join public.units  u on u.id = l.unit_id
        where f.storage_path = p_path and l.is_published and public.can_see_grade(u.grade_id)
      )
      or exists (
        select 1 from public.lessons l
        join public.units u on u.id = l.unit_id
        where l.video_path = p_path and l.is_published and public.can_see_grade(u.grade_id)
      );
$$;

create or replace function public.norm_code(t text)
returns text
language sql immutable
as $$ select upper(regexp_replace(coalesce(t, ''), '[^A-Za-z0-9]', '', 'g')) $$;

create or replace function public.gen_code(p_len int)
returns text
language plpgsql volatile
as $$
declare
  a text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  r text := '';
  i int;
begin
  for i in 1..p_len loop
    r := r || substr(a, 1 + floor(random() * length(a))::int, 1);
  end loop;
  return r;
end;
$$;

-- ---------------------------------------------------------
-- 5) الصلاحيات (RLS)
-- ---------------------------------------------------------
alter table public.site_settings    enable row level security;
alter table public.stages           enable row level security;
alter table public.grades           enable row level security;
alter table public.units            enable row level security;
alter table public.lessons          enable row level security;
alter table public.lesson_files     enable row level security;
alter table public.quizzes          enable row level security;
alter table public.questions        enable row level security;
alter table public.students         enable row level security;
alter table public.student_sessions enable row level security;
alter table public.parent_sessions  enable row level security;
alter table public.lesson_views     enable row level security;
alter table public.quiz_attempts    enable row level security;
alter table public.subscription_requests enable row level security;

-- الإعدادات: قراءة للجميع، كتابة للمدرس
drop policy if exists "settings read"  on public.site_settings;
drop policy if exists "settings write" on public.site_settings;
create policy "settings read"  on public.site_settings for select to anon, authenticated using (true);
create policy "settings write" on public.site_settings for all    to authenticated using (public.is_teacher()) with check (public.is_teacher());

-- المراحل والصفوف: أسماؤها مش سر، والكتابة للمدرس
drop policy if exists "stages read"  on public.stages;
drop policy if exists "stages write" on public.stages;
create policy "stages read"  on public.stages for select to anon, authenticated using (true);
create policy "stages write" on public.stages for all    to authenticated using (public.is_teacher()) with check (public.is_teacher());

drop policy if exists "grades read"  on public.grades;
drop policy if exists "grades write" on public.grades;
create policy "grades read"  on public.grades for select to anon, authenticated using (true);
create policy "grades write" on public.grades for all    to authenticated using (public.is_teacher()) with check (public.is_teacher());

-- الوحدات: المدرس يشوف كل حاجة، والطالب/ولي الأمر صفهم بس
drop policy if exists "units read"  on public.units;
drop policy if exists "units write" on public.units;
create policy "units read"  on public.units for select to authenticated
  using (public.is_teacher() or (is_published and public.can_see_grade(grade_id)));
create policy "units write" on public.units for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

drop policy if exists "lessons read"  on public.lessons;
drop policy if exists "lessons write" on public.lessons;
create policy "lessons read"  on public.lessons for select to authenticated
  using (
    public.is_teacher()
    or (is_published and exists (
      select 1 from public.units u where u.id = lessons.unit_id and public.can_see_grade(u.grade_id)
    ))
  );
create policy "lessons write" on public.lessons for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

drop policy if exists "files read"  on public.lesson_files;
drop policy if exists "files write" on public.lesson_files;
create policy "files read"  on public.lesson_files for select to authenticated
  using (
    public.is_teacher()
    or exists (
      select 1 from public.lessons l
      join public.units u on u.id = l.unit_id
      where l.id = lesson_files.lesson_id and l.is_published and public.can_see_grade(u.grade_id)
    )
  );
create policy "files write" on public.lesson_files for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

drop policy if exists "quizzes read"  on public.quizzes;
drop policy if exists "quizzes write" on public.quizzes;
create policy "quizzes read"  on public.quizzes for select to authenticated
  using (
    public.is_teacher()
    or (is_published and exists (
      select 1 from public.lessons l
      join public.units u on u.id = l.unit_id
      where l.id = quizzes.lesson_id and l.is_published and public.can_see_grade(u.grade_id)
    ))
  );
create policy "quizzes write" on public.quizzes for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

-- الأسئلة: المدرس بس (الطالب بياخدها من الدالة الآمنة)
drop policy if exists "questions read"  on public.questions;
drop policy if exists "questions write" on public.questions;
create policy "questions read"  on public.questions for select to authenticated using (public.is_teacher());
create policy "questions write" on public.questions for all    to authenticated using (public.is_teacher()) with check (public.is_teacher());

-- الطلبة: المدرس بس (الطالب بياخد بياناته من whoami)
drop policy if exists "students read"  on public.students;
drop policy if exists "students write" on public.students;
create policy "students read"  on public.students for select to authenticated using (public.is_teacher());
create policy "students write" on public.students for all    to authenticated using (public.is_teacher()) with check (public.is_teacher());

-- جداول الجلسات: مفيش سياسات خالص = محدش يوصلها مباشرة
drop policy if exists "ss none" on public.student_sessions;
drop policy if exists "ps none" on public.parent_sessions;

-- التتبّع: المدرس يشوف الكل، والطالب/ولي الأمر يشوفوا بتاعهم بس
drop policy if exists "views read"  on public.lesson_views;
drop policy if exists "views write" on public.lesson_views;
create policy "views read" on public.lesson_views for select to authenticated
  using (public.is_teacher() or student_id = public.my_student_id());
create policy "views write" on public.lesson_views for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

drop policy if exists "attempts read"  on public.quiz_attempts;
drop policy if exists "attempts write" on public.quiz_attempts;
create policy "attempts read" on public.quiz_attempts for select to authenticated
  using (public.is_teacher() or student_id = public.my_student_id());
create policy "attempts write" on public.quiz_attempts for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

-- طلبات الاشتراك: الإضافة من الدالة الآمنة، والقراءة للمدرس ولصاحب الطلب
drop policy if exists "requests read"   on public.subscription_requests;
drop policy if exists "requests write"  on public.subscription_requests;
drop policy if exists "requests own"    on public.subscription_requests;
create policy "requests read"  on public.subscription_requests for select to authenticated using (public.is_teacher());
create policy "requests own"   on public.subscription_requests for select to authenticated using (student_id = public.my_student_id());
create policy "requests write" on public.subscription_requests for all    to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

-- ---------------------------------------------------------
-- 6) دوال الدخول
-- ---------------------------------------------------------

-- مين أنا؟ (بتتنادى بعد كل فتح للموقع)
create or replace function public.whoami()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_kind text;
  v_st   public.students;
  v_grade text;
begin
  if public.is_teacher() then
    return jsonb_build_object('kind', 'teacher');
  end if;

  select st.* into v_st
  from public.student_sessions ss
  join public.students st on st.id = ss.student_id
  where ss.user_id = auth.uid() and st.is_active
  limit 1;

  if v_st.id is not null then
    select name into v_grade from public.grades where id = v_st.grade_id;
    return jsonb_build_object('kind','student','student_id',v_st.id,'full_name',v_st.full_name,
      'code',v_st.code,'grade_id',v_st.grade_id,'grade_name',v_grade,'phone',v_st.phone,
      'student_kind',v_st.kind,'expires_at',v_st.expires_at,
      'status',public.student_status(v_st.is_active, v_st.kind, v_st.expires_at));
  end if;

  select st.* into v_st
  from public.parent_sessions ps
  join public.students st on st.id = ps.student_id
  where ps.user_id = auth.uid() and st.is_active
  limit 1;

  if v_st.id is not null then
    select name into v_grade from public.grades where id = v_st.grade_id;
    return jsonb_build_object('kind','parent','student_id',v_st.id,'full_name',v_st.full_name,
      'code',v_st.code,'grade_id',v_st.grade_id,'grade_name',v_grade);
  end if;

  return jsonb_build_object('kind','anon');
end;
$$;

-- دخول الطالب: كود + رقم سري
create or replace function public.student_login(p_code text, p_pin text)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_st  public.students;
  v_grade text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'الجلسة مش جاهزة — حدّث الصفحة وجرّب تاني');
  end if;

  select * into v_st from public.students
   where upper(code) = public.norm_code(p_code) limit 1;

  if v_st.id is null then
    return jsonb_build_object('ok', false, 'error', 'الكود أو الرقم السري غلط');
  end if;

  if not v_st.is_active then
    return jsonb_build_object('ok', false, 'error', 'الحساب موقوف — كلّم المدرس');
  end if;

  if v_st.locked_until is not null and v_st.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'جرّبت كتير غلط — استنى ١٠ دقايق وجرّب تاني');
  end if;

  if v_st.pin_hash is null or crypt(coalesce(p_pin, ''), v_st.pin_hash) <> v_st.pin_hash then
    update public.students
       set failed_attempts = failed_attempts + 1,
           locked_until = case when failed_attempts + 1 >= 5 then now() + interval '10 minutes' else locked_until end
     where id = v_st.id;
    return jsonb_build_object('ok', false, 'error', 'الكود أو الرقم السري غلط');
  end if;

  update public.students set failed_attempts = 0, locked_until = null where id = v_st.id;

  insert into public.student_sessions (user_id, student_id) values (v_uid, v_st.id)
    on conflict (user_id) do update set student_id = excluded.student_id, created_at = now();
  delete from public.parent_sessions where user_id = v_uid;

  select name into v_grade from public.grades where id = v_st.grade_id;

  return jsonb_build_object('ok', true, 'kind','student','student_id',v_st.id,
    'full_name',v_st.full_name,'code',v_st.code,'grade_id',v_st.grade_id,'grade_name',v_grade,
    'student_kind',v_st.kind,'expires_at',v_st.expires_at,
    'status',public.student_status(v_st.is_active, v_st.kind, v_st.expires_at));
end;
$$;

-- دخول ولي الأمر: كود ولي الأمر
create or replace function public.parent_login(p_code text)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_st  public.students;
  v_grade text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'الجلسة مش جاهزة — حدّث الصفحة وجرّب تاني');
  end if;

  select * into v_st from public.students
   where upper(parent_code) = public.norm_code(p_code) limit 1;

  if v_st.id is null or not v_st.is_active then
    return jsonb_build_object('ok', false, 'error', 'كود ولي الأمر غلط');
  end if;

  insert into public.parent_sessions (user_id, student_id) values (v_uid, v_st.id)
    on conflict (user_id) do update set student_id = excluded.student_id, created_at = now();
  delete from public.student_sessions where user_id = v_uid;

  select name into v_grade from public.grades where id = v_st.grade_id;

  return jsonb_build_object('ok', true, 'kind','parent','student_id',v_st.id,
    'full_name',v_st.full_name,'code',v_st.code,'grade_id',v_st.grade_id,'grade_name',v_grade);
end;
$$;

-- خروج
create or replace function public.app_logout()
returns void
language sql volatile security definer set search_path = public
as $$
  delete from public.student_sessions where user_id = auth.uid();
  delete from public.parent_sessions  where user_id = auth.uid();
$$;

-- ---------------------------------------------------------
-- 7) الامتحان (تصحيح فوري + تسجيل النتيجة)
-- ---------------------------------------------------------
create or replace function public.get_quiz_questions(p_quiz_id uuid)
returns table (id uuid, question_text text, options jsonb, "position" int)
language sql stable security definer set search_path = public
as $$
  select q.id, q.question_text, q.options, q.position
  from public.questions q
  join public.quizzes z on z.id = q.quiz_id
  join public.lessons l on l.id = z.lesson_id
  join public.units   u on u.id = l.unit_id
  where q.quiz_id = p_quiz_id
    and z.is_published and l.is_published
    and public.can_see_grade(u.grade_id)
  order by q.position, q.created_at;
$$;

create or replace function public.submit_quiz(p_quiz_id uuid, p_answers jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_total   int := 0;
  v_correct int := 0;
  v_details jsonb := '[]'::jsonb;
  v_student uuid;
  v_lesson  uuid;
  r         record;
  v_ans     int;
begin
  for r in
    select id, correct_index
    from public.questions
    where quiz_id = p_quiz_id
    order by position, created_at
  loop
    v_total := v_total + 1;
    v_ans := null;
    begin
      v_ans := (p_answers ->> r.id::text)::int;
    exception when others then
      v_ans := null;
    end;

    if v_ans is not null and v_ans = r.correct_index then
      v_correct := v_correct + 1;
      v_details := v_details || jsonb_build_object(
        'question_id', r.id, 'correct_index', r.correct_index, 'is_correct', true);
    else
      v_details := v_details || jsonb_build_object(
        'question_id', r.id, 'correct_index', r.correct_index, 'is_correct', false, 'given', v_ans);
    end if;
  end loop;

  -- تسجيل المحاولة لو اللي بيسلّم طالب
  v_student := (select student_id from public.student_sessions where user_id = auth.uid());
  if v_student is not null then
    select lesson_id into v_lesson from public.quizzes where id = p_quiz_id;
    insert into public.quiz_attempts (student_id, quiz_id, lesson_id, correct, total, answers)
    values (v_student, p_quiz_id, v_lesson, v_correct, v_total, p_answers);
  end if;

  return jsonb_build_object('total', v_total, 'correct', v_correct, 'details', v_details);
end;
$$;

-- تسجيل فتح الدرس
create or replace function public.log_lesson_view(p_lesson_id uuid)
returns void
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_student uuid;
begin
  v_student := (select student_id from public.student_sessions where user_id = auth.uid());
  if v_student is null then
    return;
  end if;
  if not exists (
    select 1
    from public.lessons l
    join public.units u  on u.id = l.unit_id
    join public.students st on st.id = v_student
    where l.id = p_lesson_id and l.is_published and u.grade_id = st.grade_id
  ) then
    return;
  end if;
  insert into public.lesson_views (student_id, lesson_id) values (v_student, p_lesson_id);
end;
$$;

-- ---------------------------------------------------------
-- 8) دوال المدرس
-- ---------------------------------------------------------
drop function if exists public.teacher_create_student(text, uuid, text, text);

create or replace function public.teacher_create_student(
  p_full_name   text,
  p_grade_id    uuid,
  p_phone       text default null,
  p_parent_name text default null,
  p_kind        text default 'present'
)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  v_code  text;
  v_pcode text;
  v_pin   text;
  v_id    uuid;
  i       int := 0;
begin
  if not public.is_teacher() then
    raise exception 'غير مسموح';
  end if;
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'اكتب اسم الطالب';
  end if;

  loop
    i := i + 1;
    v_code := public.gen_code(6);
    exit when not exists (select 1 from public.students where upper(code) = v_code);
    if i > 40 then raise exception 'تعذّر توليد كود'; end if;
  end loop;

  i := 0;
  loop
    i := i + 1;
    v_pcode := public.gen_code(8);
    exit when not exists (select 1 from public.students where upper(parent_code) = v_pcode);
    if i > 40 then raise exception 'تعذّر توليد كود ولي الأمر'; end if;
  end loop;

  v_pin := lpad((floor(random() * 10000))::int::text, 4, '0');

  insert into public.students (full_name, grade_id, code, pin_hash, parent_code, parent_name, phone, kind, expires_at)
  values (trim(p_full_name), p_grade_id, v_code, crypt(v_pin, gen_salt('bf')), v_pcode, p_parent_name, p_phone,
          case when p_kind = 'paid' then 'paid' else 'present' end,
          case when p_kind = 'paid' then now() + interval '30 days' else null end)
  returning id into v_id;

  return jsonb_build_object('student_id', v_id, 'code', v_code, 'parent_code', v_pcode, 'pin', v_pin);
end;
$$;

create or replace function public.teacher_reset_pin(p_student_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  v_pin text;
begin
  if not public.is_teacher() then
    raise exception 'غير مسموح';
  end if;
  v_pin := lpad((floor(random() * 10000))::int::text, 4, '0');
  update public.students
     set pin_hash = crypt(v_pin, gen_salt('bf')), failed_attempts = 0, locked_until = null
   where id = p_student_id;
  return jsonb_build_object('pin', v_pin);
end;
$$;

-- حذف حساب مرتبط بطالب (لو الطالب غيّر جهاز أو الأهل عايزين يقفلوا الجلسة)
create or replace function public.teacher_clear_sessions(p_student_id uuid)
returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  if not public.is_teacher() then
    raise exception 'غير مسموح';
  end if;
  delete from public.student_sessions where student_id = p_student_id;
  delete from public.parent_sessions  where student_id = p_student_id;
end;
$$;

-- ---------------------------------------------------------
-- 9) الاشتراكات (دفع يدوي — فودافون كاش / إنستاباي)
-- ---------------------------------------------------------

-- تقديم طلب اشتراك: متاح للزائر الجديد وللطالب المسجّل (تجديد)
create or replace function public.submit_request(
  p_full_name  text,
  p_grade_id   uuid,
  p_phone      text,
  p_method     text default 'vodafone',
  p_reference  text default null,
  p_proof_path text default null
)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_student uuid;
  v_pending int;
  v_id      uuid;
begin
  if coalesce(trim(p_full_name), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'اكتب الاسم');
  end if;

  v_student := (select student_id from public.student_sessions where user_id = v_uid);

  select count(*) into v_pending
  from public.subscription_requests r
  where r.status = 'pending'
    and r.created_at > now() - interval '1 day'
    and (
      (v_student is not null and r.student_id = v_student)
      or (v_student is null and coalesce(p_phone,'') <> '' and public.norm_code(r.phone) = public.norm_code(p_phone))
    );
  if v_pending >= 3 then
    return jsonb_build_object('ok', false, 'error', 'عندك طلبات كتير مستنية — استنى رد المدرس');
  end if;

  insert into public.subscription_requests (student_id, full_name, grade_id, phone, method, reference, proof_path)
  values (v_student, trim(p_full_name), p_grade_id, p_phone, coalesce(p_method,'vodafone'), p_reference, p_proof_path)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'request_id', v_id);
end;
$$;

-- طلباتي (للطالب أو ولي أمره)
create or replace function public.my_requests()
returns setof public.subscription_requests
language sql stable security definer set search_path = public
as $$
  select * from public.subscription_requests
  where student_id = public.my_student_id()
  order by created_at desc;
$$;

-- تفعيل / تعديل اشتراك طالب
create or replace function public.teacher_set_subscription(p_student_id uuid, p_kind text, p_days int)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_st public.students;
begin
  if not public.is_teacher() then raise exception 'غير مسموح'; end if;

  if p_kind = 'present' then
    update public.students
       set kind = 'present', expires_at = null, is_active = true
     where id = p_student_id
     returning * into v_st;
  else
    update public.students
       set kind = 'paid',
           expires_at = greatest(coalesce(expires_at, now()), now()) + (greatest(coalesce(p_days, 30), 1) || ' days')::interval,
           is_active = true
     where id = p_student_id
     returning * into v_st;
  end if;

  if v_st.id is null then raise exception 'الطالب مش موجود'; end if;

  return jsonb_build_object('ok', true, 'student_id', v_st.id, 'kind', v_st.kind, 'expires_at', v_st.expires_at,
    'status', public.student_status(v_st.is_active, v_st.kind, v_st.expires_at));
end;
$$;

-- الموافقة على طلب: تمديد لو الطالب موجود، أو إنشاء حساب جديد بكود
create or replace function public.teacher_approve_request(p_request_id uuid, p_days int default 30)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  v_req   public.subscription_requests;
  v_st    public.students;
  v_code  text;
  v_pcode text;
  v_pin   text;
  v_id    uuid;
  i       int := 0;
begin
  if not public.is_teacher() then raise exception 'غير مسموح'; end if;

  select * into v_req from public.subscription_requests where id = p_request_id;
  if v_req.id is null then raise exception 'الطلب مش موجود'; end if;

  if v_req.student_id is not null then
    update public.students
       set kind = 'paid',
           expires_at = greatest(coalesce(expires_at, now()), now()) + (greatest(coalesce(p_days, 30), 1) || ' days')::interval,
           is_active = true
     where id = v_req.student_id
     returning * into v_st;

    update public.subscription_requests set status = 'approved', reviewed_at = now() where id = p_request_id;

    return jsonb_build_object('ok', true, 'existing', true, 'student_id', v_st.id,
      'code', v_st.code, 'expires_at', v_st.expires_at);
  end if;

  loop
    i := i + 1;
    v_code := public.gen_code(6);
    exit when not exists (select 1 from public.students where upper(code) = v_code);
    if i > 40 then raise exception 'تعذّر توليد كود'; end if;
  end loop;

  i := 0;
  loop
    i := i + 1;
    v_pcode := public.gen_code(8);
    exit when not exists (select 1 from public.students where upper(parent_code) = v_pcode);
    if i > 40 then raise exception 'تعذّر توليد كود ولي الأمر'; end if;
  end loop;

  v_pin := lpad((floor(random() * 10000))::int::text, 4, '0');

  insert into public.students (full_name, grade_id, code, pin_hash, parent_code, parent_name, phone, kind, expires_at)
  values (v_req.full_name, v_req.grade_id, v_code, crypt(v_pin, gen_salt('bf')), v_pcode, null, v_req.phone, 'paid',
          now() + (greatest(coalesce(p_days, 30), 1) || ' days')::interval)
  returning id into v_id;

  update public.subscription_requests set status = 'approved', reviewed_at = now(), student_id = v_id where id = p_request_id;

  return jsonb_build_object('ok', true, 'existing', false, 'student_id', v_id, 'code', v_code,
    'pin', v_pin, 'parent_code', v_pcode,
    'expires_at', (select expires_at from public.students where id = v_id));
end;
$$;

create or replace function public.teacher_reject_request(p_request_id uuid, p_note text default null)
returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  if not public.is_teacher() then raise exception 'غير مسموح'; end if;
  update public.subscription_requests
     set status = 'rejected', reviewed_at = now(), note = p_note
   where id = p_request_id;
end;
$$;

-- ---------------------------------------------------------
-- 10) الصلاحيات على الجداول (GRANTs)
--     من غير البلوك ده كل حاجة بترجع 42501 permission denied —
--     RLS لوحده مش كفاية، لازم الصلاحية الأول وبعدين RLS بيحدد الصفوف.
-- ---------------------------------------------------------
grant usage on schema public to anon, authenticated;

-- الزائر قبل تسجيل الدخول: المحتوى التعريفي بس (المراحل والصفوف والإعدادات)
grant select on public.site_settings, public.stages, public.grades to anon;

-- المسجّل (طالب / ولي أمر / مدرس): القراءة، والكتابة RLS بتمنعها لغير المدرس
grant select on all tables in schema public to authenticated;
grant insert, update, delete on all tables in schema public to authenticated;

grant usage, select on all sequences in schema public to anon, authenticated;

-- ---------------------------------------------------------
-- 10-ب) صلاحيات تنفيذ الدوال
-- ---------------------------------------------------------
grant execute on function public.get_quiz_questions(uuid)          to anon, authenticated;
grant execute on function public.submit_quiz(uuid, jsonb)          to anon, authenticated;
grant execute on function public.log_lesson_view(uuid)             to authenticated;
grant execute on function public.whoami()                          to authenticated;
grant execute on function public.student_login(text, text)         to authenticated;
grant execute on function public.parent_login(text)                to authenticated;
grant execute on function public.app_logout()                      to authenticated;
grant execute on function public.teacher_create_student(text, uuid, text, text, text) to authenticated;
grant execute on function public.teacher_reset_pin(uuid)           to authenticated;
grant execute on function public.teacher_clear_sessions(uuid)      to authenticated;
grant execute on function public.is_teacher()                      to anon, authenticated;
grant execute on function public.can_see_grade(uuid)               to anon, authenticated;
grant execute on function public.can_read_file(text)               to authenticated;
grant execute on function public.my_student_id()                   to authenticated;
grant execute on function public.submit_request(text, uuid, text, text, text, text) to anon, authenticated;
grant execute on function public.my_requests()                     to authenticated;
grant execute on function public.teacher_set_subscription(uuid, text, int) to authenticated;
grant execute on function public.teacher_approve_request(uuid, int) to authenticated;
grant execute on function public.teacher_reject_request(uuid, text) to authenticated;
grant execute on function public.student_status(boolean, text, timestamptz) to anon, authenticated;
grant execute on function public.student_is_active(boolean, text, timestamptz) to anon, authenticated;

-- ---------------------------------------------------------
-- 11) التخزين
--    media        = خاص (ملفات الدروس والفيديوهات) → روابط موقّعة
--    public-assets = عام (صورة المدرس بس)
-- ---------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 52428800,
        array['application/pdf','video/mp4','video/webm','video/quicktime','image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = 52428800,
      allowed_mime_types = array['application/pdf','video/mp4','video/webm','video/quicktime','image/jpeg','image/png','image/webp'];

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('public-assets', 'public-assets', true, 5242880,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = true,
      file_size_limit = 5242880;

drop policy if exists "media read"   on storage.objects;
drop policy if exists "media insert" on storage.objects;
drop policy if exists "media update" on storage.objects;
drop policy if exists "media delete" on storage.objects;
drop policy if exists "assets read"  on storage.objects;
drop policy if exists "assets write" on storage.objects;

create policy "media read" on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.can_read_file(name));
create policy "media insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_teacher());
create policy "media update" on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_teacher());
create policy "media delete" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_teacher());

drop policy if exists "media request upload" on storage.objects;
create policy "media request upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'media' and name like 'requests/%');

create policy "assets read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'public-assets');
create policy "assets write" on storage.objects for all to authenticated
  using (bucket_id = 'public-assets' and public.is_teacher())
  with check (bucket_id = 'public-assets' and public.is_teacher());

-- ---------------------------------------------------------
-- 12) مساعد الذكاء الاصطناعي
--     (نفس محتوى upgrade-ai.sql — آمن لو اشتغل مرتين)
-- ---------------------------------------------------------

-- ---------------------------------------------------------
-- 1) إعدادات المساعد (المفتاح + الحدود)
-- ---------------------------------------------------------
create table if not exists public.ai_config (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);

alter table public.ai_config enable row level security;

-- المدرس بس اللي يقرا أو يكتب (الطالب مش شايف أي حاجة هنا)
drop policy if exists "ai config read"  on public.ai_config;
drop policy if exists "ai config write" on public.ai_config;
create policy "ai config read"  on public.ai_config for select to authenticated using (public.is_teacher());
create policy "ai config write" on public.ai_config for all    to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

grant select, insert, update, delete on public.ai_config to authenticated;

-- الحدود الافتراضية (تتغير من صفحة الإعدادات)
insert into public.ai_config (key, value) values
  ('student_daily_limit', '15'),
  ('global_daily_limit',  '800')
on conflict (key) do nothing;

-- ---------------------------------------------------------
-- 2) عدّاد الاستخدام اليومي
-- ---------------------------------------------------------
create table if not exists public.ai_usage (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid references public.students(id) on delete cascade,
  actor      text not null default 'student' check (actor in ('student','teacher')),
  kind       text not null default 'ask',
  day        date not null default ((now() at time zone 'Africa/Cairo')::date),
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_usage_student_day on public.ai_usage(student_id, day);
create index if not exists idx_ai_usage_day         on public.ai_usage(day);

alter table public.ai_usage enable row level security;

-- المدرس يشوف الاستخدام، ومحدش يكتب فيه من المتصفح
-- (الكتابة بتحصل جوه الدوال اللي تحت، وبتتنادى من دالة الحافة بس)
drop policy if exists "ai usage read" on public.ai_usage;
create policy "ai usage read" on public.ai_usage for select to authenticated using (public.is_teacher());

grant select on public.ai_usage to authenticated;

-- ---------------------------------------------------------
-- 3) دوال الحد اليومي
-- ---------------------------------------------------------

-- قراءة رقم من ai_config بأمان
create or replace function public.ai_limit(p_key text, p_default int)
returns int
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select nullif(regexp_replace(value, '\D', '', 'g'), '')::int
       from public.ai_config where key = p_key),
    p_default
  );
$$;

-- حجز سؤال من حصة الطالب (أو رفضه لو خلص)
-- بترجع: ok / reason (student|global) / used / limit / remaining / id
create or replace function public.ai_take_quota(p_student_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_day    date := (now() at time zone 'Africa/Cairo')::date;
  v_limit  int  := public.ai_limit('student_daily_limit', 15);
  v_global int  := public.ai_limit('global_daily_limit', 800);
  v_used   int;
  v_total  int;
  v_id     uuid;
begin
  if p_student_id is null then
    return jsonb_build_object('ok', false, 'reason', 'anon');
  end if;

  -- قفل بسيط عشان طالبين يبعتوا في نفس اللحظة ما يعدّوش الحد
  perform pg_advisory_xact_lock(hashtext('edu_ai_quota'));

  select count(*) into v_total from public.ai_usage where day = v_day;
  if v_total >= v_global then
    return jsonb_build_object('ok', false, 'reason', 'global', 'used', v_total, 'limit', v_global);
  end if;

  select count(*) into v_used
    from public.ai_usage
   where day = v_day and student_id = p_student_id;

  if v_used >= v_limit then
    return jsonb_build_object('ok', false, 'reason', 'student', 'used', v_used, 'limit', v_limit, 'remaining', 0);
  end if;

  insert into public.ai_usage (student_id, actor, kind)
  values (p_student_id, 'student', 'ask')
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id, 'used', v_used + 1, 'limit', v_limit,
                            'remaining', greatest(v_limit - v_used - 1, 0));
end;
$$;

-- ترجيع الحصة لو نداء Gemini نفسه فشل (مش عشان الطالب غلط)
create or replace function public.ai_refund(p_id uuid)
returns void
language sql volatile security definer set search_path = public
as $$
  delete from public.ai_usage where id = p_id;
$$;

-- تسجيل نداء المدرس (من غير حد، بس بيتحسب في السقف العام)
create or replace function public.ai_log_teacher(p_kind text default 'teacher')
returns void
language sql volatile security definer set search_path = public
as $$
  insert into public.ai_usage (student_id, actor, kind)
  values (null, 'teacher', coalesce(p_kind, 'teacher'));
$$;

-- ملخص الاستخدام للمدرس (عدد أسئلة النهاردة + أكتر ٥ طلبة)
create or replace function public.ai_usage_summary()
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  v_day   date := (now() at time zone 'Africa/Cairo')::date;
  v_total int;
  v_stu   jsonb;
  v_limit int := public.ai_limit('student_daily_limit', 15);
  v_glob  int := public.ai_limit('global_daily_limit', 800);
begin
  if not public.is_teacher() then
    raise exception 'غير مسموح';
  end if;

  select count(*) into v_total from public.ai_usage where day = v_day;

  select coalesce(jsonb_agg(x), '[]'::jsonb) into v_stu
  from (
    select s.full_name, count(*)::int as n
    from public.ai_usage u
    join public.students s on s.id = u.student_id
    where u.day = v_day
    group by s.full_name
    order by n desc, s.full_name
    limit 5
  ) x;

  return jsonb_build_object('day', v_day, 'total', v_total,
                            'student_limit', v_limit, 'global_limit', v_glob,
                            'students', v_stu);
end;
$$;

-- ---------------------------------------------------------
-- 4) الصلاحيات
--    الدوال اللي بتكتب في العدّاد ممنوعة على المتصفح تمامًا،
--    وبيلاقيها دالة الحافة بس (service_role).
-- ---------------------------------------------------------
revoke all on function public.ai_take_quota(uuid)      from public, anon, authenticated;
revoke all on function public.ai_refund(uuid)          from public, anon, authenticated;
revoke all on function public.ai_log_teacher(text)     from public, anon, authenticated;

grant execute on function public.ai_take_quota(uuid)  to service_role;
grant execute on function public.ai_refund(uuid)      to service_role;
grant execute on function public.ai_log_teacher(text) to service_role;

grant execute on function public.ai_limit(text, int)  to authenticated, service_role;
grant execute on function public.ai_usage_summary()   to authenticated;

-- =========================================================
--  خلاصة:
--  • ai_config: المدرس بس (RLS) — المفتاح والحدود.
--  • ai_usage: المدرس يشوف، ومحدش يكتب من المتصفح.
--  • الحصة اليومية بتتحجز جوه الدالة قبل نداء Gemini،
--    وبترجع تترجّع لو النداء فشل.
-- =========================================================

-- =========================================================
-- خلاصة:
--  • الزائر: الصفحة الرئيسية بس (اسم المدرس والمراحل).
--  • الطالب: محتوى صفه بس، والملفات بروابط موقّعة قصيرة الأجل.
--  • ولي الأمر: تقرير ابنه بس.
--  • المدرس: كل حاجة + لوحة التحكم + متابعة الطلبة.
--  • الطالب لا يقدر يشوف الإجابات الصح قبل التسليم.
-- =========================================================

-- ---------------------------------------------------------
-- 13) غرف المحادثة — غرفة لكل صف
--     (نفس محتوى upgrade-chat.sql — آمن لو اشتغل مرتين)
-- ---------------------------------------------------------
-- 13-1) إعدادات الغرف
-- ---------------------------------------------------------
alter table public.site_settings add column if not exists chat_daily_limit int  not null default 40;
alter table public.site_settings add column if not exists chat_enabled     boolean not null default true;

-- حد منطقي: لو الرقم اتحط صفر أو سالب بالغلط، نرجّعه للافتراضي
update public.site_settings
   set chat_daily_limit = 40
 where chat_daily_limit is null or chat_daily_limit < 1 or chat_daily_limit > 500;

insert into public.site_settings (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------
-- 13-2) الجداول
-- ---------------------------------------------------------
create table if not exists public.grade_messages (
  id          uuid primary key default gen_random_uuid(),
  grade_id    uuid not null references public.grades(id) on delete cascade,
  author_id   uuid references public.students(id) on delete set null,
  author_kind text not null default 'student',
  author_name text not null,
  body        text not null,
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

-- عمود الكاتب: student أو teacher (لو الجدول موجود من نسخة أقدم)
alter table public.grade_messages add column if not exists author_kind text not null default 'student';
alter table public.grade_messages add column if not exists deleted_at  timestamptz;
alter table public.grade_messages add column if not exists author_id   uuid references public.students(id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'grade_messages_author_kind_chk') then
    alter table public.grade_messages
      add constraint grade_messages_author_kind_chk check (author_kind in ('student', 'teacher'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'grade_messages_body_len_chk') then
    alter table public.grade_messages
      add constraint grade_messages_body_len_chk check (char_length(body) between 1 and 800);
  end if;
end $$;

create index if not exists idx_chat_messages_grade  on public.grade_messages(grade_id, created_at desc);
create index if not exists idx_chat_messages_author on public.grade_messages(author_id, created_at desc);

-- آخر مرة كل مستخدم فتح فيها غرفة (لعدّاد «جديد»)
create table if not exists public.chat_reads (
  user_id      uuid not null,
  grade_id     uuid not null references public.grades(id) on delete cascade,
  last_seen_at timestamptz not null default now(),
  primary key (user_id, grade_id)
);

-- ---------------------------------------------------------
-- 13-3) دوال مساعدة
-- ---------------------------------------------------------

-- صف الطالب اللي داخل دلوقتي (ومش ولي أمر، ومشتراكه ساري)
create or replace function public.my_grade_id()
returns uuid
language sql stable security definer set search_path = public
as $$
  select st.grade_id
  from public.student_sessions ss
  join public.students st on st.id = ss.student_id
  where ss.user_id = auth.uid()
    and st.grade_id is not null
    and public.student_is_active(st.is_active, st.kind, st.expires_at)
  limit 1;
$$;

-- الحد اليومي للطالب (من الإعدادات، من غير كود)
create or replace function public.chat_daily_limit()
returns int
language sql stable security definer set search_path = public
as $$
  select coalesce((select chat_daily_limit from public.site_settings where id = 1), 40);
$$;

-- هل الغرف مفتوحة؟
create or replace function public.chat_is_open()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce((select chat_enabled from public.site_settings where id = 1), true);
$$;

-- بداية «النهاردة» بتوقيت القاهرة — عشان الحد اليومي يتصفّر نص الليل عندنا
create or replace function public.chat_day_start()
returns timestamptz
language sql stable
as $$
  select (date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo');
$$;

-- ---------------------------------------------------------
-- 13-4) إرسال رسالة (الطريق الوحيد للكتابة)
--    المدرس: أي صف، من غير حد.
--    الطالب: صفه هو بس، بحد يومي وبفاصل ثانيتين بين الرسايل.
-- ---------------------------------------------------------
create or replace function public.post_grade_message(p_grade_id uuid, p_body text)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_body    text := btrim(coalesce(p_body, ''));
  v_grade   uuid;
  v_kind    text;
  v_name    text;
  v_student uuid;
  v_active  boolean;
  v_limit   int;
  v_used    int;
  v_last    timestamptz;
  v_id      uuid;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'الجلسة مش جاهزة — حدّث الصفحة وجرّب تاني');
  end if;

  if not public.chat_is_open() then
    return jsonb_build_object('ok', false, 'error', 'الغرف مقفولة حاليًا — جرّب بعدين');
  end if;

  if char_length(v_body) = 0 then
    return jsonb_build_object('ok', false, 'error', 'اكتب رسالة الأول');
  end if;
  if char_length(v_body) > 800 then
    v_body := left(v_body, 800);
  end if;

  if public.is_teacher() then
    if p_grade_id is null or not exists (select 1 from public.grades g where g.id = p_grade_id) then
      return jsonb_build_object('ok', false, 'error', 'الصف مش موجود');
    end if;
    v_grade := p_grade_id;
    v_kind  := 'teacher';
    select coalesce(nullif(btrim(teacher_name), ''), 'المدرس')
      into v_name from public.site_settings where id = 1;
  else
    select ss.student_id into v_student
      from public.student_sessions ss
      join public.students st on st.id = ss.student_id
     where ss.user_id = v_uid
     limit 1;

    if v_student is null then
      return jsonb_build_object('ok', false, 'error', 'الغرفة دي للطلبة بس');
    end if;

    select st.grade_id,
           nullif(btrim(st.full_name), ''),
           public.student_is_active(st.is_active, st.kind, st.expires_at)
      into v_grade, v_name, v_active
      from public.students st
     where st.id = v_student;

    if v_grade is null then
      return jsonb_build_object('ok', false, 'error', 'مفيش صف مرتبط بحسابك — كلّم المدرس');
    end if;
    if not coalesce(v_active, false) then
      return jsonb_build_object('ok', false, 'error', 'اشتراكك مش مفعّل — جدّده الأول');
    end if;
    if p_grade_id is not null and p_grade_id <> v_grade then
      return jsonb_build_object('ok', false, 'error', 'الغرفة دي مش بتاعت صفك');
    end if;

    v_kind := 'student';

    v_limit := public.chat_daily_limit();
    select count(*) into v_used
      from public.grade_messages m
     where m.author_id = v_student
       and m.created_at >= public.chat_day_start();
    if v_used >= v_limit then
      return jsonb_build_object('ok', false, 'error',
        'وصلت لحد الرسايل اليومي (' || v_limit || ' رسالة) — كمّل بكرة',
        'limit', v_limit, 'used', v_used, 'remaining', 0);
    end if;

    select max(m.created_at) into v_last
      from public.grade_messages m
     where m.author_id = v_student;
    if v_last is not null and v_last > now() - interval '2 seconds' then
      return jsonb_build_object('ok', false, 'error', 'استنى لحظة قبل ما تبعت رسالة تانية');
    end if;
  end if;

  insert into public.grade_messages (grade_id, author_id, author_kind, author_name, body)
  values (
    v_grade,
    case when v_kind = 'teacher' then null else v_student end,
    v_kind,
    coalesce(v_name, 'طالب'),
    v_body
  )
  returning id into v_id;

  -- صاحب الرسالة خلاص شافها: من غير كده هتتحسب عليه «جديدة»
  insert into public.chat_reads (user_id, grade_id, last_seen_at)
  values (v_uid, v_grade, now())
  on conflict (user_id, grade_id) do update set last_seen_at = now();

  return jsonb_build_object(
    'ok', true,
    'id', v_id,
    'grade_id', v_grade,
    'author_kind', v_kind,
    'author_name', coalesce(v_name, 'طالب'),
    'body', v_body,
    'created_at', now(),
    'limit', case when v_kind = 'student' then v_limit end,
    'remaining', case when v_kind = 'student' then greatest(0, v_limit - v_used - 1) end
  );
end;
$$;

-- ---------------------------------------------------------
-- 13-5) «شفت الغرفة» — بتحدّد عدّاد الجديد
-- ---------------------------------------------------------
create or replace function public.chat_mark_read(p_grade_id uuid)
returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  if auth.uid() is null or p_grade_id is null then
    return;
  end if;
  -- الطالب يقدر يعلّم صفه هو بس، والمدرس أي صف
  if not public.is_teacher() and p_grade_id is distinct from public.my_grade_id() then
    return;
  end if;
  insert into public.chat_reads (user_id, grade_id, last_seen_at)
  values (auth.uid(), p_grade_id, now())
  on conflict (user_id, grade_id) do update set last_seen_at = now();
end;
$$;

-- عدد الرسايل الجديدة للمستخدم الحالي (للمدرس: مجموع كل الغرف)
create or replace function public.chat_my_unread()
returns int
language sql stable security definer set search_path = public
as $$
  select coalesce(count(*), 0)::int
  from public.grade_messages m
  where m.deleted_at is null
    and (public.is_teacher() or m.grade_id = public.my_grade_id())
    and m.created_at > coalesce(
      (select r.last_seen_at from public.chat_reads r
        where r.user_id = auth.uid() and r.grade_id = m.grade_id),
      'epoch'::timestamptz
    )
    and (m.author_id is null or m.author_id is distinct from (
      select ss.student_id from public.student_sessions ss where ss.user_id = auth.uid()
    ));
$$;

-- ---------------------------------------------------------
-- 13-6) نظرة المدرس على كل الغرف (آخر رسالة + عدد الجديد)
-- ---------------------------------------------------------
create or replace function public.chat_rooms_overview()
returns table (
  grade_id       uuid,
  grade_name     text,
  stage_name     text,
  grade_position int,
  stage_position int,
  last_body      text,
  last_author    text,
  last_kind      text,
  last_at        timestamptz,
  total_count    int,
  unread_count   int
)
language sql stable security definer set search_path = public
as $$
  select g.id                       as grade_id,
         g.name                     as grade_name,
         s.name                     as stage_name,
         g.position                 as grade_position,
         s.position                 as stage_position,
         lm.body                    as last_body,
         lm.author_name             as last_author,
         lm.author_kind             as last_kind,
         lm.created_at              as last_at,
         coalesce(tc.n, 0)::int     as total_count,
         coalesce(uc.n, 0)::int     as unread_count
  from public.grades g
  join public.stages s on s.id = g.stage_id
  left join lateral (
    select m.body, m.author_name, m.author_kind, m.created_at
      from public.grade_messages m
     where m.grade_id = g.id and m.deleted_at is null
     order by m.created_at desc
     limit 1
  ) lm on true
  left join lateral (
    select count(*) as n from public.grade_messages m
     where m.grade_id = g.id and m.deleted_at is null
  ) tc on true
  left join lateral (
    select count(*) as n from public.grade_messages m
     where m.grade_id = g.id
       and m.deleted_at is null
       and m.created_at > coalesce(
         (select r.last_seen_at from public.chat_reads r
           where r.user_id = auth.uid() and r.grade_id = g.id),
         'epoch'::timestamptz)
  ) uc on true
  where public.is_teacher()
  order by s.position, g.position, g.name;
$$;

-- ---------------------------------------------------------
-- 13-7) الصلاحيات (RLS)
-- ---------------------------------------------------------
alter table public.grade_messages enable row level security;
alter table public.chat_reads     enable row level security;

-- قراءة: المدرس كل حاجة (حتى المحذوف)، والطالب رسايل صفه اللي مش محذوفة
drop policy if exists "chat read" on public.grade_messages;
create policy "chat read" on public.grade_messages for select to authenticated
  using (
    public.is_teacher()
    or (deleted_at is null and grade_id = public.my_grade_id())
  );

-- تعديل: المدرس بس (الحذف الناعم = deleted_at)
drop policy if exists "chat teacher update" on public.grade_messages;
create policy "chat teacher update" on public.grade_messages for update to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

-- مفيش سياسة إضافة ومفيش سياسة حذف:
-- الإضافة بتمشي على post_grade_message بس، والحذف النهائي مش مسموح.

drop policy if exists "reads own"     on public.chat_reads;
drop policy if exists "reads own ins" on public.chat_reads;
drop policy if exists "reads own upd" on public.chat_reads;
create policy "reads own"     on public.chat_reads for select to authenticated using (user_id = auth.uid());
create policy "reads own ins" on public.chat_reads for insert to authenticated with check (user_id = auth.uid());
create policy "reads own upd" on public.chat_reads for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- الصلاحيات على مستوى الجدول
grant select, update on public.grade_messages to authenticated;
grant select, insert, update on public.chat_reads to authenticated;
revoke all on public.grade_messages from anon;
revoke all on public.chat_reads     from anon;

grant execute on function public.post_grade_message(uuid, text) to authenticated;
grant execute on function public.chat_mark_read(uuid)           to authenticated;
grant execute on function public.chat_my_unread()               to authenticated;
grant execute on function public.chat_rooms_overview()          to authenticated;
revoke all on function public.post_grade_message(uuid, text) from public, anon;
revoke all on function public.chat_mark_read(uuid)           from public, anon;
revoke all on function public.chat_my_unread()               from public, anon;
revoke all on function public.chat_rooms_overview()          from public, anon;

-- ---------------------------------------------------------
-- 13-8) التحديث اللحظي (Realtime)
--    من غيره الرسالة بتوصل بعد ما الصفحة تتحدّث بس.
-- ---------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'grade_messages'
    ) then
      alter publication supabase_realtime add table public.grade_messages;
    end if;
  end if;
end $$;

-- ---------------------------------------------------------
-- 13-9) الافتراضي المقترح
-- ---------------------------------------------------------
-- chat_daily_limit = 40 رسالة في اليوم لكل طالب
-- chat_enabled     = true
-- بيتغيّروا من: لوحة التحكم ← إعدادات الصفحة ← غرف المحادثة

-- =========================================================
--  ١٤) الإشعارات (نفس محتوى upgrade-notifications.sql)
--      آمن لو اشتغل أكتر من مرة
-- =========================================================
-- =========================================================
--  الإشعارات داخل المنصة
--  -----------------------------------------------------
--  الطريقة: Supabase ← SQL Editor ← New query ← الصق الملف كله ← Run.
--  الملف آمن لو شغلته أكتر من مرة: بيضيف الناقص بس،
--  وبيعيد بناء الدوال والمشغّلات من غير ما يمسح أي إشعار قديم.
--
--  اللي بيعمله:
--   1) جدول notifications — إشعار لكل مستخدم، ومفيش تكرار لنفس الحدث.
--   2) الإشعارات بتتولد جوه قاعدة البيانات (مشغّلات على الجداول)،
--      فمفيش حدث بيضيع لو الصفحة كانت مقفولة.
--   3) إشعار الاشتراك اللي قرب يخلص بيتولد من دالة بتتنادى وقت فتح الصفحة.
--   4) سياسات RLS: كل واحد بيقرا ويعدّل إشعاراته هو بس،
--      والمدرس بيشوف إشعارات المدرس بس، والزائر مش شايف حاجة.
--   5) عدّاد غير المقروء + تعليم كمقروء.
-- =========================================================

-- ---------------------------------------------------------
-- 1) إعدادات الإشعارات
-- ---------------------------------------------------------
alter table public.site_settings add column if not exists notify_expiry_days   int     not null default 5;
alter table public.site_settings add column if not exists notify_ai_questions  boolean not null default true;

update public.site_settings
   set notify_expiry_days = 5
 where notify_expiry_days is null or notify_expiry_days < 1 or notify_expiry_days > 60;

insert into public.site_settings (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------
-- 2) الجدول
--    user_id = صاحب الإشعار (الطالب/ولي الأمر).
--    user_id = null معناها إشعار للمدرس — المدرس بيتعرّف عليه
--    بالإيميل اللي في app_config (نفس is_teacher).
-- ---------------------------------------------------------
create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid,
  audience   text not null default 'student' check (audience in ('student', 'teacher')),
  kind       text not null,
  title      text not null,
  body       text,
  link       text,
  ref_id     uuid,
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);

-- نفس الحدث لنفس المستخدم ميتكررش.
-- إشعارات المدرس user_id بتاعها null، والقيمة الاحتياطية دي بتخلي
-- الفهرس الفريد شغال عليها بردو.
create unique index if not exists uq_notifications_dedupe
  on public.notifications ((coalesce(user_id, '00000000-0000-0000-0000-000000000001'::uuid)), dedupe_key);

create index if not exists idx_notifications_user   on public.notifications (user_id, created_at desc);
create index if not exists idx_notifications_unread on public.notifications (created_at desc) where read_at is null;

-- ---------------------------------------------------------
-- 3) الإضافة (كل المشغّلات بتمر من هنا)
--    security definer: المشغّل بيشتغل بصلاحية صاحب الجدول،
--    فمش متأثر بـ RLS ومحتاجش صلاحية كتابة من المتصفح.
-- ---------------------------------------------------------
create or replace function public.notif_push(
  p_user     uuid,
  p_audience text,
  p_kind     text,
  p_title    text,
  p_body     text,
  p_link     text,
  p_ref      uuid,
  p_dedupe   text
)
returns void
language sql volatile security definer set search_path = public
as $$
  insert into public.notifications (user_id, audience, kind, title, body, link, ref_id, dedupe_key)
  values (p_user, p_audience, p_kind, left(p_title, 160), left(p_body, 300), p_link, p_ref, p_dedupe)
  on conflict (coalesce(user_id, '00000000-0000-0000-0000-000000000001'::uuid), dedupe_key) do nothing;
$$;

revoke all on function public.notif_push(uuid, text, text, text, text, text, uuid, text) from public, anon, authenticated;

-- مستخدمو الطلبة في صف معيّن (كل جلسات الطالب، حتى لو دخل من أكتر من جهاز)
create or replace function public.notif_grade_users(p_grade uuid)
returns setof uuid
language sql stable security definer set search_path = public
as $$
  select ss.user_id
  from public.student_sessions ss
  join public.students st on st.id = ss.student_id
  where st.grade_id = p_grade;
$$;

revoke all on function public.notif_grade_users(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------
-- 4) المشغّلات
-- ---------------------------------------------------------

-- 4-أ) درس جديد في صف الطالب
create or replace function public.notif_on_lesson()
returns trigger
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_grade uuid;
  v_unit  text;
  v_pub   boolean;
  v_uid   uuid;
begin
  if new.is_published is not true then return new; end if;
  if tg_op = 'UPDATE' and old.is_published is true then return new; end if;

  select u.grade_id, u.title, u.is_published into v_grade, v_unit, v_pub
    from public.units u where u.id = new.unit_id;

  if v_grade is null or v_pub is not true then return new; end if;

  for v_uid in select public.notif_grade_users(v_grade) loop
    perform public.notif_push(
      v_uid, 'student', 'lesson',
      'درس جديد في صفك',
      new.title || coalesce(' — ' || v_unit, ''),
      '#/lesson/' || new.id,
      new.id,
      'lesson:' || new.id
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_notif_lesson_ins on public.lessons;
create trigger trg_notif_lesson_ins after insert on public.lessons
  for each row execute function public.notif_on_lesson();

drop trigger if exists trg_notif_lesson_upd on public.lessons;
create trigger trg_notif_lesson_upd after update of is_published on public.lessons
  for each row execute function public.notif_on_lesson();

-- 4-ب) امتحان جديد في صف الطالب (الامتحان مربوط بدرس)
create or replace function public.notif_on_quiz()
returns trigger
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_grade  uuid;
  v_lesson uuid;
  v_title  text;
  v_lpub   boolean;
  v_upub   boolean;
  v_uid    uuid;
begin
  if new.is_published is not true then return new; end if;
  if tg_op = 'UPDATE' and old.is_published is true then return new; end if;

  select l.id, l.title, l.is_published, u.is_published, u.grade_id
    into v_lesson, v_title, v_lpub, v_upub, v_grade
    from public.lessons l
    join public.units u on u.id = l.unit_id
   where l.id = new.lesson_id;

  if v_grade is null or v_lpub is not true or v_upub is not true then return new; end if;

  for v_uid in select public.notif_grade_users(v_grade) loop
    perform public.notif_push(
      v_uid, 'student', 'quiz',
      'امتحان جديد في صفك',
      new.title || coalesce(' — ' || v_title, ''),
      '#/lesson/' || v_lesson || '/quiz',
      new.id,
      'quiz:' || new.id
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_notif_quiz_ins on public.quizzes;
create trigger trg_notif_quiz_ins after insert on public.quizzes
  for each row execute function public.notif_on_quiz();

drop trigger if exists trg_notif_quiz_upd on public.quizzes;
create trigger trg_notif_quiz_upd after update of is_published on public.quizzes
  for each row execute function public.notif_on_quiz();

-- 4-ج) رسالة في غرفة الصف
--   رسالة من المدرس  → إشعار لطلبة الصف
--   رسالة من طالب    → إشعار للمدرس
create or replace function public.notif_on_message()
returns trigger
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_grade_name text;
  v_uid        uuid;
begin
  if new.deleted_at is not null then return new; end if;

  select g.name into v_grade_name from public.grades g where g.id = new.grade_id;

  if new.author_kind = 'teacher' then
    for v_uid in select public.notif_grade_users(new.grade_id) loop
      perform public.notif_push(
        v_uid, 'student', 'chat',
        'رد جديد من المدرس',
        left(new.body, 140),
        '#/room',
        new.id,
        'msg:' || new.id
      );
    end loop;
  else
    perform public.notif_push(
      null, 'teacher', 'room',
      'رسالة جديدة في غرفة ' || coalesce(v_grade_name, 'الصف'),
      coalesce(nullif(new.author_name, ''), 'طالب') || ': ' || left(new.body, 120),
      '#/chat/' || new.grade_id,
      new.id,
      'msg:' || new.id
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_notif_message on public.grade_messages;
create trigger trg_notif_message after insert on public.grade_messages
  for each row execute function public.notif_on_message();

-- 4-د) سؤال جديد من طالب للمساعد الذكي
--   إشعار واحد لكل طالب في اليوم (مش إشعار لكل سؤال) عشان ميبقاش إزعاج.
--   يتقفل من: site_settings.notify_ai_questions = false
create or replace function public.notif_on_ai_question()
returns trigger
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_name  text;
  v_grade text;
begin
  if new.actor <> 'student' or new.student_id is null then return new; end if;

  if not coalesce((select notify_ai_questions from public.site_settings where id = 1), true) then
    return new;
  end if;

  select st.full_name, g.name into v_name, v_grade
    from public.students st
    left join public.grades g on g.id = st.grade_id
   where st.id = new.student_id;

  perform public.notif_push(
    null, 'teacher', 'question',
    'سؤال جديد من ' || coalesce(v_name, 'طالب'),
    'سأل المساعد الذكي' || coalesce(' — ' || v_grade, ''),
    '#/assistant',
    new.id,
    'aiq:' || new.student_id || ':' || new.day
  );

  return new;
end;
$$;

drop trigger if exists trg_notif_ai_question on public.ai_usage;
create trigger trg_notif_ai_question after insert on public.ai_usage
  for each row execute function public.notif_on_ai_question();

-- 4-هـ) طلب اشتراك جديد مستني تفعيل
create or replace function public.notif_on_request()
returns trigger
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_grade text;
begin
  if new.status <> 'pending' then return new; end if;

  select name into v_grade from public.grades where id = new.grade_id;

  perform public.notif_push(
    null, 'teacher', 'request',
    'طلب اشتراك محتاج تفعيل',
    coalesce(new.full_name, 'طالب') || coalesce(' — ' || v_grade, '') ||
      coalesce(' — ' || new.phone, ''),
    '#/students',
    new.id,
    'req:' || new.id
  );

  return new;
end;
$$;

drop trigger if exists trg_notif_request on public.subscription_requests;
create trigger trg_notif_request after insert on public.subscription_requests
  for each row execute function public.notif_on_request();

-- ---------------------------------------------------------
-- 5) قراءة الإشعارات وتعليمها كمقروءة
-- ---------------------------------------------------------

-- الإشعارات اللي تخصّ المستخدم الحالي (المدرس: إشعارات المدرس)
create or replace function public.notifications_list(p_limit int default 40)
returns setof public.notifications
language sql stable security definer set search_path = public
as $$
  select n.*
  from public.notifications n
  where n.user_id = auth.uid()
     or (n.user_id is null and public.is_teacher())
  order by n.created_at desc
  limit greatest(1, least(coalesce(p_limit, 40), 100));
$$;

create or replace function public.notifications_unread()
returns int
language sql stable security definer set search_path = public
as $$
  select count(*)::int
  from public.notifications n
  where n.read_at is null
    and (n.user_id = auth.uid() or (n.user_id is null and public.is_teacher()));
$$;

create or replace function public.notifications_mark_read(p_id uuid)
returns int
language plpgsql volatile security definer set search_path = public
as $$
begin
  if p_id is null then return public.notifications_unread(); end if;

  update public.notifications n
     set read_at = now()
   where n.id = p_id
     and n.read_at is null
     and (n.user_id = auth.uid() or (n.user_id is null and public.is_teacher()));

  return public.notifications_unread();
end;
$$;

create or replace function public.notifications_mark_all_read()
returns int
language plpgsql volatile security definer set search_path = public
as $$
begin
  update public.notifications n
     set read_at = now()
   where n.read_at is null
     and (n.user_id = auth.uid() or (n.user_id is null and public.is_teacher()));

  return 0;
end;
$$;

-- ---------------------------------------------------------
-- 6) إشعار الاشتراك اللي قرب يخلص (بيتنادى وقت فتح الصفحة)
--    مش حدث في جدول، فبيتولّد هنا — لسه جوه قاعدة البيانات،
--    وبنفس مفتاح التكرار فمش بيتكرر لنفس تاريخ الانتهاء.
-- ---------------------------------------------------------
create or replace function public.notifications_refresh()
returns int
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_uid  uuid := auth.uid();
  v_days int;
  v_st   public.students;
  v_left int;
begin
  if v_uid is null then return 0; end if;

  v_days := coalesce((select notify_expiry_days from public.site_settings where id = 1), 5);

  select st.* into v_st
    from public.student_sessions ss
    join public.students st on st.id = ss.student_id
   where ss.user_id = v_uid
   limit 1;

  if v_st.id is not null
     and v_st.kind = 'paid'
     and v_st.expires_at is not null
     and v_st.is_active
     and v_st.expires_at > now()
     and v_st.expires_at <= now() + (v_days || ' days')::interval then

    v_left := greatest(1, ceil(extract(epoch from (v_st.expires_at - now())) / 86400)::int);

    perform public.notif_push(
      v_uid, 'student', 'expiry',
      'اشتراكك قرب يخلص',
      'باقي ' || v_left || ' يوم — جدد قبل ' ||
        to_char(v_st.expires_at at time zone 'Africa/Cairo', 'DD/MM/YYYY'),
      '#/subscribe',
      v_st.id,
      'expiry:' || v_st.id || ':' || to_char(v_st.expires_at at time zone 'Africa/Cairo', 'YYYY-MM-DD')
    );
  end if;

  -- تنظيف خفيف: إشعارات المستخدم الحالي الأقدم من ٦٠ يوم
  delete from public.notifications n
   where n.user_id = v_uid
     and n.created_at < now() - interval '60 days';

  return public.notifications_unread();
end;
$$;

-- ---------------------------------------------------------
-- 7) الصلاحيات (RLS)
--    القراءة والتعديل للمستخدم على إشعاراته بس.
--    مفيش إضافة ومفيش حذف من المتصفح — التوليد كله من المشغّلات.
-- ---------------------------------------------------------
alter table public.notifications enable row level security;

drop policy if exists "notif read own" on public.notifications;
create policy "notif read own" on public.notifications for select to authenticated
  using (
    user_id = auth.uid()
    or (user_id is null and public.is_teacher())
  );

drop policy if exists "notif update own" on public.notifications;
create policy "notif update own" on public.notifications for update to authenticated
  using (
    user_id = auth.uid()
    or (user_id is null and public.is_teacher())
  )
  with check (
    user_id = auth.uid()
    or (user_id is null and public.is_teacher())
  );

-- المتصفح يقرا، ويعدّل عمود read_at بس (مش العنوان ولا صاحبه)
revoke all on public.notifications from anon;
revoke insert, update, delete on public.notifications from authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

grant execute on function public.notifications_list(int)     to authenticated;
grant execute on function public.notifications_unread()      to authenticated;
grant execute on function public.notifications_mark_read(uuid) to authenticated;
grant execute on function public.notifications_mark_all_read() to authenticated;
grant execute on function public.notifications_refresh()     to authenticated;
revoke all on function public.notifications_list(int)        from public, anon;
revoke all on function public.notifications_unread()         from public, anon;
revoke all on function public.notifications_mark_read(uuid)  from public, anon;
revoke all on function public.notifications_mark_all_read()  from public, anon;
revoke all on function public.notifications_refresh()        from public, anon;

-- ---------------------------------------------------------
-- 8) تعبئة أولى (اختياري وآمن)
--    عشان الجرس ميبقاش فاضي أول يوم: بنعمل إشعارات للمحتوى
--    اللي اتضاف في آخر ٧ أيام والطلبات المستنية.
--    نفس مفاتيح التكرار، فلو شغّلت الملف تاني مش هيتكرر حاجة.
-- ---------------------------------------------------------
do $$
declare
  r     record;
  v_uid uuid;
begin
  for r in
    select l.id, l.title, u.grade_id, u.title as unit_title
      from public.lessons l
      join public.units u on u.id = l.unit_id
     where l.is_published and u.is_published
       and l.created_at > now() - interval '7 days'
  loop
    for v_uid in select public.notif_grade_users(r.grade_id) loop
      perform public.notif_push(v_uid, 'student', 'lesson', 'درس جديد في صفك',
        r.title || coalesce(' — ' || r.unit_title, ''), '#/lesson/' || r.id, r.id, 'lesson:' || r.id);
    end loop;
  end loop;

  for r in
    select q.id, q.title, l.id as lesson_id, l.title as lesson_title, u.grade_id
      from public.quizzes q
      join public.lessons l on l.id = q.lesson_id
      join public.units u on u.id = l.unit_id
     where q.is_published and l.is_published and u.is_published
       and q.created_at > now() - interval '7 days'
  loop
    for v_uid in select public.notif_grade_users(r.grade_id) loop
      perform public.notif_push(v_uid, 'student', 'quiz', 'امتحان جديد في صفك',
        r.title || coalesce(' — ' || r.lesson_title, ''), '#/lesson/' || r.lesson_id || '/quiz',
        r.id, 'quiz:' || r.id);
    end loop;
  end loop;

  for r in select * from public.subscription_requests where status = 'pending' loop
    perform public.notif_push(null, 'teacher', 'request', 'طلب اشتراك محتاج تفعيل',
      coalesce(r.full_name, 'طالب') || coalesce(' — ' || (select name from public.grades where id = r.grade_id), '') ||
        coalesce(' — ' || r.phone, ''),
      '#/students', r.id, 'req:' || r.id);
  end loop;
end $$;

-- ---------------------------------------------------------
-- 9) الافتراضي المقترح
-- ---------------------------------------------------------
-- notify_expiry_days  = 5   (قبل انتهاء الاشتراك بكام يوم يتبعت التنبيه)
-- notify_ai_questions = true (إشعار المدرس بأسئلة الطلبة للمساعد)

-- =========================================================
--  ١٠) إشعارات الموبايل (Web Push)
--  -----------------------------------------------------
--  نفس الإشعارات اللي في الجرس بتوصل بردو على الموبايل،
--  حتى لو المنصة مقفولة.
--
--  اللي محتاج يتعمل مرة واحدة (التفاصيل في دليل-الإشعارات.md):
--   1) رفع دالة الحافة push.
--   2) Webhook على جدول notifications (INSERT) بينادي الدالة.
--   3) المدرس يدوس «تجهيز إشعارات الموبايل» من جوه الجرس —
--      المفاتيح بتتولد وتتخزن لوحدها.
-- =========================================================

-- علامة إن الإشعار اتبعت للموبايل (عشان ميتكررش)
alter table public.notifications add column if not exists push_sent_at timestamptz;

create index if not exists idx_notifications_push_pending
  on public.notifications (created_at)
  where push_sent_at is null;

-- اشتراكات الموبايل: كل جهاز/متصفح بيبعت اشتراكه هنا
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null,
  audience   text not null default 'student' check (audience in ('student', 'teacher')),
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  ua         text,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fail_count int not null default 0
);

create index if not exists idx_push_subs_user on public.push_subscriptions (user_id);
create index if not exists idx_push_subs_audience on public.push_subscriptions (audience);

alter table public.push_subscriptions enable row level security;

drop policy if exists "push subs own read"   on public.push_subscriptions;
drop policy if exists "push subs own write"  on public.push_subscriptions;
drop policy if exists "push subs own update" on public.push_subscriptions;
drop policy if exists "push subs own delete" on public.push_subscriptions;

create policy "push subs own read" on public.push_subscriptions for select to authenticated
  using (user_id = auth.uid());
create policy "push subs own write" on public.push_subscriptions for insert to authenticated
  with check (user_id = auth.uid());
create policy "push subs own update" on public.push_subscriptions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "push subs own delete" on public.push_subscriptions for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- تسجيل اشتراك الجهاز (أو تحديثه لو موجود)
create or replace function public.push_subscribe(
  p_endpoint text,
  p_p256dh   text,
  p_auth     text,
  p_ua       text default null
)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_aud text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'الجلسة مش جاهزة — حدّث الصفحة وجرّب تاني');
  end if;
  if coalesce(btrim(p_endpoint), '') = '' or coalesce(btrim(p_p256dh), '') = '' or coalesce(btrim(p_auth), '') = '' then
    return jsonb_build_object('ok', false, 'error', 'بيانات الاشتراك ناقصة');
  end if;

  v_aud := case when public.is_teacher() then 'teacher' else 'student' end;

  insert into public.push_subscriptions (user_id, audience, endpoint, p256dh, auth, ua)
  values (v_uid, v_aud, btrim(p_endpoint), btrim(p_p256dh), btrim(p_auth), left(coalesce(p_ua, ''), 200))
  on conflict (endpoint) do update
     set user_id    = v_uid,
         audience   = v_aud,
         p256dh     = excluded.p256dh,
         auth       = excluded.auth,
         ua         = excluded.ua,
         fail_count = 0
   where public.push_subscriptions.user_id = v_uid;

  return jsonb_build_object('ok', true, 'audience', v_aud);
end;
$$;

-- إلغاء اشتراك الجهاز
create or replace function public.push_unsubscribe(p_endpoint text)
returns void
language plpgsql volatile security definer set search_path = public
as $$
begin
  if auth.uid() is null then return; end if;
  delete from public.push_subscriptions
   where user_id = auth.uid()
     and endpoint = btrim(coalesce(p_endpoint, ''));
end;
$$;

-- عدد أجهزة المستخدم المشتركة (لحالة الزرار في الواجهة)
create or replace function public.push_my_count()
returns int
language sql stable security definer set search_path = public
as $$
  select count(*)::int from public.push_subscriptions where user_id = auth.uid();
$$;

-- المفتاح العام لـVAPID (بيتولد من دالة الحافة ويتخزن في ai_config،
-- والمفتاح الخاص بيقعد هناك ومش بيطلع للمتصفح في أي حالة)
create or replace function public.push_public_key()
returns text
language sql stable security definer set search_path = public
as $$
  select nullif(btrim(value), '') from public.ai_config where key = 'vapid_public_key';
$$;

grant execute on function public.push_subscribe(text, text, text, text) to authenticated;
grant execute on function public.push_unsubscribe(text)                 to authenticated;
grant execute on function public.push_my_count()                        to authenticated;
grant execute on function public.push_public_key()                      to authenticated;
revoke all on function public.push_subscribe(text, text, text, text) from public, anon;
revoke all on function public.push_unsubscribe(text)                 from public, anon;
revoke all on function public.push_my_count()                        from public, anon;
revoke all on function public.push_public_key()                      from public, anon;

-- =========================================================
--  ١٥) استيراد كتاب الوزارة (نفس محتوى upgrade-book-import.sql)
-- =========================================================
-- =========================================================
--  استيراد كتاب الوزارة
--  -----------------------------------------------------
--  Supabase ← SQL Editor ← New query ← الصق الملف ← Run.
--  آمن لو اشتغل أكتر من مرة.
--
--  اللي بيعمله:
--   1) الترم على الوحدات (term1 / term2) + مصدر الكتاب وأرقام الصفحات.
--   2) نص الدرس المستورد (lessons.body) + المذكرة المتولدة (lessons.memo).
--   3) جدول book_imports: الكتاب المرفوع وبنية الفصول/الدروس قبل وبعد الاعتماد.
--   4) دالة book_apply: بتكتب الشجرة المعتمدة في الوحدات والدروس
--      من غير تكرار لو نفس الكتاب اترفع تاني.
--   5) الصلاحيات: المدرس بس — الطالب مش بيشوف ولا بيرفع أي كتاب.
-- =========================================================

-- ---------------------------------------------------------
-- 1) أعمدة على الجداول الموجودة
-- ---------------------------------------------------------
alter table public.units   add column if not exists term        text not null default 'term1';
alter table public.units   add column if not exists page_from   int;
alter table public.units   add column if not exists page_to     int;
alter table public.units   add column if not exists source_book uuid;

alter table public.lessons add column if not exists body        text;   -- نص الدرس من الكتاب
alter table public.lessons add column if not exists body_pages  text;   -- أرقام الصفحات
alter table public.lessons add column if not exists memo        text;   -- المذكرة المتولدة
alter table public.lessons add column if not exists source_book uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'units_term_chk') then
    alter table public.units add constraint units_term_chk check (term in ('term1', 'term2'));
  end if;
end $$;

create index if not exists idx_units_term on public.units (grade_id, term, position);

-- ---------------------------------------------------------
-- 2) جدول الاستيراد
-- ---------------------------------------------------------
create table if not exists public.book_imports (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  stage_id    uuid references public.stages(id) on delete set null,
  grade_id    uuid references public.grades(id) on delete set null,
  term        text not null default 'term1' check (term in ('term1', 'term2')),
  source_path text,                        -- مسار الـPDF في التخزين
  page_count  int,
  structure   jsonb not null default '{}'::jsonb,   -- الشجرة (فصول + دروس + نصوص)
  status      text not null default 'draft' check (status in ('draft', 'applied')),
  stats       jsonb,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  applied_at  timestamptz
);

create index if not exists idx_book_imports_grade on public.book_imports (grade_id, term, created_at desc);

alter table public.book_imports enable row level security;

drop policy if exists "book imports teacher" on public.book_imports;
create policy "book imports teacher" on public.book_imports for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

revoke all on public.book_imports from anon;
grant select, insert, update, delete on public.book_imports to authenticated;

-- ---------------------------------------------------------
-- 3) الاعتماد: كتابة الشجرة في الوحدات والدروس
--    من غير تكرار: نفس عنوان الوحدة في نفس الصف والترم بيتحدّث،
--    ونفس عنوان الدرس في نفس الوحدة بيتحدّث.
-- ---------------------------------------------------------
create or replace function public.book_apply(p_import_id uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_book     public.book_imports;
  v_struct   jsonb;
  v_term     text;
  v_chapter  jsonb;
  v_lesson   jsonb;
  v_unit_id  uuid;
  v_lesson_id uuid;
  v_upd_u    int := 0;
  v_new_u    int := 0;
  v_upd_l    int := 0;
  v_new_l    int := 0;
  i          int := 0;
  j          int;
begin
  if not public.is_teacher() then
    raise exception 'غير مسموح';
  end if;

  select * into v_book from public.book_imports where id = p_import_id;
  if v_book.id is null then raise exception 'الاستيراد مش موجود'; end if;
  if v_book.grade_id is null then raise exception 'اختار الصف الأول'; end if;

  v_struct := coalesce(v_book.structure, '{}'::jsonb);
  v_term   := coalesce(nullif(v_struct ->> 'term', ''), v_book.term);
  if v_term not in ('term1', 'term2') then v_term := 'term1'; end if;

  for v_chapter in select * from jsonb_array_elements(coalesce(v_struct -> 'chapters', '[]'::jsonb))
  loop
    i := i + 1;

    select u.id into v_unit_id
      from public.units u
     where u.grade_id = v_book.grade_id
       and u.term = v_term
       and lower(btrim(u.title)) = lower(btrim(coalesce(v_chapter ->> 'title', '')))
     limit 1;

    if v_unit_id is null then
      insert into public.units (grade_id, title, description, position, is_published, term, page_from, page_to, source_book)
      values (v_book.grade_id,
              coalesce(nullif(btrim(v_chapter ->> 'title'), ''), 'فصل ' || i),
              nullif(v_chapter ->> 'summary', ''),
              coalesce((v_chapter ->> 'position')::int, i),
              true, v_term,
              nullif(v_chapter ->> 'page', '')::int,
              nullif(v_chapter ->> 'page_to', '')::int,
              v_book.id)
      returning id into v_unit_id;
      v_new_u := v_new_u + 1;
    else
      update public.units
         set term        = v_term,
             page_from   = coalesce(nullif(v_chapter ->> 'page', '')::int, page_from),
             page_to     = coalesce(nullif(v_chapter ->> 'page_to', '')::int, page_to),
             source_book = v_book.id
       where id = v_unit_id;
      v_upd_u := v_upd_u + 1;
    end if;

    j := 0;
    for v_lesson in select * from jsonb_array_elements(coalesce(v_chapter -> 'lessons', '[]'::jsonb))
    loop
      j := j + 1;

      select l.id into v_lesson_id
        from public.lessons l
       where l.unit_id = v_unit_id
         and lower(btrim(l.title)) = lower(btrim(coalesce(v_lesson ->> 'title', '')))
       limit 1;

      if v_lesson_id is null then
        insert into public.lessons (unit_id, title, description, video_source, position, is_published, body, body_pages, source_book)
        values (v_unit_id,
                coalesce(nullif(btrim(v_lesson ->> 'title'), ''), 'درس ' || j),
                nullif(v_lesson ->> 'summary', ''),
                'none', coalesce((v_lesson ->> 'position')::int, j), true,
                nullif(v_lesson ->> 'body', ''),
                nullif(v_lesson ->> 'pages', ''),
                v_book.id)
        returning id into v_lesson_id;
        v_new_l := v_new_l + 1;
      else
        update public.lessons
           set body        = coalesce(nullif(v_lesson ->> 'body', ''), body),
               body_pages  = coalesce(nullif(v_lesson ->> 'pages', ''), body_pages),
               source_book = v_book.id
         where id = v_lesson_id;
        v_upd_l := v_upd_l + 1;
      end if;
    end loop;
  end loop;

  update public.book_imports
     set status = 'applied', applied_at = now(), term = v_term,
         stats = jsonb_build_object('units_new', v_new_u, 'units_updated', v_upd_u,
                                    'lessons_new', v_new_l, 'lessons_updated', v_upd_l)
   where id = p_import_id;

  return jsonb_build_object('ok', true,
    'units_new', v_new_u, 'units_updated', v_upd_u,
    'lessons_new', v_new_l, 'lessons_updated', v_upd_l,
    'term', v_term);
end;
$$;

-- قايمة الاستيرادات السابقة (للمدرس)
create or replace function public.book_imports_list()
returns setof public.book_imports
language sql stable security definer set search_path = public
as $$
  select * from public.book_imports order by created_at desc limit 50;
$$;

grant execute on function public.book_apply(uuid)      to authenticated;
grant execute on function public.book_imports_list()   to authenticated;
revoke all on function public.book_apply(uuid)         from public, anon;
revoke all on function public.book_imports_list()      from public, anon;

-- ---------------------------------------------------------
-- 13-5) مذكرات وامتحانات الصف
--    (نفس محتوى upgrade-materials.sql — آمن لو اشتغل مرتين)
-- ---------------------------------------------------------
-- ---------------------------------------------------------
-- 1) الجدول
-- ---------------------------------------------------------
create table if not exists public.grade_materials (
  id           uuid primary key default gen_random_uuid(),
  grade_id     uuid not null references public.grades(id) on delete cascade,
  kind         text not null default 'explain',
  title        text not null,
  storage_path text not null,
  size_bytes   bigint,
  is_published boolean not null default true,
  position     int not null default 1,
  created_at   timestamptz not null default now()
);

-- أعمدة بتتضاف بأمان لو الجدول موجود من نسخة أقدم
alter table public.grade_materials add column if not exists kind         text not null default 'explain';
alter table public.grade_materials add column if not exists size_bytes   bigint;
alter table public.grade_materials add column if not exists is_published boolean not null default true;
alter table public.grade_materials add column if not exists position     int not null default 1;
-- الفصل الدراسي: نفس الفصل اللي على الوحدات (term1 / term2)
alter table public.grade_materials add column if not exists term         text not null default 'term1';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'grade_materials_term_chk') then
    alter table public.grade_materials
      add constraint grade_materials_term_chk
      check (term in ('term1', 'term2'));
  end if;

  if not exists (select 1 from pg_constraint where conname = 'grade_materials_kind_chk') then
    alter table public.grade_materials
      add constraint grade_materials_kind_chk
      check (kind in ('explain', 'review', 'questions', 'exams'));
  end if;
end $$;

create index if not exists idx_grade_materials_grade
  on public.grade_materials (grade_id, kind, created_at desc);

create index if not exists idx_materials_term
  on public.grade_materials (grade_id, term, created_at desc);

-- ---------------------------------------------------------
-- 2) الصلاحيات
--    نفس شكل باقي الجداول: المدرس كل حاجة، والطالب صفه بس.
-- ---------------------------------------------------------
alter table public.grade_materials enable row level security;

drop policy if exists "materials read"  on public.grade_materials;
drop policy if exists "materials write" on public.grade_materials;

create policy "materials read" on public.grade_materials for select to authenticated
  using (public.is_teacher() or (is_published and public.can_see_grade(grade_id)));

create policy "materials write" on public.grade_materials for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

grant select, insert, update, delete on public.grade_materials to authenticated;
revoke all on public.grade_materials from anon;

-- ---------------------------------------------------------
-- 3) الملفات: نفس الـbucket الخاص ونفس الروابط الموقّعة
--    من غير التعديل ده، الرابط الموقّع هيرجع ممنوع للطالب
--    لأن can_read_file مش عارفة مسار الملف.
-- ---------------------------------------------------------
create or replace function public.can_read_file(p_path text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_teacher()
      or exists (
        select 1 from public.lesson_files f
        join public.lessons l on l.id = f.lesson_id
        join public.units  u on u.id = l.unit_id
        where f.storage_path = p_path and l.is_published and public.can_see_grade(u.grade_id)
      )
      or exists (
        select 1 from public.lessons l
        join public.units u on u.id = l.unit_id
        where l.video_path = p_path and l.is_published and public.can_see_grade(u.grade_id)
      )
      or exists (
        select 1 from public.grade_materials m
        where m.storage_path = p_path and m.is_published and public.can_see_grade(m.grade_id)
      );
$$;

grant execute on function public.can_read_file(text) to authenticated;

-- ---------------------------------------------------------
-- 4) إشعار للطلبة
--    بيشتغل بس لو جداول/دوال الإشعارات موجودة، غير كده بيتخطّى.
-- ---------------------------------------------------------
create or replace function public.notif_on_material()
returns trigger
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_uid  uuid;
  v_kind text;
begin
  if new.is_published is not true then return new; end if;
  if tg_op = 'UPDATE' and old.is_published is true then return new; end if;

  v_kind := case new.kind
              when 'explain'   then 'شرح'
              when 'review'    then 'مراجعة'
              when 'questions' then 'أسئلة'
              else 'امتحانات'
            end;

  for v_uid in select public.notif_grade_users(new.grade_id) loop
    perform public.notif_push(
      v_uid, 'student', 'material',
      'ملف جديد في صفك',
      v_kind || ' — ' || new.title,
      '#/materials',
      new.id,
      'material:' || new.id
    );
  end loop;

  return new;
end;
$$;

do $$
begin
  if to_regprocedure('public.notif_push(uuid,text,text,text,text,text,uuid,text)') is not null
     and to_regprocedure('public.notif_grade_users(uuid)') is not null then
    execute 'drop trigger if exists trg_notif_material on public.grade_materials';
    execute 'create trigger trg_notif_material after insert on public.grade_materials '
         || 'for each row execute function public.notif_on_material()';
  end if;
end $$;
