"""Reconstruct a synthetic local baseline; never accepts a remote database URL."""
from pathlib import Path
import subprocess, sys
root=Path(__file__).resolve().parents[2]
container=sys.argv[1] if len(sys.argv)>1 else 'qsp-210-db'
database=sys.argv[2] if len(sys.argv)>2 else 'quran_release'
if not container.startswith('qsp-210-') or not database.startswith('quran_'):
    raise SystemExit('Only the isolated lifecycle test container/database is accepted')
cmd=['docker','--host=unix:///var/run/docker.sock','exec','-i',container,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres','-d',database]
files=[root/'tests/guardian-security-foundation-bootstrap.sql',root/'tests/demo-mode-storage-bootstrap.sql',root/'tests/academic-lifecycle/platform-stubs.sql']
for p in sorted((root/'supabase').glob('[0-9][0-9][0-9]_*.sql')):
    if p.name.startswith(('003_', '090_', '091_', '068_guardian')): continue
    files.append(p)
    if p.name.startswith('001_'): files.append(root/'supabase/seed.sql')
    if p.name.startswith('016_'): files.append(root/'tests/guardian-security-foundation-fixture.sql')
    if p.name.startswith('084_'):
        files.extend(sorted((root/'tests/academic-lifecycle').glob('baseline-*.sql')))
files+=sorted((root/'supabase').glob('20*.sql'))
files+=sorted(p for p in (root/'supabase/migrations').glob('*.sql') if 'schedule' not in p.name)
for p in files:
    sql=p.read_text()
    # Roles belong to the cluster. This permits independent databases in the
    # same disposable container; no authorization helpers are mocked.
    if p.name=='guardian-security-foundation-bootstrap.sql':
        sql=sql.replace('create role anon nologin;',"do $$begin create role anon nologin;exception when duplicate_object then null;end$$;")
        sql=sql.replace('create role authenticated nologin;',"do $$begin create role authenticated nologin;exception when duplicate_object then null;end$$;")
        sql=sql.replace('create role service_role nologin bypassrls;',"do $$begin create role service_role nologin bypassrls;exception when duplicate_object then null;end$$;")
    result=subprocess.run(cmd,input=sql,text=True,capture_output=True)
    if result.returncode:
        print('FAIL',p.relative_to(root),result.stdout[-2000:],result.stderr);sys.exit(1)
    print('PASS',p.relative_to(root),flush=True)
print('SYNTHETIC SCHEMA READY: no production data, no external delivery, no scheduled jobs')
