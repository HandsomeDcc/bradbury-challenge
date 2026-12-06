#!/usr/bin/env bash
# Helper for the Supabase Management API. Reads the personal access token from
# /workspace/secrets/supabase.env (never printed, never committed).
#   scripts/sb.sh sql path/to/file.sql        run a SQL file on the project database
#   scripts/sb.sh query "select 1"            run an inline query
#   scripts/sb.sh auth-get                    show non-secret auth settings
set -euo pipefail
ENV_FILE="${SUPABASE_ENV_FILE:-/workspace/secrets/supabase.env}"
set -a; . "$ENV_FILE"; set +a
BASE="https://api.supabase.com/v1/projects/$SUPABASE_PROJECT_REF"
call() { curl -sS -X "$1" "$2" -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" -H "Content-Type: application/json" ${3:+-d "$3"}; }
case "${1:-}" in
  sql)   call POST "$BASE/database/query" "$(python3 -c 'import json,sys;print(json.dumps({"query":open(sys.argv[1]).read()}))' "$2")";;
  query) call POST "$BASE/database/query" "$(python3 -c 'import json,sys;print(json.dumps({"query":sys.argv[1]}))' "$2")";;
  auth-get) call GET "$BASE/config/auth" | python3 -c "
import json,sys; d=json.load(sys.stdin)
for k in ['site_url','uri_allow_list','disable_signup','mailer_autoconfirm','password_min_length','password_hibp_enabled','rate_limit_email_sent','external_anonymous_users_enabled']: print(k,'=',d.get(k))";;
  *) echo "usage: $0 sql FILE | query SQL | auth-get" >&2; exit 2;;
esac
echo
