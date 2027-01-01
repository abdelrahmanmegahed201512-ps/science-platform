-- =========================================================
--  ترقية: رقم واتساب ولي الأمر + رقم واتساب الطالب
--  -----------------------------------------------------
--  شغّل الملف ده مرة واحدة:
--   Supabase ← SQL Editor ← New query ← الصق ← Run
--
--  آمن لو شغّلته أكتر من مرة (if not exists / create or replace).
--  مش بيمسح أي بيانات. الأرقام القديمة اللي في عمود phone
--  بتتنسخ تلقائيًا لعمود واتساب ولي الأمر.
-- =========================================================

-- ---------------------------------------------------------
-- 1) الأعمدة الجديدة
--    parent_whatsapp  = رقم واتساب ولي الأمر (اللي بيوصله الإشعار)
--    student_whatsapp = رقم واتساب الطالب نفسه (اختياري)
--    الاتنين محفوظين بصيغة أرقام + كود الدولة، مثال: 201012345678
-- ---------------------------------------------------------
alter table public.students add column if not exists parent_whatsapp  text;
alter table public.students add column if not exists student_whatsapp text;

comment on column public.students.parent_whatsapp  is 'رقم واتساب ولي الأمر بصيغة 20xxxxxxxxxx';
comment on column public.students.student_whatsapp is 'رقم واتساب الطالب بصيغة 20xxxxxxxxxx (اختياري)';

-- ---------------------------------------------------------
-- 2) توحيد شكل الرقم
--    بيقبل: ٠١٠١٢٣٤٥٦٧٨ · 01012345678 · 1012345678 ·
--           +20 101 234 5678 · 00201012345678
--    بيرجّع: 201012345678  (أو '' لو الرقم مش مفهوم)
-- ---------------------------------------------------------
create or replace function public.wa_norm(p_raw text)
returns text
language plpgsql immutable
as $$
declare
  s text;
  rest text;
begin
  -- أرقام عربية وهندية → إنجليزية، وبعدين نشيل أي حاجة مش رقم
  s := translate(coalesce(p_raw, ''),
                 '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
                 '01234567890123456789');
  s := regexp_replace(s, '[^0-9]', '', 'g');
  if s = '' then return ''; end if;

  if left(s, 2) = '00' then s := substr(s, 3); end if;
  if left(s, 2) = '20' and length(s) >= 11 then return s; end if;

  if left(s, 1) = '0' then
    rest := substr(s, 2);
    if length(rest) = 10 and left(rest, 1) = '1' then return '20' || rest; end if;   -- موبايل مصري
    if length(rest) = 9 and left(rest, 1) in ('2', '3') then return '20' || rest; end if; -- أرضي
    return '';   -- رقم محلي مش مكتمل — منخمّنش
  elsif length(s) = 10 and left(s, 1) = '1' then
    return '20' || s;
  elsif length(s) = 9 and left(s, 1) = '2' then
    return '20' || s;
  end if;

  if length(s) between 11 and 15 then return s; end if;
  return '';
end;
$$;

-- ---------------------------------------------------------
-- 3) ترحيل الأرقام القديمة
--    قبل كده عمود phone هو اللي كان بيتبعت عليه واتساب،
--    فبننسخه لرقم واتساب ولي الأمر (مرة واحدة بس).
-- ---------------------------------------------------------
update public.students
   set parent_whatsapp = nullif(public.wa_norm(phone), '')
 where parent_whatsapp is null
   and phone is not null
   and btrim(phone) <> '';

-- وتوحيد أي أرقام متسجلة بالفعل بالعربي
update public.students
   set parent_whatsapp = nullif(public.wa_norm(parent_whatsapp), '')
 where parent_whatsapp is not null and parent_whatsapp <> public.wa_norm(parent_whatsapp);

update public.students
   set student_whatsapp = nullif(public.wa_norm(student_whatsapp), '')
 where student_whatsapp is not null and student_whatsapp <> public.wa_norm(student_whatsapp);

-- ---------------------------------------------------------
-- 4) أي حساب جديد يتعمل من غير رقم واتساب صريح
--    (زي الموافقة على طلب اشتراك) ياخد رقم phone تلقائيًا
-- ---------------------------------------------------------
create or replace function public.students_wa_fill()
returns trigger
language plpgsql
as $$
begin
  if new.parent_whatsapp is null and new.phone is not null and btrim(new.phone) <> '' then
    new.parent_whatsapp := nullif(public.wa_norm(new.phone), '');
  end if;
  new.parent_whatsapp  := nullif(public.wa_norm(new.parent_whatsapp), '');
  new.student_whatsapp := nullif(public.wa_norm(new.student_whatsapp), '');
  return new;
end;
$$;

drop trigger if exists students_wa_fill on public.students;
create trigger students_wa_fill
  before insert on public.students
  for each row execute function public.students_wa_fill();

-- ---------------------------------------------------------
-- 5) إنشاء طالب
--    دالة الإنشاء الأصلية (teacher_create_student) سايبينها زي ما هي
--    بالظبط — عشان لو شغّلت schema.sql الكامل تاني في يوم من الأيام
--    ما يحصلش تعارض. الرقم بيتسجل بعد الإنشاء بدالة التعديل (تحت).
--    والترحيل اللي فوق بيملّي رقم ولي الأمر من phone تلقائيًا.
-- ---------------------------------------------------------

-- ---------------------------------------------------------
-- 6) تعديل بيانات الطالب (الاسم · الصف · ولي الأمر · الرقمين)
--    بيتبعت من شاشة «تعديل البيانات والأرقام» في اللوحة.
--    أي باراميتر = null معناه «سيبه زي ما هو»، والنص الفاضي معناه «امسحه».
-- ---------------------------------------------------------
create or replace function public.teacher_update_student(
  p_student_id       uuid,
  p_full_name        text default null,
  p_grade_id         uuid default null,
  p_parent_name      text default null,
  p_parent_whatsapp  text default null,
  p_student_whatsapp text default null,
  p_phone            text default null
)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions
as $$
declare
  v_st public.students;
begin
  if not public.is_teacher() then
    raise exception 'غير مسموح';
  end if;

  select * into v_st from public.students where id = p_student_id;
  if v_st.id is null then raise exception 'الطالب مش موجود'; end if;

  update public.students set
    full_name        = coalesce(nullif(btrim(p_full_name), ''), full_name),
    grade_id         = coalesce(p_grade_id, grade_id),
    parent_name      = case when p_parent_name is null then parent_name
                            else nullif(btrim(p_parent_name), '') end,
    parent_whatsapp  = case when p_parent_whatsapp is null then parent_whatsapp
                            else nullif(public.wa_norm(p_parent_whatsapp), '') end,
    student_whatsapp = case when p_student_whatsapp is null then student_whatsapp
                            else nullif(public.wa_norm(p_student_whatsapp), '') end,
    phone            = coalesce(nullif(public.wa_norm(p_phone), ''),
                                nullif(public.wa_norm(p_parent_whatsapp), ''),
                                phone)
  where id = p_student_id
  returning * into v_st;

  return jsonb_build_object('ok', true, 'student_id', v_st.id,
                            'parent_whatsapp', v_st.parent_whatsapp,
                            'student_whatsapp', v_st.student_whatsapp);
end;
$$;

-- ---------------------------------------------------------
-- 7) الصلاحيات
-- ---------------------------------------------------------
grant execute on function public.wa_norm(text) to authenticated;
grant execute on function public.teacher_update_student(uuid, text, uuid, text, text, text, text) to authenticated;

-- ---------------------------------------------------------
-- 8) تأكيد سريع — لازم يطلع صف واحد بالعدادات
-- ---------------------------------------------------------
select count(*) as students_total,
       count(parent_whatsapp)  as with_parent_whatsapp,
       count(student_whatsapp) as with_student_whatsapp
  from public.students;
