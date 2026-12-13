#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
dock=(docker --host=unix:///var/run/docker.sock)
box=qsp-210-recovery97
# bootstrap.py accepts only this family of local container names.
"${dock[@]}" run -d --name "$box" -p 127.0.0.1:55435:5432 -e POSTGRES_PASSWORD=synthetic97 -e POSTGRES_DB=quran_recovery postgres:17-alpine >/dev/null
network_id=''
api_id=''
gateway=''
vite=''
cleanup() {
  if [[ -n "$gateway" ]]; then kill "$gateway" 2>/dev/null || true; fi
  if [[ -n "$vite" ]]; then kill "$vite" 2>/dev/null || true; fi
  if [[ -n "$api_id" ]]; then "${dock[@]}" rm -fv "$api_id" >/dev/null; fi
  "${dock[@]}" rm -fv "$box" >/dev/null
  if [[ -n "${network_id:-}" ]]; then "${dock[@]}" network rm "$network_id" >/dev/null; fi
}
trap cleanup EXIT
for i in {1..45}; do
 if "${dock[@]}" exec "$box" pg_isready -h 127.0.0.1 -U postgres -d quran_recovery >/dev/null; then break; fi
 sleep 1
done
python3 tests/academic-lifecycle/bootstrap.py "$box" quran_recovery
pg=("${dock[@]}" exec -i "$box" psql -X -v ON_ERROR_STOP=1 -U postgres -d quran_recovery)
"${pg[@]}" < tests/recovery97/vault.sql
"${pg[@]}" < tests/recovery97/seed.sql
"${pg[@]}" < tests/official-receipts-fixture.sql
"${pg[@]}" -c 'create database quran_isolated template quran_recovery'
if [[ "${QOS_BROWSER:-}" == 1 ]]; then
  network_id=$("${dock[@]}" network create "recovery-test-$$")
  "${dock[@]}" network connect "$network_id" "$box"
  "${pg[@]}" < tests/academic-lifecycle/rest-bootstrap.sql
  api_id=$("${dock[@]}" run -d --network "$network_id" -p 127.0.0.1:55433:3000 \
   -e PGRST_DB_URI="postgres://postgres:synthetic97@$box:5432/quran_recovery" \
   -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon \
   -e PGRST_JWT_SECRET=local-only-synthetic-jwt-secret-at-least-32-chars postgrest/postgrest:v14.3)
  node tests/academic-lifecycle/auth-gateway.mjs &
  gateway=$!
  VITE_SUPABASE_URL=http://127.0.0.1:55434 VITE_SUPABASE_PUBLISHABLE_KEY=synthetic-local-only \
   node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173 --strictPort &
  vite=$!
  for i in {1..30}; do
   if curl -fs http://127.0.0.1:5173/login >/dev/null && curl -fs http://127.0.0.1:55433/ >/dev/null; then break; fi
   sleep 1
  done
  kill -0 "$gateway" "$vite"
fi
node --experimental-strip-types tests/recovery97/integration.mjs
