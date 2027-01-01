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
