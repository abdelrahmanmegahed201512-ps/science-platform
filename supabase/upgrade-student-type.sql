-- =========================================================
--  ترقية: نوع الطالب (سنتر / منصة) + رقم ولي الأمر في استمارة الاشتراك
--  -----------------------------------------------------
--  شغّل الملف ده مرة واحدة:
--   Supabase ← SQL Editor ← New query ← الصق ← Run
--
--  آمن لو شغّلته أكتر من مرة (if not exists / create or replace).
--  مش بيمسح أي بيانات.
--
--  لو هتشغّل ملف upgrade-parent-whatsapp.sql كمان: شغّله الأول،
--  وبعدين الملف ده (الملف ده بيغطي اللي فيه على أي حال).
-- =========================================================

-- ---------------------------------------------------------
-- 0) الأساسيات اللي الملف بيعتمد عليها
--    (موجودة في ملف الواتساب — بنتأكد إنها موجودة قبل أي حاجة)
-- ---------------------------------------------------------
alter table public.students add column if not exists parent_whatsapp  text;
alter table public.students add column if not exists student_whatsapp text;

create or replace function public.wa_norm(p_raw text)
returns text
language plpgsql immutable
as $$
declare
  s text;
  rest text;
begin
  s := translate(coalesce(p_raw, ''),
                 '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
                 '01234567890123456789');
  s := regexp_replace(s, '[^0-9]', '', 'g');
  if s = '' then return ''; end if;

  if left(s, 2) = '00' then s := substr(s, 3); end if;
  if left(s, 2) = '20' and length(s) >= 11 then return s; end if;

  if left(s, 1) = '0' then
    rest := substr(s, 2);
    if length(rest) = 10 and left(rest, 1) = '1' then return '20' || rest; end if;
    if length(rest) = 9 and left(rest, 1) in ('2', '3') then return '20' || rest; end if;
    return '';
  elsif length(s) = 10 and left(s, 1) = '1' then
    return '20' || s;
  elsif length(s) = 9 and left(s, 1) = '2' then
    return '20' || s;
  end if;

  if length(s) between 11 and 15 then return s; end if;
  return '';
end;
$$;

-- أي حساب جديد يتعمل من غير رقم واتساب صريح (زي الموافقة على طلب
-- اشتراك قديم) ياخد رقم phone تلقائيًا — نفس اللي في ملف الواتساب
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
-- 1) نوع الطالب
--    center  = سنتر (بيحضر في السنتر)
--    platform = منصة (بيذاكر أونلاين)
--    فاضي = طالب قديم اتضاف قبل الخاصية دي — المدرس بيحدده
--           من صفحة الطالب في أي وقت. مفيش تخمين لصف حد.
-- ---------------------------------------------------------
alter table public.students add column if not exists student_type text;

comment on column public.students.student_type is
  'نوع الطالب: center (سنتر) أو platform (منصة). فاضي = لسه متحددش.';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'students_student_type_chk') then
    alter table public.students
      add constraint students_student_type_chk
      check (student_type is null or student_type in ('center', 'platform'));
  end if;
end $$;

create index if not exists idx_students_type on public.students (student_type);

-- ---------------------------------------------------------
-- 2) استمارة الاشتراك: رقم ولي الأمر ونوع الطالب
--    (الاتنين بيتحفظوا مع الطلب لحد ما المدرس يفعّله)
-- ---------------------------------------------------------
alter table public.subscription_requests add column if not exists parent_phone text;
alter table public.subscription_requests add column if not exists student_type text;

comment on column public.subscription_requests.parent_phone is
  'رقم واتساب ولي الأمر اللي اتكتب في الاستمارة (201012345678)';
comment on column public.subscription_requests.student_type is
  'نوع الطالب اللي اختاره في الاستمارة: center أو platform';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'subscription_requests_type_chk') then
    alter table public.subscription_requests
      add constraint subscription_requests_type_chk
      check (student_type is null or student_type in ('center', 'platform'));
  end if;
end $$;

-- ---------------------------------------------------------
-- 3) تقديم الطلب — بياخد الرقم والنوع
--    الباراميترين الجداد ليهم default، فالنسخة القديمة من
--    الموقع لو لسه مفتوحة عند حد مش هتتكسر.
-- ---------------------------------------------------------
drop function if exists public.submit_request(text, uuid, text, text, text, text);

create or replace function public.submit_request(
  p_full_name    text,
  p_grade_id     uuid,
  p_phone        text,
  p_method       text default 'vodafone',
  p_reference    text default null,
  p_proof_path   text default null,
  p_parent_phone text default null,
  p_student_type text default null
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

  insert into public.subscription_requests
    (student_id, full_name, grade_id, phone, method, reference, proof_path, parent_phone, student_type)
  values
    (v_student, trim(p_full_name), p_grade_id, p_phone, coalesce(p_method,'vodafone'), p_reference, p_proof_path,
     nullif(public.wa_norm(p_parent_phone), ''),
     case when p_student_type in ('center','platform') then p_student_type else null end)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'request_id', v_id);
end;
$$;

grant execute on function public.submit_request(text, uuid, text, text, text, text, text, text) to anon, authenticated;

-- ---------------------------------------------------------
-- 4) تعديل بيانات الطالب — بقى بياخد نوع الطالب كمان
--    أي باراميتر = null معناه «سيبه زي ما هو»،
--    والنص الفاضي معناه «امسحه» (النوع بيرجع «غير محدد»).
-- ---------------------------------------------------------
drop function if exists public.teacher_update_student(uuid, text, uuid, text, text, text, text);

create or replace function public.teacher_update_student(
  p_student_id       uuid,
  p_full_name        text default null,
  p_grade_id         uuid default null,
  p_parent_name      text default null,
  p_parent_whatsapp  text default null,
  p_student_whatsapp text default null,
  p_phone            text default null,
  p_student_type     text default null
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
    student_type     = case when p_student_type is null then student_type
                            when p_student_type in ('center','platform') then p_student_type
                            else null end,
    phone            = coalesce(nullif(public.wa_norm(p_phone), ''),
                                nullif(public.wa_norm(p_parent_whatsapp), ''),
                                phone)
  where id = p_student_id
  returning * into v_st;

  return jsonb_build_object('ok', true, 'student_id', v_st.id,
                            'parent_whatsapp', v_st.parent_whatsapp,
                            'student_whatsapp', v_st.student_whatsapp,
                            'student_type', v_st.student_type);
end;
$$;

grant execute on function public.teacher_update_student(uuid, text, uuid, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------
-- 5) الموافقة على طلب اشتراك
--    بقت بتنقل رقم ولي الأمر والنوع من الطلب للطالب الجديد،
--    ولو الطالب موجود أصلًا (تجديد) بتكمّل النوع لو كان فاضي.
-- ---------------------------------------------------------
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
  v_pp    text;
  i       int := 0;
begin
  if not public.is_teacher() then raise exception 'غير مسموح'; end if;

  select * into v_req from public.subscription_requests where id = p_request_id;
  if v_req.id is null then raise exception 'الطلب مش موجود'; end if;

  v_pp := nullif(public.wa_norm(v_req.parent_phone), '');

  if v_req.student_id is not null then
    update public.students
       set kind = 'paid',
           expires_at = greatest(coalesce(expires_at, now()), now()) + (greatest(coalesce(p_days, 30), 1) || ' days')::interval,
           is_active = true,
           student_type    = coalesce(student_type, v_req.student_type),
           parent_whatsapp = coalesce(parent_whatsapp, v_pp)
     where id = v_req.student_id
     returning * into v_st;

    update public.subscription_requests set status = 'approved', reviewed_at = now() where id = p_request_id;

    return jsonb_build_object('ok', true, 'existing', true, 'student_id', v_st.id,
      'code', v_st.code, 'expires_at', v_st.expires_at,
      'parent_whatsapp', v_st.parent_whatsapp, 'student_type', v_st.student_type);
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

  /* رقم ولي الأمر من الاستمارة، ورقم واتساب الطالب من موبايل الطالب
     (بنحطه بس لو الاستمارة الجديدة هي اللي كتبت رقم ولي الأمر،
     عشان الطلبات القديمة اللي رقمها مش واضح تفضل زي ما هي) */
  insert into public.students
    (full_name, grade_id, code, pin_hash, parent_code, parent_name, phone,
     parent_whatsapp, student_whatsapp, student_type, kind, expires_at)
  values
    (v_req.full_name, v_req.grade_id, v_code, crypt(v_pin, gen_salt('bf')), v_pcode, null, v_req.phone,
     v_pp,
     case when v_pp is not null then nullif(public.wa_norm(v_req.phone), '') else null end,
     v_req.student_type, 'paid',
     now() + (greatest(coalesce(p_days, 30), 1) || ' days')::interval)
  returning id into v_id;

  update public.subscription_requests set status = 'approved', reviewed_at = now(), student_id = v_id where id = p_request_id;

  return jsonb_build_object('ok', true, 'existing', false, 'student_id', v_id, 'code', v_code,
    'pin', v_pin, 'parent_code', v_pcode,
    'expires_at', (select expires_at from public.students where id = v_id),
    'parent_whatsapp', (select parent_whatsapp from public.students where id = v_id),
    'student_type', (select student_type from public.students where id = v_id));
end;
$$;

grant execute on function public.teacher_approve_request(uuid, int) to authenticated;

-- ---------------------------------------------------------
-- 6) تأكيد سريع — لازم يطلع صف واحد بالعدادات
--    (الطلبة القدام student_type فاضي = «غير محدد»، وده متوقع)
-- ---------------------------------------------------------
select coalesce(student_type, '(غير محدد)') as student_type, count(*) as students
  from public.students
 group by 1
 order by 1;

select count(*) as requests_total,
       count(parent_phone) as requests_with_parent_phone,
       count(student_type) as requests_with_type
  from public.subscription_requests;
