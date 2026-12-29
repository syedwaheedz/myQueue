-- myQueue: a QR code that changes every day, home bookings over WhatsApp, and a
-- confirm-or-lose-your-turn alert before each person's turn.
--
-- * Daily QR: each place has a secret. Today's join code is worked out from it and the date,
--   so a QR printed or photographed yesterday no longer lets anyone join. Staff see the code;
--   the display board gets it with its own board key; nobody else can read it.
-- * Home bookings: the WhatsApp bot (Edge Function "whatsapp") books with the service role.
--   Those tokens have source 'remote'. Staff can also add one for a phone call. Everyone is
--   called in token order, whichever way they got their token.
-- * Confirm alerts: when a person with alerts on is `confirm_ahead` places away, they are asked
--   to confirm they are coming. No answer after `confirm_minutes`: one reminder. Still no answer
--   after another `confirm_minutes`: the token lapses (status 'lapsed') and is no longer called.
--   Tokens with no way to be alerted (desk tokens without alerts) are never asked or lapsed.

-- Settings ---------------------------------------------------------------------------

alter table public.queues
  add column daily_qr boolean not null default true,
  add column remote_booking boolean not null default false,
  add column remote_limit int check (remote_limit between 1 and 9999),
  add column confirm_ahead int not null default 3 check (confirm_ahead between 0 and 20), -- 0 turns confirm alerts off
  add column confirm_minutes int not null default 5 check (confirm_minutes between 1 and 60);

alter table public.tokens drop constraint tokens_source_check;
alter table public.tokens add constraint tokens_source_check check (source in ('desk','self','remote'));
alter table public.tokens drop constraint tokens_status_check;
alter table public.tokens add constraint tokens_status_check check (status in ('waiting','serving','done','skipped','cancelled','lapsed'));
alter table public.tokens
  add column asked_at timestamptz,      -- "please confirm" sent
  add column reminded_at timestamptz,   -- reminder sent
  add column confirmed_at timestamptz;  -- the person said they are coming
grant select (asked_at, reminded_at, confirmed_at) on public.tokens to authenticated;

-- WhatsApp alerts sit beside app and browser alerts
alter table public.push_subscriptions drop constraint push_subscriptions_kind_check;
alter table public.push_subscriptions drop constraint push_subscriptions_check;
alter table public.push_subscriptions
  add column wa_to text check (wa_to ~ '^[0-9]{8,15}$'),
  add column wa_from text check (wa_from ~ '^[0-9]{5,20}$'),
  add column sent_ask boolean not null default false,
  add column sent_remind boolean not null default false,
  add column sent_lapsed boolean not null default false,
  add constraint push_subscriptions_kind_check check (kind in ('expo','web','wa')),
  add constraint push_subscriptions_check check (
    (kind = 'expo' and expo_token is not null)
    or (kind = 'web' and web_endpoint is not null and web_p256dh is not null and web_auth is not null)
    or (kind = 'wa' and wa_to is not null and wa_from is not null));
drop index public.push_subscriptions_queue_id_day_number_coalesce_idx;
create unique index push_subscriptions_target on public.push_subscriptions (queue_id, day, number, coalesce(expo_token, web_endpoint, wa_to));

-- The public view also says which tokens are home bookings and where each stands on confirming
create or replace view public.public_tokens as
  select t.queue_id, t.day, t.number, t.status, (t.source = 'remote') as remote,
    case when t.confirmed_at is not null then 'confirmed' when t.reminded_at is not null then 'reminded'
         when t.asked_at is not null then 'asked' end as confirm
  from public.tokens t
  join public.queue_state q on q.queue_id = t.queue_id and q.day = t.day;

-- Secrets: no policies, so only the functions below can read them ----------------------

create table public.place_secrets (
  place_id uuid primary key references public.places(id) on delete cascade,
  qr_secret text not null default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  board_key text not null default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  updated_at timestamptz not null default now()
);

-- WhatsApp conversations in progress, and message ids already handled (Meta can resend)
create table public.wa_sessions (
  wa_id text primary key check (wa_id ~ '^[0-9]{8,15}$'),
  place_id uuid references public.places(id) on delete cascade,
  queue_id uuid references public.queues(id) on delete cascade,
  step text not null default 'start' check (step in ('start','queue','name','confirm')),
  patient_name text check (length(patient_name) <= 60),
  updated_at timestamptz not null default now()
);
create table public.wa_seen (
  message_id text primary key check (length(message_id) <= 200),
  at timestamptz not null default now()
);

alter table public.place_secrets enable row level security;
alter table public.wa_sessions enable row level security;
alter table public.wa_seen enable row level security;
revoke all on public.place_secrets, public.wa_sessions, public.wa_seen from anon, authenticated;

-- Daily code ---------------------------------------------------------------------------

create function public._place_secret(p_place uuid) returns public.place_secrets
language plpgsql security definer set search_path = public as $$
declare s public.place_secrets;
begin
  insert into public.place_secrets (place_id) values (p_place) on conflict (place_id) do nothing;
  select * into s from public.place_secrets where place_id = p_place;
  return s;
end $$;

-- 10 characters, the same all day for one place, different every day
create function public._day_code(p_place uuid, p_day date) returns text
language sql security definer set search_path = public as $$
  select substr(encode(sha256(convert_to((public._place_secret(p_place)).qr_secret || ':' || p_day::text, 'UTF8')), 'hex'), 1, 10)
$$;

create function public.today_join_code(p_place uuid) returns json
language plpgsql security definer set search_path = public as $$
declare d date := public._india_today();
begin
  if not public.is_staff(p_place) then raise exception 'Not staff for this place' using errcode = '42501'; end if;
  return json_build_object('code', public._day_code(p_place, d), 'day', d);
end $$;

-- If today's QR was shared where it should not be: make a new one. Printed copies stop working.
create function public.new_join_code(p_place uuid) returns json
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff(p_place) then raise exception 'Not staff for this place' using errcode = '42501'; end if;
  perform public._place_secret(p_place);
  update public.place_secrets
    set qr_secret = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), updated_at = now()
    where place_id = p_place;
  return public.today_join_code(p_place);
end $$;

-- The display board opens with ?b=<board key> and reads today's code with it
create function public.board_key(p_place uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff(p_place) then raise exception 'Not staff for this place' using errcode = '42501'; end if;
  return (public._place_secret(p_place)).board_key;
end $$;

create function public.reset_board_key(p_place uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_owner(p_place);
  perform public._place_secret(p_place);
  update public.place_secrets
    set board_key = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), updated_at = now()
    where place_id = p_place;
  return (select board_key from public.place_secrets where place_id = p_place);
end $$;

create function public.board_code(p_slug text, p_key text) returns json
language plpgsql security definer set search_path = public as $$
declare pid uuid; d date := public._india_today();
begin
  select id into pid from public.places where slug = lower(p_slug);
  if pid is null or p_key is null or length(p_key) < 32 or (public._place_secret(pid)).board_key <> p_key then
    return null;
  end if;
  return json_build_object('code', public._day_code(pid, d), 'day', d);
end $$;

-- Owner settings for the new features
create function public.set_queue_options(p_queue uuid, p_daily_qr boolean, p_remote_booking boolean,
  p_remote_limit int, p_confirm_ahead int, p_confirm_minutes int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_owner(public._place_of(p_queue));
  update public.queues set daily_qr = p_daily_qr, remote_booking = p_remote_booking, remote_limit = p_remote_limit,
    confirm_ahead = coalesce(p_confirm_ahead, 3), confirm_minutes = coalesce(p_confirm_minutes, 5)
    where id = p_queue;
end $$;

-- Staff can add a home booking too (for example a patient who phones the clinic)
create function public.issue_remote_token(p_queue uuid, p_name text default null, p_phone text default null)
returns int language plpgsql security definer set search_path = public as $$
begin
  perform public._require_staff(p_queue);
  return (public._new_token(p_queue, p_name, p_phone, 'remote', null, null)).number;
end $$;

-- Scan to join now needs today's code when the queue uses the daily QR ----------------------

drop function public.join_queue(uuid, text, text, text);
create function public.join_queue(p_queue uuid, p_name text, p_phone text default null, p_device text default null, p_code text default null)
returns json language plpgsql security definer set search_path = public as $$
declare q public.queues; s public.queue_state; t public.tokens; ip text := public._client_ip(); n int;
begin
  select * into q from public.queues where id = p_queue;
  if q.id is null or not q.active then raise exception 'This queue is not open' using errcode = 'P0001'; end if;
  if not q.self_join then raise exception 'Please ask at the desk for a token' using errcode = 'P0001'; end if;
  if q.daily_qr and (p_code is null or lower(trim(p_code)) <> public._day_code(q.place_id, public._india_today())) then
    raise exception 'This QR code is not from today. Please scan today''s QR code at the clinic.' using errcode = 'P0001';
  end if;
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

-- Home bookings (WhatsApp bot, service role only) --------------------------------------------

create function public.book_remote(p_queue uuid, p_name text, p_phone text)
returns json language plpgsql security definer set search_path = public as $$
declare q public.queues; s public.queue_state; t public.tokens; v_phone text := left(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 16); n int;
begin
  select * into q from public.queues where id = p_queue;
  if q.id is null or not q.active then raise exception 'This queue is not open' using errcode = 'P0001'; end if;
  if not q.remote_booking then raise exception 'Home booking is off for this queue' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Please send the patient''s name' using errcode = 'P0001'; end if;
  if v_phone !~ '^[0-9]{8,15}$' then raise exception 'Bad phone number' using errcode = 'P0001'; end if;
  s := public._today_state(p_queue);
  if s.paused then raise exception 'The queue is paused right now' using errcode = 'P0001'; end if;
  select * into t from public.tokens tk
    where tk.queue_id = p_queue and tk.day = s.day and tk.source = 'remote' and tk.phone = v_phone
      and tk.status in ('waiting','serving')
    order by tk.number limit 1;
  if t.id is not null then return json_build_object('number', t.number, 'existing', true); end if;
  if q.daily_limit is not null and s.last_issued >= q.daily_limit then
    raise exception 'Today''s tokens are all taken' using errcode = 'P0001';
  end if;
  if q.remote_limit is not null then
    select count(*) into n from public.tokens tk where tk.queue_id = p_queue and tk.day = s.day and tk.source = 'remote';
    if n >= q.remote_limit then raise exception 'Today''s home bookings are all taken' using errcode = 'P0001'; end if;
  end if;
  t := public._new_token(p_queue, p_name, v_phone, 'remote', null, null);
  return json_build_object('number', t.number, 'existing', false);
end $$;

-- Gives up a home booking that is still waiting. Returns its number, or null.
create function public.cancel_remote(p_queue uuid, p_phone text) returns int
language plpgsql security definer set search_path = public as $$
declare t public.tokens; digits text := left(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 16);
begin
  update public.tokens tk set status = 'cancelled', done_at = now()
    where tk.queue_id = p_queue and tk.day = public._india_today() and tk.source = 'remote' and tk.phone = digits and tk.status = 'waiting'
    returning * into t;
  if t.id is null then return null; end if;
  update public.queue_state set updated_at = now() where queue_id = p_queue;
  return t.number;
end $$;

-- Confirm alerts -----------------------------------------------------------------------------

create function public._can_alert(p_queue uuid, p_day date, p_number int) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.push_subscriptions where queue_id = p_queue and day = p_day and number = p_number)
$$;

-- Moves the confirm steps on for one queue: lapse, remind, then ask the people now close.
-- Returns true when anything changed. Runs after every queue move and every minute (pg_cron).
create function public._confirm_step(p_queue uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare q public.queues; s public.queue_state; changed int := 0; n int;
begin
  select * into q from public.queues where id = p_queue;
  if q.id is null or q.confirm_ahead = 0 then return false; end if;
  select * into s from public.queue_state where queue_id = p_queue;
  if s.queue_id is null or s.day <> public._india_today() or s.paused then return false; end if;
  update public.tokens set status = 'lapsed', done_at = now()
    where queue_id = p_queue and day = s.day and status = 'waiting' and confirmed_at is null
      and reminded_at < now() - make_interval(mins => q.confirm_minutes);
  get diagnostics n = row_count; changed := changed + n;
  update public.tokens set reminded_at = now()
    where queue_id = p_queue and day = s.day and status = 'waiting' and confirmed_at is null and reminded_at is null
      and asked_at < now() - make_interval(mins => q.confirm_minutes);
  get diagnostics n = row_count; changed := changed + n;
  update public.tokens t set asked_at = now()
    where t.id in (select w.id from public.tokens w where w.queue_id = p_queue and w.day = s.day and w.status = 'waiting'
                   order by w.number limit q.confirm_ahead)
      and t.asked_at is null and t.confirmed_at is null and public._can_alert(p_queue, s.day, t.number);
  get diagnostics n = row_count; changed := changed + n;
  return changed > 0;
end $$;

create function public.queue_state_confirm() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._confirm_step(new.queue_id);
  return new;
end $$;
create trigger queue_state_confirm after update on public.queue_state
  for each row execute function public.queue_state_confirm();

-- Every minute: send reminders and lapse tokens on time even when the queue is not moving
create function public.confirm_sweep() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select qs.queue_id from public.queue_state qs join public.queues q on q.id = qs.queue_id
           where qs.day = public._india_today() and q.active and q.confirm_ahead > 0 and not qs.paused
             and exists (select 1 from public.tokens t where t.queue_id = qs.queue_id and t.day = qs.day and t.status = 'waiting')
  loop
    if public._confirm_step(r.queue_id) then
      update public.queue_state set updated_at = now() where queue_id = r.queue_id; -- tells phones and sends alerts
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- The person says they are coming (token page, app or WhatsApp button)
create function public.confirm_token(p_queue uuid, p_number int) returns boolean
language plpgsql security definer set search_path = public as $$
declare t public.tokens;
begin
  select * into t from public.tokens
    where queue_id = p_queue and day = public._india_today() and number = p_number and status in ('waiting','serving');
  if t.id is null then return false; end if;
  if t.confirmed_at is null then
    update public.tokens set confirmed_at = now() where id = t.id;
    update public.queue_state set updated_at = now() where queue_id = p_queue;
  end if;
  return true;
end $$;

-- A lapsed token comes back: it goes in next, right after the person inside now
-- (its number is lower than everyone waiting, and people are called in number order).
create function public._reenable(t public.tokens) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if t.id is null or t.status <> 'lapsed' or t.day <> public._india_today() then return false; end if;
  update public.tokens set status = 'waiting', done_at = null, confirmed_at = now() where id = t.id;
  update public.queue_state set updated_at = now() where queue_id = t.queue_id;
  return true;
end $$;

-- Self-joined people re-enable with the key their phone kept when they joined
create function public.reenable_token(p_key uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare t public.tokens;
begin
  select * into t from public.tokens where join_key = p_key;
  return public._reenable(t);
end $$;

-- The WhatsApp bot re-enables a home booking for the phone that made it
create function public.reenable_remote(p_queue uuid, p_phone text) returns int
language plpgsql security definer set search_path = public as $$
declare t public.tokens;
begin
  select * into t from public.tokens tk
    where tk.queue_id = p_queue and tk.day = public._india_today() and tk.status = 'lapsed'
      and tk.phone = left(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 16)
    order by tk.number desc limit 1;
  if public._reenable(t) then return t.number; end if;
  return null;
end $$;

-- Staff can bring back a skipped or lapsed token
create or replace function public.recall_token(p_queue uuid, p_number int) returns void
language plpgsql security definer set search_path = public as $$
declare s public.queue_state;
begin
  perform public._require_staff(p_queue);
  s := public._today_state(p_queue);
  update public.tokens set status = 'waiting', done_at = null,
    confirmed_at = case when status = 'lapsed' then now() else confirmed_at end
    where queue_id = p_queue and day = s.day and number = p_number and status in ('skipped','lapsed');
  update public.queue_state set updated_at = now() where queue_id = p_queue;
end $$;

do $$ begin
  perform cron.schedule('myqueue-confirm', '* * * * *', 'select public.confirm_sweep()');
exception when others then raise notice 'Confirm reminders not scheduled (%). Enable pg_cron, then run: select cron.schedule(''myqueue-confirm'', ''* * * * *'', ''select public.confirm_sweep()'');', sqlerrm; end $$;

-- Reports also count home bookings -------------------------------------------------------------

drop function public.place_stats(uuid, int);
create function public.place_stats(p_place uuid, p_days int default 14)
returns table (day date, queue_name text, issued int, served int, skipped int, self_joined int, avg_wait_minutes numeric, home_booked int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff(p_place) then raise exception 'Not staff for this place' using errcode = '42501'; end if;
  return query
    select t.day, q.name, count(*)::int,
      count(*) filter (where t.status in ('done','serving'))::int,
      count(*) filter (where t.status in ('skipped','lapsed'))::int,
      count(*) filter (where t.source = 'self')::int,
      round(avg(extract(epoch from t.called_at - t.created_at) / 60) filter (where t.called_at is not null)::numeric, 1),
      count(*) filter (where t.source = 'remote')::int
    from public.tokens t join public.queues q on q.id = t.queue_id
    where q.place_id = p_place and t.day > public._india_today() - least(greatest(p_days, 1), 90)
    group by t.day, q.name, q.position order by t.day desc, q.position;
end $$;

-- Nightly cleanup also clears WhatsApp conversations ------------------------------------------

create or replace function public.purge_old_data() returns void
language sql security definer set search_path = public as $$
  update public.tokens set patient_name = null, phone = null, device_id = null, client_ip = null, join_key = null
    where day < public._india_today() and (patient_name is not null or phone is not null or device_id is not null or client_ip is not null or join_key is not null);
  delete from public.push_subscriptions where day < public._india_today();
  delete from public.tokens where day < public._india_today() - 90;
  delete from public.wa_sessions where updated_at < now() - interval '1 day';
  delete from public.wa_seen where at < now() - interval '2 days';
$$;

-- Permissions -------------------------------------------------------------------------------------


revoke execute on function public._place_secret(uuid), public._day_code(uuid, date), public.today_join_code(uuid),
  public.new_join_code(uuid), public.board_key(uuid), public.reset_board_key(uuid), public.board_code(text, text),
  public.set_queue_options(uuid, boolean, boolean, int, int, int), public.issue_remote_token(uuid, text, text),
  public.join_queue(uuid, text, text, text, text), public.book_remote(uuid, text, text), public.cancel_remote(uuid, text),
  public.place_stats(uuid, int), public._can_alert(uuid, date, int), public._confirm_step(uuid), public.queue_state_confirm(),
  public.confirm_sweep(), public.confirm_token(uuid, int), public._reenable(public.tokens), public.reenable_token(uuid),
  public.reenable_remote(uuid, text)
  from public, anon, authenticated;
grant execute on function public.today_join_code(uuid), public.new_join_code(uuid), public.board_key(uuid),
  public.reset_board_key(uuid), public.set_queue_options(uuid, boolean, boolean, int, int, int),
  public.issue_remote_token(uuid, text, text), public.place_stats(uuid, int)
  to authenticated;
grant execute on function public.join_queue(uuid, text, text, text, text), public.board_code(text, text),
  public.confirm_token(uuid, int), public.reenable_token(uuid) to anon, authenticated;
grant execute on function public.book_remote(uuid, text, text), public.cancel_remote(uuid, text),
  public.confirm_token(uuid, int), public.reenable_remote(uuid, text) to service_role;
grant select, insert, update, delete on public.wa_sessions, public.wa_seen to service_role;
