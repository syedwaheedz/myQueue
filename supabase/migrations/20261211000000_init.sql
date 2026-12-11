-- myQueue database: places (clinic, lab, restaurant...) with one or more queues (sections).
-- Apply with `npx supabase db push`, or paste into the Supabase SQL editor and run.
--
-- Rules this file enforces:
-- * Anyone can read a queue's live counter and token numbers, never names, phones or IPs.
-- * Only a place's signed-in staff can read tokens or move the queue; only owners change settings.
-- * Self-join (scan to join) is limited per device, per network address and per day.
-- * Personal details are wiped after the day ends (purge_old_data, run nightly by pg_cron).

create extension if not exists pgcrypto;

-- Tables -------------------------------------------------------------------

create table public.places (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]{3,40}$'),
  name text not null check (length(name) between 2 and 80),
  address text check (length(address) <= 160),
  logo_path text check (length(logo_path) <= 200),   -- path in the public "logos" storage bucket
  created_at timestamptz not null default now()
);

create table public.queues (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places(id) on delete cascade,
  code text not null check (code ~ '^[a-z0-9-]{1,30}$'),    -- used in links: /q/<place>/<code>
  name text not null check (length(name) between 1 and 60), -- "General", "Men's section", "Dr. Rao"
  avg_minutes int not null default 8 check (avg_minutes between 1 and 120),
  self_join boolean not null default true,
  daily_limit int check (daily_limit between 1 and 9999),
  active boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now(),
  unique (place_id, code)
);
create index on public.queues (place_id);

create table public.staff (
  place_id uuid not null references public.places(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'desk' check (role in ('owner','desk')),
  created_at timestamptz not null default now(),
  primary key (place_id, user_id)
);
create index on public.staff (user_id);

-- Live counter, one row per queue. Realtime listens to this table.
create table public.queue_state (
  queue_id uuid primary key references public.queues(id) on delete cascade,
  day date not null default (now() at time zone 'Asia/Kolkata')::date,
  current_number int not null default 0,
  last_issued int not null default 0,
  paused boolean not null default false,
  notice text not null default '' check (length(notice) <= 140),
  avg_seconds int,
  updated_at timestamptz not null default now()
);

create table public.tokens (
  id bigint generated always as identity primary key,
  queue_id uuid not null references public.queues(id) on delete cascade,
  day date not null,
  number int not null,
  patient_name text check (length(patient_name) <= 60),
  phone text check (phone ~ '^[0-9+]{0,16}$'),
  status text not null default 'waiting' check (status in ('waiting','serving','done','skipped','cancelled')),
  source text not null default 'desk' check (source in ('desk','self')),
  join_key uuid unique default gen_random_uuid(), -- lets a self-joined person leave the queue
  device_id text check (length(device_id) <= 64),
  client_ip text check (length(client_ip) <= 64),
  created_at timestamptz not null default now(),
  called_at timestamptz,
  done_at timestamptz,
  unique (queue_id, day, number)
);
create index on public.tokens (queue_id, day, status);

create table public.push_subscriptions (
  id bigint generated always as identity primary key,
  queue_id uuid not null references public.queues(id) on delete cascade,
  day date not null,
  number int not null,
  kind text not null check (kind in ('expo','web')),
  expo_token text check (expo_token ~ '^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]{10,}\]$'),
  web_endpoint text check (web_endpoint ~ '^https://[^[:space:]]+$' and length(web_endpoint) <= 1000),
  web_p256dh text check (length(web_p256dh) between 20 and 200),
  web_auth text check (length(web_auth) between 8 and 64),
  notified_near boolean not null default false,
  notified_turn boolean not null default false,
  created_at timestamptz not null default now(),
  check ((kind = 'expo' and expo_token is not null) or (kind = 'web' and web_endpoint is not null and web_p256dh is not null and web_auth is not null))
);
create unique index on public.push_subscriptions (queue_id, day, number, coalesce(expo_token, web_endpoint));

-- Public view: numbers and statuses only. Runs with the owner's rights, so it skips tokens' RLS.
create view public.public_tokens as
  select t.queue_id, t.day, t.number, t.status
  from public.tokens t
  join public.queue_state q on q.queue_id = t.queue_id and q.day = t.day;

alter table public.places enable row level security;
alter table public.queues enable row level security;
alter table public.staff enable row level security;
alter table public.queue_state enable row level security;
alter table public.tokens enable row level security;
alter table public.push_subscriptions enable row level security; -- no policies: only functions touch it

-- Membership helpers ---------------------------------------------------------

create function public.is_staff(p_place uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where place_id = p_place and user_id = auth.uid());
$$;

create function public.is_owner(p_place uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where place_id = p_place and user_id = auth.uid() and role = 'owner');
$$;

create function public._place_of(p_queue uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select place_id from public.queues where id = p_queue;
$$;

create policy places_read on public.places for select using (true);
create policy queues_read on public.queues for select using (active or public.is_staff(place_id));
create policy state_read on public.queue_state for select using (true);
create policy staff_read on public.staff for select using (user_id = auth.uid() or public.is_owner(place_id));
create policy tokens_staff_read on public.tokens for select using (public.is_staff(public._place_of(queue_id)));

revoke all on all tables in schema public from anon, authenticated;
grant select on public.places, public.queues, public.queue_state, public.public_tokens to anon, authenticated;
grant select on public.staff to authenticated;
grant select (id, queue_id, day, number, patient_name, phone, status, source, created_at, called_at, done_at)
  on public.tokens to authenticated;

create function public._require_staff(p_queue uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff(public._place_of(p_queue)) then
    raise exception 'Not staff for this queue' using errcode = '42501';
  end if;
end $$;

create function public._require_owner(p_place uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_owner(p_place) then
    raise exception 'Only an owner can do this' using errcode = '42501';
  end if;
end $$;

create function public._india_today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- Makes sure today's row exists and is locked; a new day clears the counter by itself
create function public._today_state(p_queue uuid) returns public.queue_state
language plpgsql security definer set search_path = public as $$
declare s public.queue_state; today date := public._india_today();
begin
  insert into public.queue_state (queue_id, day) values (p_queue, today) on conflict (queue_id) do nothing;
  select * into s from public.queue_state where queue_id = p_queue for update;
  if s.day <> today then
    update public.queue_state
      set day = today, current_number = 0, last_issued = 0, paused = false, notice = '', avg_seconds = null, updated_at = now()
      where queue_id = p_queue returning * into s;
  end if;
  return s;
end $$;

-- Adds the next token number to a queue (shared by staff issue and self-join)
create function public._new_token(p_queue uuid, p_name text, p_phone text, p_source text, p_device text, p_ip text)
returns public.tokens language plpgsql security definer set search_path = public as $$
declare s public.queue_state; t public.tokens;
begin
  s := public._today_state(p_queue);
  insert into public.tokens (queue_id, day, number, patient_name, phone, source, device_id, client_ip)
    values (p_queue, s.day, s.last_issued + 1, nullif(left(trim(p_name), 60), ''),
            nullif(left(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), 16), ''), p_source, p_device, p_ip)
    returning * into t;
  update public.queue_state set last_issued = t.number, updated_at = now() where queue_id = p_queue;
  return t;
end $$;

-- Staff actions ---------------------------------------------------------------

create function public.start_day(p_queue uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s public.queue_state;
begin
  perform public._require_staff(p_queue);
  s := public._today_state(p_queue);
  delete from public.push_subscriptions where queue_id = p_queue and day = s.day;
  delete from public.tokens where queue_id = p_queue and day = s.day;
  update public.queue_state set current_number = 0, last_issued = 0, paused = false, notice = '', avg_seconds = null, updated_at = now()
    where queue_id = p_queue;
end $$;

create function public.issue_token(p_queue uuid, p_name text default null, p_phone text default null)
returns int language plpgsql security definer set search_path = public as $$
begin
  perform public._require_staff(p_queue);
  return (public._new_token(p_queue, p_name, p_phone, 'desk', null, null)).number;
end $$;

create function public.call_next(p_queue uuid, p_skip boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare s public.queue_state; n int; prev_called timestamptz; gap int;
begin
  perform public._require_staff(p_queue);
  s := public._today_state(p_queue);
  select called_at into prev_called from public.tokens where queue_id = p_queue and day = s.day and status = 'serving';
  update public.tokens set status = case when p_skip then 'skipped' else 'done' end, done_at = now()
    where queue_id = p_queue and day = s.day and status = 'serving';
  select number into n from public.tokens
    where queue_id = p_queue and day = s.day and status = 'waiting' order by number limit 1;
  if n is null then
    update public.queue_state set updated_at = now() where queue_id = p_queue;
    return null;
  end if;
  update public.tokens set status = 'serving', called_at = now() where queue_id = p_queue and day = s.day and number = n;
  -- Moving average of time per person, ignoring gaps under 30 s (mis-taps) or over 60 min (breaks)
  if prev_called is not null and not p_skip then
    gap := extract(epoch from now() - prev_called)::int;
    if gap between 30 and 3600 then
      s.avg_seconds := coalesce(round(s.avg_seconds * 0.7 + gap * 0.3)::int, gap);
    end if;
  end if;
  update public.queue_state set current_number = n, avg_seconds = s.avg_seconds, updated_at = now() where queue_id = p_queue;
  return n;
end $$;

create function public.recall_token(p_queue uuid, p_number int) returns void
language plpgsql security definer set search_path = public as $$
declare s public.queue_state;
begin
  perform public._require_staff(p_queue);
  s := public._today_state(p_queue);
  update public.tokens set status = 'waiting', done_at = null
    where queue_id = p_queue and day = s.day and number = p_number and status = 'skipped';
  update public.queue_state set updated_at = now() where queue_id = p_queue;
end $$;

create function public.set_pause(p_queue uuid, p_paused boolean, p_notice text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_staff(p_queue);
  perform public._today_state(p_queue);
  update public.queue_state set paused = p_paused, notice = case when p_paused then left(coalesce(p_notice, ''), 140) else '' end, updated_at = now()
    where queue_id = p_queue;
end $$;

-- Scan to join (no sign-in) ------------------------------------------------------

-- Supabase passes the caller's address in the request headers; empty when called elsewhere.
create function public._client_ip() returns text
language sql stable as $$
  select nullif(left(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1), 64), '')
$$;

create function public.join_queue(p_queue uuid, p_name text, p_phone text default null, p_device text default null)
returns json language plpgsql security definer set search_path = public as $$
declare q public.queues; s public.queue_state; t public.tokens; ip text := public._client_ip(); n int;
begin
  select * into q from public.queues where id = p_queue;
  if q.id is null or not q.active then raise exception 'This queue is not open' using errcode = 'P0001'; end if;
  if not q.self_join then raise exception 'Please ask at the desk for a token' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Please enter your name' using errcode = 'P0001'; end if;
  if p_device is not null and p_device !~ '^[A-Za-z0-9-]{8,64}$' then raise exception 'Bad device id' using errcode = 'P0001'; end if;
  s := public._today_state(p_queue); -- also serialises joins on this queue
  if s.paused then raise exception 'The queue is paused right now' using errcode = 'P0001'; end if;
  -- One open token per device per queue: joining again returns the same token
  if p_device is not null then
    select * into t from public.tokens
      where queue_id = p_queue and day = s.day and device_id = p_device and status in ('waiting','serving')
      order by number limit 1;
    if t.id is not null then return json_build_object('number', t.number, 'key', t.join_key, 'existing', true); end if;
  end if;
  if q.daily_limit is not null and s.last_issued >= q.daily_limit then
    raise exception 'Today''s tokens are all taken' using errcode = 'P0001';
  end if;
  if ip is not null then
    select count(*) into n from public.tokens where queue_id = p_queue and day = s.day and client_ip = ip and created_at > now() - interval '1 hour';
    if n >= 10 then raise exception 'Too many tokens from this network. Please ask at the desk.' using errcode = 'P0001'; end if;
  end if;
  t := public._new_token(p_queue, p_name, p_phone, 'self', p_device, ip);
  return json_build_object('number', t.number, 'key', t.join_key, 'existing', false);
end $$;

-- A self-joined person gives up their place
create function public.leave_queue(p_key uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare t public.tokens;
begin
  update public.tokens set status = 'cancelled', done_at = now()
    where join_key = p_key and status = 'waiting' and day = public._india_today() returning * into t;
  if t.id is null then return false; end if;
  update public.queue_state set updated_at = now() where queue_id = t.queue_id;
  return true;
end $$;

-- Alerts: a phone (app) or browser asks to be told when its turn is near ----------

create function public.subscribe_push(p_queue uuid, p_number int, p_expo_token text default null,
  p_web_endpoint text default null, p_web_p256dh text default null, p_web_auth text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare s public.queue_state; n int;
begin
  select * into s from public.queue_state where queue_id = p_queue;
  if s.queue_id is null or s.day <> public._india_today() or not exists (
    select 1 from public.tokens where queue_id = p_queue and day = s.day and number = p_number and status in ('waiting','serving')) then
    return false;
  end if;
  select count(*) into n from public.push_subscriptions where queue_id = p_queue and day = s.day and number = p_number;
  if n >= 5 then return false; end if;
  insert into public.push_subscriptions (queue_id, day, number, kind, expo_token, web_endpoint, web_p256dh, web_auth)
    values (p_queue, s.day, p_number, case when p_expo_token is not null then 'expo' else 'web' end,
            p_expo_token, p_web_endpoint, p_web_p256dh, p_web_auth)
    on conflict do nothing;
  return true;
end $$;

-- Setup and settings (owners) --------------------------------------------------

-- Any signed-in user can create a place; they become its owner and it gets one queue
create function public.create_place(p_slug text, p_name text, p_address text default null,
  p_queue_name text default 'General', p_avg_minutes int default 8)
returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid; qid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if (select count(*) from public.staff where user_id = auth.uid() and role = 'owner') >= 20 then
    raise exception 'You already own 20 places' using errcode = 'P0001';
  end if;
  insert into public.places (slug, name, address) values (lower(trim(p_slug)), trim(p_name), nullif(trim(p_address), ''))
    returning id into pid;
  insert into public.staff (place_id, user_id, role) values (pid, auth.uid(), 'owner');
  insert into public.queues (place_id, code, name, avg_minutes) values (pid, 'main', coalesce(nullif(trim(p_queue_name), ''), 'General'), p_avg_minutes)
    returning id into qid;
  insert into public.queue_state (queue_id) values (qid);
  return pid;
end $$;

create function public.update_place(p_place uuid, p_name text, p_address text, p_logo_path text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_owner(p_place);
  if p_logo_path is not null and p_logo_path !~ ('^' || p_place::text || '/[A-Za-z0-9._-]{1,80}$') then
    raise exception 'Bad logo path' using errcode = 'P0001';
  end if;
  update public.places set name = trim(p_name), address = nullif(trim(p_address), ''),
    logo_path = coalesce(p_logo_path, logo_path) where id = p_place;
end $$;

create function public.save_queue(p_place uuid, p_queue uuid, p_code text, p_name text, p_avg_minutes int,
  p_self_join boolean, p_daily_limit int, p_active boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare qid uuid := p_queue;
begin
  perform public._require_owner(p_place);
  if qid is null then
    if (select count(*) from public.queues where place_id = p_place) >= 12 then
      raise exception 'A place can have up to 12 queues' using errcode = 'P0001';
    end if;
    insert into public.queues (place_id, code, name, avg_minutes, self_join, daily_limit, active, position)
      values (p_place, lower(trim(p_code)), trim(p_name), p_avg_minutes, p_self_join, p_daily_limit, p_active,
              (select coalesce(max(position), 0) + 1 from public.queues where place_id = p_place))
      returning id into qid;
    insert into public.queue_state (queue_id) values (qid);
  else
    update public.queues set name = trim(p_name), avg_minutes = p_avg_minutes, self_join = p_self_join,
      daily_limit = p_daily_limit, active = p_active
      where id = qid and place_id = p_place;
    if not found then raise exception 'Queue not found' using errcode = 'P0001'; end if;
  end if;
  return qid;
end $$;

-- Owners add staff by the email they signed in with (they must sign in once first)
create function public.add_staff_by_email(p_place uuid, p_email text, p_role text default 'desk')
returns boolean language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  perform public._require_owner(p_place);
  if p_role not in ('owner','desk') then raise exception 'Bad role' using errcode = 'P0001'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then return false; end if;
  insert into public.staff (place_id, user_id, role) values (p_place, uid, p_role)
    on conflict (place_id, user_id) do update set role = excluded.role;
  return true;
end $$;

create function public.list_staff(p_place uuid)
returns table (user_id uuid, email text, role text) language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_owner(p_place);
  return query select s.user_id, u.email::text, s.role from public.staff s join auth.users u on u.id = s.user_id
    where s.place_id = p_place order by s.role desc, u.email;
end $$;

create function public.remove_staff(p_place uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_owner(p_place);
  if (select role from public.staff where place_id = p_place and user_id = p_user) = 'owner'
     and (select count(*) from public.staff where place_id = p_place and role = 'owner') = 1 then
    raise exception 'A place needs at least one owner' using errcode = 'P0001';
  end if;
  delete from public.staff where place_id = p_place and user_id = p_user;
end $$;

-- Daily counts for the last N days (owners and staff)
create function public.place_stats(p_place uuid, p_days int default 14)
returns table (day date, queue_name text, issued int, served int, skipped int, self_joined int, avg_wait_minutes numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff(p_place) then raise exception 'Not staff for this place' using errcode = '42501'; end if;
  return query
    select t.day, q.name, count(*)::int,
      count(*) filter (where t.status in ('done','serving'))::int,
      count(*) filter (where t.status = 'skipped')::int,
      count(*) filter (where t.source = 'self')::int,
      round(avg(extract(epoch from t.called_at - t.created_at) / 60) filter (where t.called_at is not null)::numeric, 1)
    from public.tokens t join public.queues q on q.id = t.queue_id
    where q.place_id = p_place and t.day > public._india_today() - least(greatest(p_days, 1), 90)
    group by t.day, q.name, q.position order by t.day desc, q.position;
end $$;

-- Deletes the signed-in user's account (required by the app stores).
-- Places where they are the only owner are deleted with all their data.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  delete from public.places p where exists (select 1 from public.staff s where s.place_id = p.id and s.user_id = uid and s.role = 'owner')
    and not exists (select 1 from public.staff s where s.place_id = p.id and s.role = 'owner' and s.user_id <> uid);
  delete from public.staff where user_id = uid;
  delete from auth.users where id = uid;
end $$;

-- Data retention -------------------------------------------------------------------

-- Wipes names, phones, devices and addresses once the day is over, drops alerts,
-- and keeps only anonymous counts for 90 days. Scheduled nightly below.
create function public.purge_old_data() returns void
language sql security definer set search_path = public as $$
  update public.tokens set patient_name = null, phone = null, device_id = null, client_ip = null, join_key = null
    where day < public._india_today() and (patient_name is not null or phone is not null or device_id is not null or client_ip is not null or join_key is not null);
  delete from public.push_subscriptions where day < public._india_today();
  delete from public.tokens where day < public._india_today() - 90;
$$;

-- Permissions on functions ------------------------------------------------------------

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.is_staff(uuid), public.is_owner(uuid), public._place_of(uuid) to anon, authenticated;
grant execute on function
  public.start_day(uuid), public.issue_token(uuid, text, text), public.call_next(uuid, boolean),
  public.recall_token(uuid, int), public.set_pause(uuid, boolean, text),
  public.create_place(text, text, text, text, int), public.update_place(uuid, text, text, text),
  public.save_queue(uuid, uuid, text, text, int, boolean, int, boolean),
  public.add_staff_by_email(uuid, text, text), public.list_staff(uuid), public.remove_staff(uuid, uuid),
  public.place_stats(uuid, int), public.delete_my_account()
  to authenticated;
grant execute on function public.join_queue(uuid, text, text, text), public.leave_queue(uuid),
  public.subscribe_push(uuid, int, text, text, text, text) to anon, authenticated;

-- Realtime: live pages listen to queue_state ------------------------------------------

do $$ begin
  alter publication supabase_realtime add table public.queue_state;
exception when others then raise notice 'Realtime publication not changed: %', sqlerrm; end $$;

-- Nightly cleanup at 02:00 India time (20:30 UTC), when pg_cron is available ----------

do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('myqueue-purge', '30 20 * * *', 'select public.purge_old_data()');
exception when others then raise notice 'pg_cron not set up (%). Enable it under Database > Extensions, then run: select cron.schedule(''myqueue-purge'', ''30 20 * * *'', ''select public.purge_old_data()'');', sqlerrm; end $$;

-- Logos: public bucket; only a place's owners can add or replace files in "<place id>/" ---

do $$ begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('logos', 'logos', true, 524288, array['image/png','image/jpeg','image/webp'])
    on conflict (id) do nothing;
  execute $p$ create policy logos_owner_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'logos' and public.is_owner(((storage.foldername(name))[1])::uuid)) $p$;
  execute $p$ create policy logos_owner_update on storage.objects for update to authenticated
    using (bucket_id = 'logos' and public.is_owner(((storage.foldername(name))[1])::uuid)) $p$;
  execute $p$ create policy logos_owner_delete on storage.objects for delete to authenticated
    using (bucket_id = 'logos' and public.is_owner(((storage.foldername(name))[1])::uuid)) $p$;
exception when others then raise notice 'Logo storage not set up: %', sqlerrm; end $$;
