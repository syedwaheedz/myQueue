#!/usr/bin/env bash
# Runs the migration and database tests against a PostgreSQL server.
# Usage: PGHOST=... PGPORT=... PGUSER=postgres supabase/tests/run.sh   (needs an empty database)
set -euo pipefail
cd "$(dirname "$0")"
P="psql -v ON_ERROR_STOP=1 -q"
$P -f stubs.sql
for f in ../migrations/*.sql; do $P -f "$f"; done
for t in *_test.sql; do $P -o /dev/null -f "$t"; done
