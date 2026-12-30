-- Database tests. Each check raises an error on failure, so psql -v ON_ERROR_STOP=1 fails the run.
\set QUIET on
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create function pg_temp.refused(sql text, what text) returns void language plpgsql as $$
begin execute sql; raise exception 'FAILED (was allowed): %', what;
exception when insufficient_privilege or raise_exception or check_violation then raise notice 'ok: refused: %', what; end $$;
create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin perform set_config('request.uid', coalesce(uid, ''), false); end $$;

insert into auth.users values
  ('11111111-1111-1111-1111-111111111111', 'owner@x.com'),
  ('22222222-2222-2222-2222-222222222222', 'desk@x.com'),
  ('33333333-3333-3333-3333-333333333333', 'other@x.com');

-- Owner creates a place, which gets a "main" queue
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select create_place('sai-clinic', 'Sai Clinic', 'Main Road, Mahabubnagar', 'Dr. Rao', 8) as pid \gset
select id as q1 from queues where place_id = :'pid' \gset
select pg_temp.ok((select count(*) = 1 from queues where place_id = :'pid'), 'new place has one queue');
select save_queue(:'pid', null, 'lab', 'Lab counter', 5, true, 3, true) as q2 \gset
select pg_temp.ok((select count(*) = 2 from queues where place_id = :'pid'), 'owner added a second queue');
-- These checks predate the daily QR (tested in daily_qr_test.sql), so it is off here
select set_queue_options(:'q1', false, false, null, 0, 5), set_queue_options(:'q2', false, false, null, 0, 5);
select pg_temp.ok(add_staff_by_email(:'pid', 'desk@x.com'), 'owner added desk staff');
select pg_temp.ok(not add_staff_by_email(:'pid', 'nobody@x.com'), 'unknown email is not added');
select pg_temp.ok((select count(*) = 2 from list_staff(:'pid')), 'owner lists 2 staff');

-- Desk staff run the queue
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select start_day(:'q1');
select pg_temp.ok(issue_token(:'q1', 'Ravi', '98490 12345') = 1, 'first token is 1');
select pg_temp.ok(issue_token(:'q1') = 2, 'second token is 2');
select pg_temp.ok(issue_token(:'q1', 'Lakshmi') = 3, 'third token is 3');
select pg_temp.ok(call_next(:'q1') = 1, 'next serves 1');
select pg_temp.ok(call_next(:'q1', true) = 2, 'skip 1 serves 2');
select recall_token(:'q1', 1);
select pg_temp.ok(call_next(:'q1') = 1, 'recalled 1 is served next');
select pg_temp.ok((select phone = '9849012345' from tokens where queue_id = :'q1' and number = 1), 'phone cleaned to digits');
select set_pause(:'q1', true, 'Doctor back at 6 PM');
select pg_temp.ok((select paused and notice = 'Doctor back at 6 PM' from queue_state where queue_id = :'q1'), 'pause saves the notice');
select pg_temp.refused($$select save_queue('$$ || :'pid' || $$', null, 'x', 'X', 5, true, null, true)$$, 'desk cannot add queues');
select pg_temp.refused($$select add_staff_by_email('$$ || :'pid' || $$', 'other@x.com')$$, 'desk cannot add staff');
select pg_temp.ok((select count(*) > 0 from place_stats(:'pid')), 'staff can read stats');
select set_pause(:'q1', false);

-- Someone else is refused
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.ok((select count(*) = 0 from tokens), 'other user sees no tokens');
select pg_temp.refused($$select call_next('$$ || :'q1' || $$')$$, 'other user cannot move the queue');
select pg_temp.refused($$select update_place('$$ || :'pid' || $$', 'Hacked', null)$$, 'other user cannot edit the place');

-- Anonymous visitors: public numbers only, scan to join with limits
reset role; set role anon; select pg_temp.as_user(null);
select pg_temp.ok((select count(*) = 3 from public_tokens where queue_id = :'q1'), 'anon sees token numbers');
select pg_temp.refused('select count(*) from tokens', 'anon cannot read tokens');
select pg_temp.refused($$select issue_token('$$ || :'q1' || $$')$$, 'anon cannot issue from the desk');
select pg_temp.refused('select count(*) from push_subscriptions', 'anon cannot read alert subscriptions');
select join_queue(:'q1', 'Anil', '9000000001', 'device-aaaa-1111') as j1 \gset
select pg_temp.ok((:'j1'::json ->> 'number')::int = 4, 'self-join gets token 4');
select pg_temp.ok((join_queue(:'q1', 'Anil', null, 'device-aaaa-1111') ->> 'number')::int = 4, 'same device gets the same token back');
select pg_temp.refused($$select join_queue('$$ || :'q1' || $$', ' ', null, 'device-bbbb-2222')$$, 'name is required to join');
select pg_temp.ok(leave_queue((:'j1'::json ->> 'key')::uuid), 'person can leave the queue');
select pg_temp.ok(not leave_queue((:'j1'::json ->> 'key')::uuid), 'leaving twice does nothing');
-- Lab queue has a daily limit of 3
select join_queue(:'q2', 'A1', null, 'dev-limit-0001'), join_queue(:'q2', 'A2', null, 'dev-limit-0002'), join_queue(:'q2', 'A3', null, 'dev-limit-0003');
select pg_temp.refused($$select join_queue('$$ || :'q2' || $$', 'A4', null, 'dev-limit-0004')$$, 'daily limit stops the 4th join');
-- Same network address can join at most 10 times an hour
select set_config('request.headers', '{"x-forwarded-for":"203.0.113.9, 10.0.0.1"}', false);
select count(*) from (select join_queue(:'q1', 'Net ' || g, null, 'dev-net-' || lpad(g::text, 6, '0')) from generate_series(1, 10) g) x;
select pg_temp.refused($$select join_queue('$$ || :'q1' || $$', 'Net 11', null, 'dev-net-000011')$$, '11th join from one network is refused');
select set_config('request.headers', '', false);
-- Alerts
select pg_temp.ok(subscribe_push(:'q1', 3, 'ExponentPushToken[abcdefghijklmnop]'), 'app alert subscription for a waiting token');
select pg_temp.ok(subscribe_push(:'q1', 3, null, 'https://fcm.googleapis.com/fcm/send/abcdefghijk', 'BPpWEXAMPLEKEYexamplekey1234567890', 'authsecret123'), 'browser alert subscription');
select pg_temp.ok(not subscribe_push(:'q1', 99, 'ExponentPushToken[abcdefghijklmnop]'), 'no alerts for a token that does not exist');
select pg_temp.refused($$select subscribe_push('$$ || :'q1' || $$', 5, 'not-a-token')$$, 'bad push token is rejected');

-- Owner settings and logos
reset role; set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select update_place(:'pid', 'Sai Clinic', 'Main Road', :'pid' || '/logo.png');
select pg_temp.ok((select logo_path = :'pid' || '/logo.png' from places where id = :'pid'), 'owner sets the logo path');
select pg_temp.refused($$select update_place('$$ || :'pid' || $$', 'Sai Clinic', null, 'someone-else/logo.png')$$, 'logo must sit in the place''s folder');
insert into storage.objects (bucket_id, name) values ('logos', :'pid' || '/logo.png');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.refused($$insert into storage.objects (bucket_id, name) values ('logos', '$$ || :'pid' || $$/x.png')$$, 'desk staff cannot upload logos');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.refused($$select remove_staff('$$ || :'pid' || $$', '11111111-1111-1111-1111-111111111111')$$, 'last owner cannot be removed');
select remove_staff(:'pid', '22222222-2222-2222-2222-222222222222');
select pg_temp.ok((select count(*) = 1 from list_staff(:'pid')), 'owner removed desk staff');

-- Nightly cleanup wipes yesterday's personal details
reset role;
update tokens set day = day - 1 where queue_id = :'q1';
update queue_state set day = day - 1 where queue_id = :'q1';
select purge_old_data();
select pg_temp.ok((select count(*) = 0 from tokens where queue_id = :'q1' and (patient_name is not null or phone is not null or client_ip is not null or device_id is not null)), 'old personal details wiped');
select pg_temp.ok((select count(*) > 0 from tokens where queue_id = :'q2' and patient_name is not null), 'today''s details kept');
select pg_temp.ok((select count(*) = 0 from push_subscriptions where day < (now() at time zone 'Asia/Kolkata')::date), 'old alert subscriptions deleted');
select pg_temp.ok((select count(*) > 0 from tokens where queue_id = :'q1'), 'anonymous counts kept');

-- A new day starts the queue from 1 again
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.ok(issue_token(:'q1') = 1, 'new day starts at token 1');

-- Alerts: a queue move calls notify-turn once Vault holds its address and secret
reset role;
select pg_temp.ok((select count(*) = 1 from pg_trigger where tgname = 'queue_state_alert'), 'alert trigger installed');
create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
create schema net;
create table net.calls (url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int) returns bigint
  language sql as $$ insert into net.calls values (url, body, headers); select 1::bigint $$;
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select issue_token(:'q1');
reset role;
select pg_temp.ok((select count(*) = 0 from net.calls), 'no alert call before Vault is set');
insert into vault.decrypted_secrets values ('myqueue_notify_url', 'https://example.test/functions/v1/notify-turn'), ('myqueue_webhook_secret', 's3cret');
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select issue_token(:'q1');
reset role;
select pg_temp.ok((select count(*) = 1 from net.calls
  where url = 'https://example.test/functions/v1/notify-turn'
    and headers->>'x-webhook-secret' = 's3cret'
    and body->'record'->>'queue_id' = :'q1'), 'queue move calls notify-turn with the secret');
drop function net.http_post(text, jsonb, jsonb, int);
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.ok(issue_token(:'q1') > 0, 'a failed alert call does not block the queue');
reset role;
drop schema net cascade; drop schema vault cascade;

-- Account deletion removes places they alone own
select delete_my_account();
reset role;
select pg_temp.ok((select count(*) = 0 from places where id = :'pid'), 'sole owner''s place deleted with the account');
select pg_temp.ok((select count(*) = 0 from auth.users where id = '11111111-1111-1111-1111-111111111111'), 'account deleted');
\o
\echo 'All database tests passed'
