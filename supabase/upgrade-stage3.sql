-- =========================================================
--  المرحلة ٣ — بنك الأسئلة · مدرس مساعد · سجل تغييرات
--  -----------------------------------------------------
--  شغّله مرة واحدة من: Supabase ← SQL Editor ← الصق ← Run.
--  آمن: مش بيمسح أي حاجة، ولو اتشغّل تاني مفيش مشكلة.
--
--  اللي بيعمله:
--  ١) بنك الأسئلة: كل سؤال (مولّد أو مكتوب) بيتحفظ ويستخدم تاني.
--  ٢) مدرس مساعد: إيميلات بتشتغل بحساب المدرس بصلاحيات محدودة (محتوى،
--     مش إعدادات ومش إدارة مساعدين).
--  ٣) سجل تغييرات: مين عدّل/حذف إيه وامتى (درجات، أسئلة، امتحانات، ملفات).
--  ٤) الصلاحيات (grant) لكل حاجة جديدة.
--
--  ملاحظة على الترتيب: الدوال بتتعمل الأول، وبعدها الجداول اللي بتستخدمها،
--  وبعدها السياسات اللي بتنادي الدوال — عشان الملف يشتغل من الصفر على
--  قاعدة فاضية من غير أي خطأ.
-- =========================================================

begin;

-- ---------------------------------------------------------
-- ١) هوية المدرس: المالك · المساعد · المشاهد
--    (الدوال دي بتتعرّف الأول لأن السياسات اللي تحت بتناديها)
-- ---------------------------------------------------------
/* إيميل المالك (صاحب المنصة) */
create or replace function public.owner_email()
returns text
language sql stable security definer set search_path = public
as $$
  select lower(coalesce(
    (select value from public.app_config where key = 'teacher_email'),
    'abdelrahmanmegahed201512@gmail.com'
  ));
$$;

/* المالك بس */
create or replace function public.is_owner()
returns boolean
language sql stable security definer set search_path = public
as $$
  select lower(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email', ''))
       = public.owner_email();
$$;

grant execute on function public.owner_email() to authenticated;
grant execute on function public.is_owner()    to authenticated;

-- ---------------------------------------------------------
-- ٢) مدرس مساعد
--    صاحب الحساب (الإيميل اللي في app_config) هو المالك. أي إيميل
--    في الجدول ده بيشتغل بحساب المدرس على المحتوى، لكن:
--      - مش بيشوف/يعدّل إعدادات المنصة (رقم الدفع، الاسم، المفتاح)
--      - مش بيضيف أو يشيل مساعدين
-- ---------------------------------------------------------
create table if not exists public.teacher_assistants (
  email      text primary key,
  role       text not null default 'assistant',   -- assistant | viewer
  note       text,
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'teacher_assistants_role_chk') then
    alter table public.teacher_assistants add constraint teacher_assistants_role_chk
      check (role in ('assistant', 'viewer')) not valid;
  end if;
end $$;

alter table public.teacher_assistants enable row level security;

/* المدرس = المالك أو مساعد بدور assistant (المشاهد للقراءة بس) */
create or replace function public.is_teacher()
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_owner()
      or exists (
        select 1 from public.teacher_assistants t
        where lower(t.email) = lower(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email', ''))
          and t.role = 'assistant'
      );
$$;

/* المساعد اللي للقراءة بس (viewer) — بيقدر يقرا، مش بيكتب */
create or replace function public.is_viewer()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.teacher_assistants t
    where lower(t.email) = lower(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email', ''))
      and t.role = 'viewer'
  );
$$;

grant execute on function public.is_teacher() to authenticated;
grant execute on function public.is_viewer()  to authenticated;

drop policy if exists "assistants owner" on public.teacher_assistants;
create policy "assistants owner" on public.teacher_assistants for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

grant select, insert, update, delete on public.teacher_assistants to authenticated;
revoke all on public.teacher_assistants from anon;

-- ---------------------------------------------------------
-- ٣) بنك الأسئلة
--    كل سؤال بيتخزن بنصه ونوعه وإجابته وكلماته المفتاحية، ومربوط
--    بالصف والدرس اللي جم منه (اختياري) عشان يفضل منظّم.
-- ---------------------------------------------------------
create table if not exists public.question_bank (
  id            uuid primary key default gen_random_uuid(),
  grade_id      uuid references public.grades(id) on delete set null,
  lesson_id     uuid references public.lessons(id) on delete set null,
  kind          text not null default 'mcq',        -- mcq | tf | essay | diagram
  question_text text not null,
  options       jsonb not null default '[]'::jsonb,
  correct_index int  not null default 0,
  model_answer  text,
  keywords      jsonb not null default '[]'::jsonb,
  requirements  jsonb not null default '[]'::jsonb,
  figure_path   text,
  figure_caption text,
  source        text,                                -- book | memo | assistant | manual
  source_title  text,
  used_count    int not null default 0,
  created_at    timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'question_bank_kind_chk') then
    alter table public.question_bank add constraint question_bank_kind_chk
      check (kind in ('mcq', 'tf', 'essay', 'diagram')) not valid;
  end if;
end $$;

create index if not exists idx_qbank_grade  on public.question_bank(grade_id, created_at desc);
create index if not exists idx_qbank_lesson on public.question_bank(lesson_id, created_at desc);
create index if not exists idx_qbank_fts    on public.question_bank using gin (to_tsvector('simple', question_text));

alter table public.question_bank enable row level security;

drop policy if exists "qbank teacher" on public.question_bank;
create policy "qbank teacher" on public.question_bank for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());

grant select, insert, update, delete on public.question_bank to authenticated;
revoke all on public.question_bank from anon;

/* عدّاد استخدام أسئلة البنك */
create or replace function public.bank_mark_used(p_ids uuid[])
returns void
language sql
security definer
set search_path = public
as $$
  update public.question_bank set used_count = used_count + 1
  where public.is_teacher() and id = any(p_ids);
$$;

grant execute on function public.bank_mark_used(uuid[]) to authenticated;

-- ---------------------------------------------------------
-- ٤) إعدادات المنصة (رقم الدفع، اسم المدرس، مفتاح الذكاء الاصطناعي)
--    للمالك بس — المساعد ما يقدرش يغيّرها
-- ---------------------------------------------------------
drop policy if exists "settings write" on public.site_settings;
create policy "settings write" on public.site_settings for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- ---------------------------------------------------------
-- ٥) سجل التغييرات
--    مين عمل إيه وامتى: حذف/تعديل امتحان أو سؤال أو ملف أو طالب،
--    وتصحيح درجة. بيتكتب تلقائي من تريجرز على الجداول المهمة.
-- ---------------------------------------------------------
create table if not exists public.audit_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  actor      text,
  action     text not null,        -- insert | update | delete | review | restore
  table_name text not null,
  row_id     text,
  summary    text,
  before     jsonb,
  after      jsonb
);

create index if not exists idx_audit_at    on public.audit_log(at desc);
create index if not exists idx_audit_table on public.audit_log(table_name, at desc);

alter table public.audit_log enable row level security;

drop policy if exists "audit read" on public.audit_log;
create policy "audit read" on public.audit_log for select to authenticated
  using (public.is_teacher());

grant select on public.audit_log to authenticated;
revoke all on public.audit_log from anon;

/* الدالة اللي بتكتب السطر — بترجع اللي اتغير بس، ومش بتوقف العملية لو فشلت */
create or replace function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor text;
  v_action text;
  v_row_id text;
  v_summary text;
  v_before jsonb;
  v_after jsonb;
begin
  v_actor := lower(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email', 'system'));
  if (tg_op = 'INSERT') then
    v_action := 'insert';
    v_after := to_jsonb(new);
    v_row_id := coalesce(v_after ->> 'id', '');
    v_summary := 'إضافة في ' || tg_table_name;
  elsif (tg_op = 'UPDATE') then
    v_action := 'update';
    v_before := to_jsonb(old);
    v_after := to_jsonb(new);
    v_row_id := coalesce(v_after ->> 'id', '');
    v_summary := 'تعديل في ' || tg_table_name;
    if (v_before is not distinct from v_after) then
      return new;
    end if;
  else
    v_action := 'delete';
    v_before := to_jsonb(old);
    v_row_id := coalesce(v_before ->> 'id', '');
    v_summary := 'حذف من ' || tg_table_name;
  end if;

  /* ملخص مفهوم بدل JSON خام */
  if (tg_table_name = 'questions') then
    v_summary := coalesce(v_after ->> 'question_text', v_before ->> 'question_text', 'سؤال');
  elsif (tg_table_name = 'quizzes') then
    v_summary := coalesce(v_after ->> 'title', v_before ->> 'title', 'امتحان');
  elsif (tg_table_name = 'grade_materials') then
    v_summary := coalesce(v_after ->> 'title', v_before ->> 'title', 'ملف');
  elsif (tg_table_name = 'lessons') then
    v_summary := coalesce(v_after ->> 'title', v_before ->> 'title', 'درس');
  elsif (tg_table_name = 'students') then
    v_summary := coalesce(v_after ->> 'full_name', v_before ->> 'full_name', 'طالب');
  elsif (tg_table_name = 'quiz_attempts') then
    v_summary := 'مراجعة درجة: ' || coalesce(v_after ->> 'review_points', '—');
  end if;

  begin
    insert into public.audit_log(actor, action, table_name, row_id, summary, before, after)
    values (v_actor, v_action, tg_table_name, v_row_id, left(v_summary, 300), v_before, v_after);
  exception when others then
    null;   /* السجل ما يوقفش شغل المدرس */
  end;

  if (tg_op = 'DELETE') then
    return old;
  end if;
  return new;
end;
$$;

/* نربط السجل بالجداول المهمة (الحذف والتعديل بالأساس) */
do $$
declare
  t text;
  tables text[] := array['quizzes', 'questions', 'grade_materials', 'lessons', 'units',
                         'lesson_files', 'lesson_sources', 'students', 'certificates', 'homework'];
begin
  foreach t in array tables loop
    if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = t) then
      execute format('drop trigger if exists trg_audit_%1$s on public.%1$I', t);
      execute format('create trigger trg_audit_%1$s after insert or update or delete on public.%1$I
                      for each row execute function public.audit_row()', t);
    end if;
  end loop;
end $$;

/* الدرجات: تسجيل التعديل والحذف بس (الإضافة من الطالب مش محتاجة سجل) */
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'quiz_attempts') then
    drop trigger if exists trg_audit_attempts on public.quiz_attempts;
    create trigger trg_audit_attempts after update or delete on public.quiz_attempts
      for each row execute function public.audit_row();
  end if;
end $$;

/* تصحيح الدرجة: السجل بيتكتب من الدالة نفسها لأنها security definer */
create or replace function public.audit_review(p_attempt_id uuid, p_points numeric)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.audit_log(actor, action, table_name, row_id, summary, after)
  values (
    lower(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email', 'system')),
    'review', 'quiz_attempts', p_attempt_id::text,
    'تصحيح درجة: ' || coalesce(p_points::text, '—'),
    jsonb_build_object('review_points', p_points)
  );
$$;

grant execute on function public.audit_review(uuid, numeric) to authenticated;

commit;

-- للتأكد بعد التشغيل:
-- select count(*) from public.question_bank;      -- صفر
-- select count(*) from public.audit_log;          -- صفر
-- select public.is_owner(), public.is_teacher();  -- true / true لو انت المالك
