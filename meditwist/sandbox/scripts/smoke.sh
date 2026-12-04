#!/usr/bin/env bash
# Smoke test of a running sandbox: health, security headers, entry with an access code, persona,
# search, pathway view, antiforgery refusal and the rate limit.
#   sandbox/scripts/smoke.sh https://localhost sandbox/.codes/harbourview.txt
# The last check uses up the entry limit (5 per minute per address): wait a minute before running it again.
# Uses -k because the default TLS mode is Caddy's internal CA. The code is read from the file and never printed.
set -uo pipefail
BASE="${1:?base url}"; CODE="$(tr -d '\r\n' < "${2:?code file}")"
J="$(mktemp)"; trap 'rm -f "$J"' EXIT
C=(curl -sk -c "$J" -b "$J")
pass=0; fail=0
check() { if [[ "$2" == "$3" ]]; then echo "PASS  $1"; pass=$((pass+1)); else echo "FAIL  $1 (got '$2', want '$3')"; fail=$((fail+1)); fi; }
field() { sed -n "s/.*\"$1\":\"\([^\"]*\)\".*/\1/p"; }

check "GET /health/ready" "$("${C[@]}" -o /dev/null -w '%{http_code}' "$BASE/health/ready")" 200
H="$("${C[@]}" -D - -o /dev/null "$BASE/")"
check "CSP header"         "$(grep -ci "^content-security-policy: default-src 'self'" <<<"$H")" 1
check "X-Robots-Tag"       "$(grep -ci '^x-robots-tag: noindex' <<<"$H")" 1
check "robots.txt disallows all" "$("${C[@]}" "$BASE/robots.txt" | grep -c '^Disallow: /$')" 1
check "index.html revalidated" "$(grep -ci '^cache-control: no-cache' <<<"$H")" 1
HOST="$(sed -E 's#^https?://([^/:]+).*#\1#' <<<"$BASE")"
if [[ "$HOST" =~ ^(localhost|127\.0\.0\.1)$ ]]; then
  # ASP.NET Core leaves localhost out of HSTS on purpose; integration tests check the header for a real name.
  check "HSTS not pinned on localhost" "$(grep -ci '^strict-transport-security' <<<"$H")" 0
else
  check "HSTS"             "$(grep -ci '^strict-transport-security: max-age=31536000' <<<"$H")" 1
fi
check "API needs session"  "$("${C[@]}" -o /dev/null -w '%{http_code}' "$BASE/api/me")" 401
T="$("${C[@]}" "$BASE/api/antiforgery" | field token)"
check "enter with code"    "$("${C[@]}" -o /dev/null -w '%{http_code}' -H 'content-type: application/json' -d "{\"code\":\"$CODE\",\"noticeAccepted\":true}" "$BASE/sandbox/enter")" 200
PH="$(mktemp)"; trap 'rm -f "$J" "$PH"' EXIT
R="$("${C[@]}" -D "$PH" -H 'content-type: application/json' -H "X-XSRF-TOKEN: $T" -d '{"persona":"doctor"}' "$BASE/sandbox/persona")"
T="$(field antiforgeryToken <<<"$R")"
check "persona doctor"     "$(field personaCode <<<"$R")" doctor
SC="$(grep -i '^set-cookie: __Host-meditwist=' "$PH" | tr 'A-Z' 'a-z')"
check "session cookie flags (secure, httponly, samesite=strict, path=/)" \
  "$(grep -c 'secure' <<<"$SC")$(grep -c 'httponly' <<<"$SC")$(grep -c 'samesite=strict' <<<"$SC")$(grep -c 'path=/' <<<"$SC")" 1111
check "search sepsis"      "$("${C[@]}" "$BASE/api/search?q=sepsis" | grep -c 'illustrative')" 1
check "pathway list"       "$("${C[@]}" -o /dev/null -w '%{http_code}' "$BASE/api/pathways")" 200
check "POST without token refused" "$("${C[@]}" -o /dev/null -w '%{http_code}' -H 'content-type: application/json' -d '{}' "$BASE/api/changes/classify")" 400
check "leave"              "$("${C[@]}" -o /dev/null -w '%{http_code}' -X POST -H "X-XSRF-TOKEN: $T" "$BASE/sandbox/leave")" 204
codes=""; for i in 1 2 3 4 5 6; do codes+="$("${C[@]}" -o /dev/null -w '%{http_code}' -H 'content-type: application/json' -d '{"code":"nosuch-ABCD-EFGH-JKMN","noticeAccepted":true}' "$BASE/sandbox/enter") "; done
check "rate limit (wrong codes)" "$(awk '{print $NF}' <<<"$codes")" 429
echo "$pass passed, $fail failed"
[[ $fail -eq 0 ]]
