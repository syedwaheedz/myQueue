-- Calls the notify-turn function whenever a queue moves, in place of a dashboard webhook.
-- The function's address and shared secret are read from Supabase Vault, where the
-- "Set up database" GitHub workflow saves them (names below). Until both are saved, or
-- where pg_net or Vault is missing (plain PostgreSQL in CI), the trigger does nothing.
-- A failed alert call never blocks the queue: errors are only logged.

do $$ begin
  create extension if not exists pg_net;
exception when others then raise notice 'pg_net not set up: %', sqlerrm; end $$;

create or replace function public.queue_state_alert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  fn_url text;
  fn_secret text;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return new;
  end if;
  execute $q$ select max(decrypted_secret) filter (where name = 'myqueue_notify_url'),
                     max(decrypted_secret) filter (where name = 'myqueue_webhook_secret')
              from vault.decrypted_secrets
              where name in ('myqueue_notify_url', 'myqueue_webhook_secret') $q$
    into fn_url, fn_secret;
  if fn_url is null or fn_secret is null then
    return new;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
    using fn_url,
          jsonb_build_object('type', 'UPDATE', 'schema', 'public', 'table', 'queue_state',
                             'record', to_jsonb(new), 'old_record', to_jsonb(old)),
          jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', fn_secret);
  return new;
exception when others then
  raise warning 'myQueue alert call failed: %', sqlerrm;
  return new;
end $$;

revoke all on function public.queue_state_alert() from public, anon, authenticated;

drop trigger if exists queue_state_alert on public.queue_state;
create trigger queue_state_alert after update on public.queue_state
  for each row execute function public.queue_state_alert();
