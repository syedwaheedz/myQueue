-- Live clinic token app: Supabase schema
-- Run once in the Supabase SQL editor (Dashboard > SQL editor > New query > paste > Run).
-- Public (anon) users can read only queue numbers and statuses, never names or phones.
-- Staff change the queue only through the functions below, which check membership.

create extension if not exists pgcrypto;

-- One row per clinic (or any other queue: lab counter, pharmacy, service desk)
create table if not exists public.clinics (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9-]{3,40}$'),
  name text not null,
  doctor text,
  avg_minutes int not null default 8 check (avg_minutes between 1 and 120),
  created_at timestamptz not null default now()
);

-- Who may run each clinic's queue
create table if not exists public.staff (
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'desk' check (role in ('owner','desk')),
  primary key (clinic_id, user_id)
);

-- Live counter: one row per clinic, reset each day. Realtime listens to this table.
create table if not exists public.queue_state (
  clinic_id uuid primary key references public.clinics(id) on delete cascade,
  day date not null default (now() at time zone 'Asia/Kolkata')::date,
  current_number int not null default 0,
  last_issued int not null default 0,
  paused boolean not null default false,
  notice text not null default '' check (length(notice) <= 140),
  avg_seconds int,
  updated_at timestamptz not null default now()
);

-- Tokens hold the patient's name and phone, so only staff can read them directly
create table if not exists public.tokens (
  id bigint generated always as identity primary key,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  day date not null,
  number int not null,
  patient_name text check (length(patient_name) <= 60),
  phone text check (phone ~ '^[0-9+ ]{0,16}$'),
  status text not null default 'waiting' check (status in ('waiting','serving','done','skipped')),
  created_at timestamptz not null default now(),
  called_at timestamptz,
  unique (clinic_id, day, number)
);

-- Public view: numbers and statuses only. Runs with the owner's rights, so it skips tokens' RLS.
create or replace view public.public_tokens as
  select t.clinic_id, t.day, t.number, t.status
  from public.tokens t
  join public.queue_state q on q.clinic_id = t.clinic_id and q.day = t.day;

alter table public.clinics enable row level security;
alter table public.staff enable row level security;
alter table public.queue_state enable row level security;
alter table public.tokens enable row level security;

create or replace function public.is_staff(p_clinic uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where clinic_id = p_clinic and user_id = auth.uid());
$$;

drop policy if exists clinics_read on public.clinics;
create policy clinics_read on public.clinics for select using (true);
drop policy if exists state_read on public.queue_state;
create policy state_read on public.queue_state for select using (true);
drop policy if exists staff_read_own on public.staff;
create policy staff_read_own on public.staff for select using (user_id = auth.uid());
drop policy if exists tokens_staff_read on public.tokens;
create policy tokens_staff_read on public.tokens for select using (public.is_staff(clinic_id));

grant select on public.clinics, public.queue_state, public.public_tokens to anon, authenticated;
grant select on public.staff, public.tokens to authenticated;

-- Internal helpers ---------------------------------------------------------

create or replace function public._require_staff(p_clinic uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff(p_clinic) then
    raise exception 'Not staff for this clinic' using errcode = '42501';
  end if;
end $$;

-- Makes sure today's row exists; a new day clears the counter automatically
create or replace function public._today_state(p_clinic uuid) returns public.queue_state
language plpgsql security definer set search_path = public as $$
declare s public.queue_state; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  insert into public.queue_state (clinic_id, day) values (p_clinic, today)
    on conflict (clinic_id) do nothing;
  select * into s from public.queue_state where clinic_id = p_clinic for update;
  if s.day <> today then
    update public.queue_state
      set day = today, current_number = 0, last_issued = 0, paused = false,
          notice = '', avg_seconds = null, updated_at = now()
      where clinic_id = p_clinic returning * into s;
  end if;
  return s;
end $$;

-- Staff actions (called from the app with supabase.rpc) --------------------

create or replace function public.start_day(p_clinic uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s public.queue_state;
begin
  perform public._require_staff(p_clinic);
  s := public._today_state(p_clinic);
  delete from public.tokens where clinic_id = p_clinic and day = s.day;
  update public.queue_state set current_number = 0, last_issued = 0, paused = false,
    notice = '', avg_seconds = null, updated_at = now() where clinic_id = p_clinic;
end $$;

create or replace function public.issue_token(p_clinic uuid, p_name text default null, p_phone text default null)
returns int language plpgsql security definer set search_path = public as $$
declare s public.queue_state; n int;
begin
  perform public._require_staff(p_clinic);
  s := public._today_state(p_clinic);
  n := s.last_issued + 1;
  insert into public.tokens (clinic_id, day, number, patient_name, phone)
    values (p_clinic, s.day, n, nullif(trim(p_name), ''), nullif(regexp_replace(coalesce(p_phone,''), '[^0-9+]', '', 'g'), ''));
  update public.queue_state set last_issued = n, updated_at = now() where clinic_id = p_clinic;
  return n;
end $$;

create or replace function public.call_next(p_clinic uuid, p_skip boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare s public.queue_state; n int; prev_called timestamptz; gap int;
begin
  perform public._require_staff(p_clinic);
  s := public._today_state(p_clinic);
  select called_at into prev_called from public.tokens
    where clinic_id = p_clinic and day = s.day and status = 'serving';
  update public.tokens set status = case when p_skip then 'skipped' else 'done' end
    where clinic_id = p_clinic and day = s.day and status = 'serving';
  select number into n from public.tokens
    where clinic_id = p_clinic and day = s.day and status = 'waiting'
    order by number limit 1;
  if n is null then
    update public.queue_state set updated_at = now() where clinic_id = p_clinic;
    return null;
  end if;
  update public.tokens set status = 'serving', called_at = now()
    where clinic_id = p_clinic and day = s.day and number = n;
  -- Moving average of time per patient, ignoring gaps over 60 minutes (breaks)
  if prev_called is not null and not p_skip then
    gap := extract(epoch from now() - prev_called)::int;
    if gap between 30 and 3600 then
      s.avg_seconds := coalesce(round(s.avg_seconds * 0.7 + gap * 0.3)::int, gap);
    end if;
  end if;
  update public.queue_state set current_number = n, avg_seconds = s.avg_seconds, updated_at = now()
    where clinic_id = p_clinic;
  return n;
end $$;

create or replace function public.recall_token(p_clinic uuid, p_number int) returns void
language plpgsql security definer set search_path = public as $$
declare s public.queue_state;
begin
  perform public._require_staff(p_clinic);
  s := public._today_state(p_clinic);
  update public.tokens set status = 'waiting'
    where clinic_id = p_clinic and day = s.day and number = p_number and status = 'skipped';
  update public.queue_state set updated_at = now() where clinic_id = p_clinic;
end $$;

create or replace function public.set_pause(p_clinic uuid, p_paused boolean, p_notice text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._require_staff(p_clinic);
  perform public._today_state(p_clinic);
  update public.queue_state set paused = p_paused, notice = left(coalesce(p_notice,''), 140), updated_at = now()
    where clinic_id = p_clinic;
end $$;

revoke all on function public._require_staff(uuid), public._today_state(uuid) from public, anon, authenticated;
revoke all on function public.start_day(uuid), public.issue_token(uuid,text,text), public.call_next(uuid,boolean),
  public.recall_token(uuid,int), public.set_pause(uuid,boolean,text) from public, anon;
grant execute on function public.start_day(uuid), public.issue_token(uuid,text,text), public.call_next(uuid,boolean),
  public.recall_token(uuid,int), public.set_pause(uuid,boolean,text) to authenticated;

-- Clinic setup from inside the app ----------------------------------------

-- Any signed-in user can create a clinic and becomes its owner
create or replace function public.create_clinic(p_slug text, p_name text, p_doctor text default null, p_avg_minutes int default 8)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  insert into public.clinics (slug, name, doctor, avg_minutes)
    values (lower(trim(p_slug)), trim(p_name), nullif(trim(p_doctor), ''), p_avg_minutes)
    returning id into cid;
  insert into public.staff (clinic_id, user_id, role) values (cid, auth.uid(), 'owner');
  insert into public.queue_state (clinic_id) values (cid);
  return cid;
end $$;

-- Owners add front-desk staff by the email they signed in with
create or replace function public.add_staff_by_email(p_clinic uuid, p_email text)
returns boolean language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not exists (select 1 from public.staff where clinic_id = p_clinic and user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the clinic owner can add staff' using errcode = '42501';
  end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then return false; end if; -- they must sign in to the app once first
  insert into public.staff (clinic_id, user_id) values (p_clinic, uid) on conflict do nothing;
  return true;
end $$;

-- Push alerts ("2 patients ahead of you") ----------------------------------

create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  day date not null,
  number int not null,
  expo_token text not null check (expo_token ~ '^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]{10,}\]$'),
  notified_near boolean not null default false,
  notified_turn boolean not null default false,
  created_at timestamptz not null default now(),
  unique (clinic_id, day, number, expo_token)
);
alter table public.push_subscriptions enable row level security; -- no policies: only functions touch it

-- Patients (no sign-in) register their phone for alerts about one of today's waiting tokens
create or replace function public.subscribe_push(p_clinic uuid, p_number int, p_expo_token text)
returns boolean language plpgsql security definer set search_path = public as $$
declare s public.queue_state;
begin
  select * into s from public.queue_state where clinic_id = p_clinic;
  if s is null or not exists (select 1 from public.tokens where clinic_id = p_clinic and day = s.day and number = p_number and status in ('waiting','serving')) then
    return false;
  end if;
  insert into public.push_subscriptions (clinic_id, day, number, expo_token)
    values (p_clinic, s.day, p_number, p_expo_token) on conflict do nothing;
  return true;
end $$;

revoke all on function public.create_clinic(text,text,text,int), public.add_staff_by_email(uuid,text), public.subscribe_push(uuid,int,text) from public;
grant execute on function public.create_clinic(text,text,text,int), public.add_staff_by_email(uuid,text) to authenticated;
grant execute on function public.subscribe_push(uuid,int,text) to anon, authenticated;

-- Live updates: patient pages and the board listen to queue_state
do $$ begin
  alter publication supabase_realtime add table public.queue_state;
exception when others then null; end $$;

-- Clinics are normally created in the app (Staff > New clinic). To do it by hand, edit and run:
-- insert into public.clinics (slug, name, doctor, avg_minutes) values ('sai-clinic', 'Sai Clinic', 'Dr. Rao', 8);
-- insert into public.staff (clinic_id, user_id, role)
--   select c.id, u.id, 'owner' from public.clinics c, auth.users u
--   where c.slug = 'sai-clinic' and u.email = 'you@example.com';
-- insert into public.queue_state (clinic_id) select id from public.clinics where slug = 'sai-clinic';
