# Builds the SQL that saves notify-turn's address and shared secret in Supabase Vault.
# Used by .github/workflows/setup-database.yml with --arg url and --arg secret.
def lit: "'" + gsub("'"; "''") + "'";
"do $$ declare r record; begin",
"  for r in select * from (values (" + ("myqueue_notify_url" | lit) + ", " + ($url | lit) + "), (" + ("myqueue_webhook_secret" | lit) + ", " + ($secret | lit) + ")) v(name, value) loop",
"    if exists (select 1 from vault.secrets where name = r.name) then",
"      perform vault.update_secret((select id from vault.secrets where name = r.name), r.value);",
"    else",
"      perform vault.create_secret(r.value, r.name);",
"    end if;",
"  end loop;",
"end $$;"
