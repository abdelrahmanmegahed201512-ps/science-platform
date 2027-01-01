-- =========================================================
--  غرف المحادثة — غرفة لكل صف
--  -----------------------------------------------------
--  الطريقة: Supabase ← SQL Editor ← New query ← الصق الملف كله ← Run.
--  الملف آمن لو شغلته أكتر من مرة: بيضيف الناقص بس،
--  وبيعيد بناء الدوال والسياسات من غير ما يمسح أي رسالة.
--
--  اللي بيعمله:
--   1) إعدادات الغرف في site_settings (الحد اليومي + فتح/قفل الغرف).
--   2) جدول الرسائل grade_messages وجدول «آخر قراءة» chat_reads.
--   3) سياسات RLS: الطالب يشوف ويبعت في صفه هو بس، المدرس الكل.
--      الإرسال من الطالب بيمشي على دالة واحدة هي اللي بتحسب الحد اليومي،
--      فمفيش طريقة يبعت بيها لحد تاني ولا يتخطى الحد.
--   4) تشغيل Realtime على جدول الرسائل.
-- =========================================================

-- ---------------------------------------------------------
-- 1) إعدادات الغرف
-- ---------------------------------------------------------
alter table public.site_settings add column if not exists chat_daily_limit int  not null default 40;
alter table public.site_settings add column if not exists chat_enabled     boolean not null default true;

-- حد منطقي: لو الرقم اتحط صفر أو سالب بالغلط، نرجّعه للافتراضي
update public.site_settings
   set chat_daily_limit = 40
 where chat_daily_limit is null or chat_daily_limit < 1 or chat_daily_limit > 500;

insert into public.site_settings (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------
-- 2) الجداول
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
-- 3) دوال مساعدة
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
-- 4) إرسال رسالة (الطريق الوحيد للكتابة)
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
-- 5) «شفت الغرفة» — بتحدّد عدّاد الجديد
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
-- 6) نظرة المدرس على كل الغرف (آخر رسالة + عدد الجديد)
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
-- 7) الصلاحيات (RLS)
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
-- 8) التحديث اللحظي (Realtime)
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
-- 9) الافتراضي المقترح
-- ---------------------------------------------------------
-- chat_daily_limit = 40 رسالة في اليوم لكل طالب
-- chat_enabled     = true
-- بيتغيّروا من: لوحة التحكم ← إعدادات الصفحة ← غرف المحادثة
