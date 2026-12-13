#!/usr/bin/env bash
# Exercise a fresh database with a Storage metadata stub. No network listener.
set -eu
cd "$(dirname "$0")/.."
export PATH="$(pg_config --bindir):$PATH"
work=$(mktemp -d)
cleanup_core_fixture() {
  if [ -f "$work/db/postmaster.pid" ]; then
    pg_ctl -D "$work/db" stop >/dev/null || return
  fi
  rm -rf -- "${work:?}/db"
  rm -f -- "$work/log"
  rmdir "$work"
}
trap cleanup_core_fixture EXIT
initdb -D "$work/db" -A trust -U postgres >/dev/null
pg_ctl -D "$work/db" -o "-k $work -c listen_addresses='' " -l "$work/log" start
psql -X -q -h "$work" -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA storage;
CREATE TABLE storage.objects(bucket_id text,name text);
\i supabase/bootstrap/core.sql
\i supabase/verification/core_regression.sql
SQL
