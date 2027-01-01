-- =========================================================
--  «منصة التميز في العلوم» — الفصل الدراسي داخل كل صف
--  -----------------------------------------------------
--  الطريقة: Supabase ← SQL Editor ← New query ← الصق الملف ← Run.
--  آمن لو اشتغل أكتر من مرة، ومش بيمسح أي بيانات.
--
--  اللي بيعمله:
--   1) يتأكد إن كل وحدة ليها فصل دراسي (term1 / term2)،
--      وأي وحدة قديمة من غير فصل بتتحسب «الفصل الأول» —
--      فمفيش محتوى اختفى.
--   2) يضيف نفس الفصل لمذكرات وامتحانات الصف (grade_materials)
--      عشان المدرس يرفع مذكرة/امتحان الفصل الأول والتاني كل لوحده.
--   3) فهارس بس، من غير أي تغيير في الصلاحيات أو الملفات.
-- =========================================================

-- ---------------------------------------------------------
-- 1) الوحدات: الفصل الدراسي
--    (لو شغّلت upgrade-book-import.sql قبل كده العمود موجود بالفعل)
-- ---------------------------------------------------------
alter table public.units add column if not exists term text not null default 'term1';

update public.units
   set term = 'term1'
 where term is null or term not in ('term1', 'term2');

do $$
begin
  if to_regclass('public.grade_materials') is null then
    raise notice 'grade_materials مش موجود — شغّل upgrade-materials.sql الأول وبعدين شغّل الملف ده تاني.';
    return;
  end if;

  alter table public.grade_materials add column if not exists term text not null default 'term1';

  update public.grade_materials
     set term = 'term1'
   where term is null or term not in ('term1', 'term2');

  if not exists (select 1 from pg_constraint where conname = 'grade_materials_term_chk') then
    alter table public.grade_materials
      add constraint grade_materials_term_chk check (term in ('term1', 'term2'));
  end if;

  create index if not exists idx_materials_term
    on public.grade_materials (grade_id, term, created_at desc);
end $$;
