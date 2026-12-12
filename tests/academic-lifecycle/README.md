# Isolated academic lifecycle acceptance

Run `pnpm install --frozen-lockfile`, then `pnpm test:academic-lifecycle` from the repository root. Requirements: Node 24, pnpm 10.4.1, Python 3, Docker at `/var/run/docker.sock`, curl and Chromium (`CHROMIUM_PATH` may override `/usr/bin/chromium`). Ports 5173 and 55432–55434 must be free.

The runner creates **disposable local** PostgreSQL 17 and PostgREST 14 containers. It refuses to overwrite existing named containers/networks, destroys only its own resources on exit, and keeps logs under ignored `work/academic-lifecycle/` (`QOS_QA_WORK` overrides the directory). No production URL or credentials are accepted. Every fixture is synthetic. Browser requests are restricted to loopback.

`bootstrap.py` replays the existing schema and versioned release migrations. The three `baseline-08*.sql` files contain schema-only definitions of the applied 085–087 production migrations, filling gaps in the historical source sequence. `platform-stubs.sql` disables outbound HTTP, Vault secrets and scheduled jobs in this disposable database. It does not replace academic authorization, RLS, transaction locking or constraints. Historical cron migrations are omitted. An obsolete, superseded guardian SQL file is excluded; the applied 085 definition supplies its corrected behavior.

The authentication gateway issues test JWTs for four fixed synthetic users. The browser uses the actual application, REST endpoints, signed JWT role switching, PostgreSQL RLS and RPCs. This is **not** an acceptance test of hosted Supabase Auth or a physical Android device. The missing-migration browser scenario alone stubs the capability RPC with 404.

The runner executes:

1. Clean migration replay.
2. Eleven SQL suites, each in a separate rolled-back transaction: permissions, normal/legacy teacher paths, substitutions, follow-up, paper import, scope edges, authenticated role, wall-clock expiry, offline replay, deletion and release/rollback ACLs.
3. Independent concurrent database connections synchronized by observed PostgreSQL lock waits: revocation/expiry, teacher return, membership/timetable changes, issuance authority, overlapping assignments, deletion versus FK/history/storage writers in both orders, stale snapshots and legacy deletion bypass.
4. Chromium workflows: assignment and schedule confirmation; attendance, memorization, revision and assessment; idempotent replay; offline/revoked draft retention; safe deletion and blocked history; ordinary teacher save; administrator read-only access; capability absence.

Run the repository's complete `pnpm build` separately. It includes Node tests, runtime tests, TypeScript, OCR smoke checks, the production web build and whitespace validation. No GitHub Actions rerun is needed.
