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
