-- =========================================================
--  ترقية: مساعد الذكاء الاصطناعي (امتحانات · مذكرات · شهادة · سؤال الطالب)
--  -----------------------------------------------------
--  الصق الملف في Supabase ← SQL Editor واضغط Run.
--  آمن لو شغّلته أكتر من مرة: بيعمل الجداول لو مش موجودة،
--  وبينشئ الدوال من جديد، ومبيمسحش أي بيانات.
--
--  ملاحظة: المفتاح نفسه مكانه الأفضل في «أسرار دالة الحافة»
--  (Edge Function secrets) باسم GEMINI_API_KEY. الجدول ده بديل
--  بسيط لو حبيت تلزق المفتاح من صفحة الإعدادات بدل لوحة Supabase.
-- =========================================================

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
