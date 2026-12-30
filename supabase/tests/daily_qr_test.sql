-- Daily QR, home bookings and fair turns. Each check raises an error on failure.
\set QUIET on
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;
create function pg_temp.refused(sql text, what text) returns void language plpgsql as $$
begin execute sql; raise exception 'FAILED (was allowed): %', what;
exception when insufficient_privilege or raise_exception or check_violation then raise notice 'ok: refused: %', what; end $$;
create function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin perform set_config('request.uid', coalesce(uid, ''), false); end $$;

insert into auth.users values
  ('44444444-4444-4444-4444-444444444444', 'rao@x.com'),
  ('55555555-5555-5555-5555-555555555555', 'stranger@x.com');

set role authenticated; select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select create_place('rao-clinic', 'Rao Clinic', null, 'Doctor', 8) as pid \gset
select id as q from queues where place_id = :'pid' \gset
select pg_temp.ok((select daily_qr and not remote_booking from queues where id = :'q'), 'new queues use the daily QR, home booking off');
select today_join_code(:'pid') ->> 'code' as code \gset
select pg_temp.ok(length(:'code') = 10, 'staff read today''s 10-character code');
select pg_temp.ok(today_join_code(:'pid') ->> 'code' = :'code', 'the code stays the same during the day');
select board_key(:'pid') as bkey \gset

-- Visitors
set role anon; select pg_temp.as_user(null);
select pg_temp.refused($$select today_join_code('$$ || :'pid' || $$')$$, 'visitors cannot read today''s code');
select pg_temp.refused($$select join_queue('$$ || :'q' || $$', 'Anil', null, 'device-qr-0001')$$, 'joining without a code is refused');
select pg_temp.refused($$select join_queue('$$ || :'q' || $$', 'Anil', null, 'device-qr-0001', 'abcdef1234')$$, 'joining with a wrong code is refused');
select pg_temp.ok((join_queue(:'q', 'Anil', null, 'device-qr-0001', upper(:'code')) ->> 'number')::int = 1, 'joining with today''s code works');
select pg_temp.ok(board_code('rao-clinic', 'wrong-key-wrong-key-wrong-key-wrong-key') is null, 'board with a wrong key gets no code');
select pg_temp.ok(board_code('rao-clinic', :'bkey') ->> 'code' = :'code', 'board with its key gets today''s code');
select pg_temp.refused($$select book_remote('$$ || :'q' || $$', 'X', '919000000000')$$, 'visitors cannot book as the WhatsApp bot');

-- Yesterday's code and a leaked code stop working
reset role;
select public._day_code(:'pid', public._india_today() - 1) as old_code \gset
set role anon;
select pg_temp.refused($$select join_queue('$$ || :'q' || $$', 'Old', null, 'device-qr-0002', '$$ || :'old_code' || $$')$$, 'yesterday''s code is refused');
set role authenticated; select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select pg_temp.refused($$select today_join_code('$$ || :'pid' || $$')$$, 'other users cannot read the code');
select pg_temp.refused($$select reset_board_key('$$ || :'pid' || $$')$$, 'other users cannot reset the board key');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select new_join_code(:'pid') ->> 'code' as code2 \gset
select pg_temp.ok(:'code2' <> :'code', 'a new code can be made');
set role anon;
select pg_temp.refused($$select join_queue('$$ || :'q' || $$', 'Late', null, 'device-qr-0003', '$$ || :'code' || $$')$$, 'the replaced code is refused');
select pg_temp.ok((join_queue(:'q', 'Late', null, 'device-qr-0003', :'code2') ->> 'number')::int = 2, 'the new code works');
set role authenticated;
select reset_board_key(:'pid') as bkey2 \gset
set role anon;
select pg_temp.ok(board_code('rao-clinic', :'bkey') is null and board_code('rao-clinic', :'bkey2') is not null, 'a reset board key replaces the old one');

-- Home bookings
set role service_role;
select pg_temp.refused($$select book_remote('$$ || :'q' || $$', 'Sita', '919000000001')$$, 'home booking is refused while it is off');
set role authenticated;
select pg_temp.ok((select confirm_ahead = 3 and confirm_minutes = 5 from queues where id = :'q'), 'confirm alerts are on by default: 3 ahead, 5 minutes');
select set_queue_options(:'q', true, true, 2, 0, 5);
select start_day(:'q');
select issue_token(:'q', 'W1');
set role service_role;
select pg_temp.ok((book_remote(:'q', 'Sita', '+91 90000 00001') ->> 'number')::int = 2, 'WhatsApp booking gets the next number');
select pg_temp.ok((book_remote(:'q', 'Sita', '919000000001') ->> 'existing')::boolean, 'the same phone gets its booking back');
set role authenticated;
select pg_temp.ok(issue_remote_token(:'q', 'Phoned in', '9000000002') = 3, 'staff add a home booking for a phone call');
select pg_temp.ok((select source = 'remote' from tokens where queue_id = :'q' and number = 3), 'phone booking is marked as a home booking');
set role anon;
select pg_temp.ok((select array_agg(number order by number) = '{2,3}' from public_tokens where queue_id = :'q' and remote), 'the public view marks home bookings');
set role authenticated;
select pg_temp.ok(array[call_next(:'q'), call_next(:'q'), call_next(:'q')] = '{1,2,3}', 'everyone is called in token order');
set role service_role;
select pg_temp.refused($$select book_remote('$$ || :'q' || $$', 'Third', '919000000023')$$, 'the daily home booking limit is kept');
set role authenticated;
select start_day(:'q');
set role service_role;
select book_remote(:'q', 'Home A', '919000000011');
select pg_temp.ok(cancel_remote(:'q', '919000000011') = 1, 'a home booking can be cancelled');
select pg_temp.ok(cancel_remote(:'q', '919000000011') is null, 'cancelling twice does nothing');

-- Confirm alerts: ask, remind, then lapse
set role authenticated;
select set_queue_options(:'q', false, true, null, 2, 5);
select start_day(:'q');
select issue_token(:'q', 'A'), issue_token(:'q', 'B'), issue_token(:'q', 'C'), issue_token(:'q', 'No alerts');
set role anon;
select subscribe_push(:'q', 1, 'ExponentPushToken[aaaaaaaaaaaaaa]'), subscribe_push(:'q', 2, 'ExponentPushToken[bbbbbbbbbbbbbb]'),
  subscribe_push(:'q', 3, 'ExponentPushToken[cccccccccccccc]');
reset role;
select confirm_sweep();
select pg_temp.ok((select array_agg(number order by number) = '{1,2}' from tokens where queue_id = :'q' and asked_at is not null), 'the next 2 with alerts are asked to confirm');
set role anon;
select pg_temp.ok(confirm_token(:'q', 1), 'a visitor confirms they are coming');
select pg_temp.ok((select confirm = 'confirmed' from public_tokens where queue_id = :'q' and number = 1), 'the public view shows the confirmation');
reset role;
update tokens set asked_at = now() - interval '6 minutes' where queue_id = :'q' and number in (1, 2);
select confirm_sweep();
select pg_temp.ok((select reminded_at is not null from tokens where queue_id = :'q' and number = 2), 'no answer after 5 minutes: one reminder');
select pg_temp.ok((select reminded_at is null from tokens where queue_id = :'q' and number = 1), 'confirmed people get no reminder');
update tokens set reminded_at = now() - interval '6 minutes' where queue_id = :'q' and number = 2;
select confirm_sweep();
select pg_temp.ok((select status = 'lapsed' from tokens where queue_id = :'q' and number = 2), 'no answer after the reminder: the token lapses');
set role authenticated;
select pg_temp.ok(call_next(:'q') = 1, 'the confirmed person is called');
select pg_temp.ok((select asked_at is not null from tokens where queue_id = :'q' and number = 3), 'the queue moving asks the next person');
select pg_temp.ok(call_next(:'q') = 3, 'the lapsed token is passed over');
reset role;
select confirm_sweep();
select pg_temp.ok((select asked_at is null from tokens where queue_id = :'q' and number = 4), 'a token with no alerts is never asked');
set role authenticated;
select recall_token(:'q', 2);
select pg_temp.ok((select status = 'waiting' and confirmed_at is not null from tokens where queue_id = :'q' and number = 2), 'staff bring a lapsed token back');
select pg_temp.ok(call_next(:'q') = 2, 'a token brought back goes in next, after the person inside');
-- Re-enabling from the phone
set role service_role;
select book_remote(:'q', 'Home C', '919000000031') ->> 'number' as hn \gset
reset role;
update tokens set status = 'lapsed' where queue_id = :'q' and number = :hn;
set role service_role;
select pg_temp.ok(reenable_remote(:'q', '919000000031') = :hn, 'WhatsApp re-enables a lapsed home booking');
set role authenticated;
select set_queue_options(:'q', true, true, null, 2, 5);
select today_join_code(:'pid') ->> 'code' as code3 \gset
set role anon;
select join_queue(:'q', 'Phone user', null, 'device-re-0001', :'code3') ->> 'key' as jkey \gset
reset role;
update tokens set status = 'lapsed' where join_key = :'jkey';
set role anon;
select pg_temp.ok(reenable_token(:'jkey'), 'a self-joined person re-enables with their phone');
select pg_temp.ok(not reenable_token(:'jkey'), 're-enabling a token that is not lapsed does nothing');
-- A paused queue does not lapse anyone
reset role;
update tokens set status = 'waiting', confirmed_at = null, asked_at = now() - interval '20 minutes', reminded_at = now() - interval '20 minutes'
  where queue_id = :'q' and number = 4;
update queue_state set paused = true where queue_id = :'q';
select confirm_sweep();
select pg_temp.ok((select status = 'waiting' from tokens where queue_id = :'q' and number = 4), 'nobody lapses while the queue is paused');
update queue_state set paused = false where queue_id = :'q';

reset role;
select pg_temp.ok((select count(*) = 0 from wa_sessions) and has_table_privilege('authenticated', 'public.wa_sessions', 'select') = false,
  'signed-in users cannot read WhatsApp conversations');
set role authenticated;
select pg_temp.ok((select sum(home_booked) >= 1 from place_stats(:'pid')), 'the report counts home bookings');
reset role;
insert into wa_sessions (wa_id, step, updated_at) values ('919000000099', 'name', now() - interval '2 days');
select purge_old_data();
select pg_temp.ok((select count(*) = 0 from wa_sessions), 'old WhatsApp conversations are cleared');
\o
\echo 'Daily QR and home booking tests passed'
