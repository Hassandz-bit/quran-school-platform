#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."

# This harness owns a disposable, loopback-only database. It never accepts a
# production URL, uses no real accounts and cannot send external notifications.
qa_work="${QOS_QA_WORK:-$PWD/work/academic-lifecycle}"
mkdir -p "$qa_work"
export QOS_QA_FIXTURE="$qa_work/browser-fixture.json"
export QOS_QA_SCREENSHOT="$qa_work/browser-failure.png"
docker_cmd=(docker --host=unix:///var/run/docker.sock)
for qa_name in qsp-210-db qsp-210-rest; do
  if "${docker_cmd[@]}" container inspect "$qa_name" >/dev/null 2>&1; then
    echo "Refusing to replace existing container $qa_name. Stop its owner first." >&2
    exit 1
  fi
done
if "${docker_cmd[@]}" network inspect qsp-210-network >/dev/null 2>&1; then
  echo 'Refusing to replace existing qsp-210-network.' >&2
  exit 1
fi
gateway_pid=''
vite_pid=''
cleanup() {
  [[ -z "$gateway_pid" ]] || kill "$gateway_pid" 2>/dev/null || true
  [[ -z "$vite_pid" ]] || kill "$vite_pid" 2>/dev/null || true
  "${docker_cmd[@]}" rm -f qsp-210-rest qsp-210-db >/dev/null 2>&1 || true
  "${docker_cmd[@]}" network rm qsp-210-network >/dev/null 2>&1 || true
}
trap cleanup EXIT
"${docker_cmd[@]}" network create qsp-210-network >/dev/null
"${docker_cmd[@]}" run -d --name qsp-210-db --network qsp-210-network \
  -e POSTGRES_PASSWORD=local-synthetic-only -e POSTGRES_DB=quran_release \
  -p 127.0.0.1:55432:5432 postgres:17-alpine >/dev/null
for ((i=0; i<60; i++)); do
  if "${docker_cmd[@]}" exec qsp-210-db pg_isready -h 127.0.0.1 -U postgres -d quran_release >/dev/null 2>&1; then break; fi
  sleep 1
done
python3 tests/academic-lifecycle/bootstrap.py >"$qa_work/schema.log" 2>&1
echo 'PASS clean PostgreSQL 17 migration replay'
node tests/academic-lifecycle/sql-suites.mjs | tee "$qa_work/sql.log"
node tests/academic-lifecycle/concurrency.mjs | tee "$qa_work/concurrency.log"
node tests/academic-lifecycle/browser-seed.mjs
"${docker_cmd[@]}" exec -i qsp-210-db psql -X -v ON_ERROR_STOP=1 -U postgres -d quran_release \
  < tests/academic-lifecycle/rest-bootstrap.sql >"$qa_work/rest-bootstrap.log" 2>&1
"${docker_cmd[@]}" run -d --name qsp-210-rest --network qsp-210-network \
  -p 127.0.0.1:55433:3000 \
  -e PGRST_DB_URI=postgres://postgres:local-synthetic-only@qsp-210-db:5432/quran_release \
  -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon \
  -e PGRST_JWT_SECRET=local-only-synthetic-jwt-secret-at-least-32-chars \
  postgrest/postgrest:v14.3 >/dev/null
node tests/academic-lifecycle/auth-gateway.mjs >"$qa_work/auth.log" 2>&1 &
gateway_pid=$!
VITE_SUPABASE_URL=http://127.0.0.1:55434 VITE_SUPABASE_PUBLISHABLE_KEY=synthetic-local-only \
  node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173 --strictPort >"$qa_work/vite.log" 2>&1 &
vite_pid=$!
for ((i=0; i<60; i++)); do
  if curl -fsS http://127.0.0.1:5173/login >/dev/null && curl -fsS http://127.0.0.1:55433/ >/dev/null; then break; fi
  sleep 1
done
node tests/academic-lifecycle/browser.mjs | tee "$qa_work/browser.log"
echo "PASS lifecycle release acceptance. Logs: $qa_work"
