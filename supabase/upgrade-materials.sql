-- =========================================================
--  مذكرات وامتحانات الصف
--  -----------------------------------------------------
--  Supabase ← SQL Editor ← New query ← الصق الملف ← Run.
--  آمن لو اشتغل أكتر من مرة.
--
--  اللي بيعمله:
--   1) جدول grade_materials: ملفات مربوطة بالصف نفسه (مش بدرس)،
--      بأربع أنواع: شرح / مراجعة / أسئلة / امتحانات.
--   2) الصلاحيات: المدرس بيقرا ويكتب، والطالب أو ولي الأمر بيشوف
--      ملفات صفه المنشورة بس — نفس قاعدة can_see_grade.
--   3) can_read_file بقت تعرف مسارات مذكرات الصف كمان، عشان
--      الملفات تتفتح بالروابط الموقّعة من نفس الـbucket الخاص (media).
--   4) إشعار للطلبة أول ما المدرس يرفع ملف جديد (لو الإشعارات متظبّطة).
-- =========================================================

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

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'grade_materials_kind_chk') then
    alter table public.grade_materials
      add constraint grade_materials_kind_chk
      check (kind in ('explain', 'review', 'questions', 'exams'));
  end if;
end $$;

create index if not exists idx_grade_materials_grade
  on public.grade_materials (grade_id, kind, created_at desc);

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
