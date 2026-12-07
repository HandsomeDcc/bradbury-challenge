#!/usr/bin/env bash
# Helper for the Supabase Management API. Reads the personal access token from
# /workspace/secrets/supabase.env (never printed, never committed).
#   scripts/sb.sh sql path/to/file.sql        run a SQL file on the project database
#   scripts/sb.sh query "select 1"            run an inline query
#   scripts/sb.sh auth-get                    show non-secret auth settings
#   scripts/sb.sh auth-urls SITE_URL [EXTRA_REDIRECT ...]   set Site URL and the redirect allow-list (each EXTRA also gets a /** twin)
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
  auth-urls)
    site="$2"; shift 2
    body=$(SITE="$site" python3 - "$@" <<'EOPY'
import json, os, sys
site = os.environ["SITE"]
urls = []
def add(u):
    if u not in urls: urls.append(u)
for u in [site] + sys.argv[1:]:
    base = u.rstrip("/") + "/"
    add(base); add(base + "**")
for u in ["http://localhost:8765/", "http://127.0.0.1:8765/", "http://localhost:8765/**", "http://127.0.0.1:8765/**"]:
    add(u)
print(json.dumps({"site_url": site, "uri_allow_list": ",".join(urls)}))
EOPY
)
    call PATCH "$BASE/config/auth" "$body" >/dev/null && "$0" auth-get;;
  *) echo "usage: $0 sql FILE | query SQL | auth-get | auth-urls SITE [EXTRA...]" >&2; exit 2;;
esac
echo
