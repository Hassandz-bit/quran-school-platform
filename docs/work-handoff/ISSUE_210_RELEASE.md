# Academic lifecycle release — issue 210

This procedure supersedes the draft-only gates in the older December 11 handoff. The existing PR is [#209](https://github.com/Hassandz-bit/quran-school-platform/pull/209); no replacement development task is needed. File/photo backup expansion and Android releases remain outside scope.

## Release contents and ordering

Apply the versioned `academic_substitution_release` migration first, followed by `safe_academic_deletion_release`. Both are transactional. Deploy the web commit only after both are installed and verified. The capability RPC is created by the second migration; new controls stay hidden if it is absent, unavailable or disabled. Existing native clients never display these controls.

The first migration preserves the signatures of the attendance batch, memorization trigger and paper-import RPC. It also qualifies the existing attendance update's `session_id` column so the RPC's output parameter cannot cause an ambiguous-column failure when a teacher edits a saved record. Paper import retains its existing implementation behind a private, transaction-bound context; ordinary administrative academic writes are denied. Assigned teachers retain their normal scoped workflow. A substitute must have a valid, bounded assignment, current absence evidence, active membership and matching schedule at the time of each write. Both the original teacher identity and actual actor remain auditable. Expiry uses the database wall clock after lock acquisition, not a client timestamp. Replay of an already completed operation returns its receipt without creating another write.

The second migration permits deletion only through a reasoned, authorized RPC for unused students, teachers, classes and non-main branches. It checks every incoming FK, including cascade/SET NULL, and the fixed inventory of historical JSON, import, audit, document and storage references. Parent row locks protect FK races. Historical/storage table locks protect the recheck; identifier tombstones reject a losing historical writer after deletion. Deleted identifiers cannot be reused. Ordinary clients cannot forge the private deletion context or access audit tables. Existing definer cleanup/import rollback functions cannot bypass the parent triggers; a denied cleanup rolls back its entire transaction. Archive used entities instead.

## Locking, permissions and compatibility

- Public RPCs have explicit `authenticated` grants, no anonymous execution. Private schemas, functions and tables revoke client access and private tables have RLS enabled. Mutation guards also cover legacy definer and direct-table writes.
- Session advisory locks serialize writes, issuance and revocation. Row locks cover authority, absence, assignment and timetable changes; authorization is checked again after waiting. Per-recipient locks prevent overlapping grants. Concurrent revocation can deny a waiting write, never widen access.
- PostgreSQL READ COMMITTED is required for these mutations (also the PostgREST default). Stale repeatable-read/serializable snapshots fail closed. A deadlock/lock timeout rolls back the operation and may be retried after refreshing permissions and data. Deletion limits lock waits to 1.5 seconds and may briefly contend with history/storage writers.
- The browser retains an open substitute draft in memory after revocation/expiry/network interruption, disables saving and explains how to review it. Substitute work is never queued for automatic offline replay. Reloading/leaving the page discards that in-memory draft. Regular teacher offline replay remains subject to server authorization.
- The ordinary/native legacy RPC contract is exercised by SQL tests. A physical Android APK/device and hosted push delivery are not tested or changed in this release. No Android build, synchronization or publication is part of the procedure.

## Reproducible gates

Run `pnpm build` and `pnpm test:academic-lifecycle`. See [the harness documentation](../../tests/academic-lifecycle/README.md) for prerequisites, loopback isolation and logs. The full build includes Node/runtime tests, TypeScript, OCR smoke tests and production web compilation. The lifecycle harness replays the schema from scratch, runs eleven rolled-back SQL suites, real concurrent transactions and authenticated browser workflows against real PostgREST/RLS with synthetic JWT users.

The original unmodified draft pair was rehearsed first. Independent connections exposed historical/storage deletion races; the versioned migrations close those races. Browser acceptance additionally covers direct navigation after login, ordinary teacher saving, administrative read-only behavior, mandatory deletion reasons, stale references and retained substitute input. Do not substitute a prior preview's success for the exact final commit's checks.

Recorded local acceptance on 2026-12-12: **675 Node tests, 108 runtime tests, TypeScript, OCR smoke and Vite production build passed** (the build also reruns its 29 memorization-interface and 16 database tests). The clean PostgreSQL 17 harness passed **11 SQL suites, 16 independent-transaction scenarios and 8 browser workflow groups**. Original draft rehearsal was 10/10 suites before the release-specific assertions were added. The only build warning was the existing large-chunk warning. GitHub Actions were not rerun.

Supabase recorded the two production migrations below. The SHA-256 digests of the stored statements match the SQL tested at `5275722dbbc69d16e28e55ac5f3b7bc33f50abca`. The repository filenames use the recorded versions. Do not reapply them.

| Migration | SHA-256 |
| --- | --- |
| `20261212202824_academic_substitution_release` | `da3e4634399035eb9616c9f7fedf6445f84d296c85427ba3d447ef93a4bd33e8` |
| `20261212202840_safe_academic_deletion_release` | `df44e20819d4aabec165fc0fff8bc267296a8a358626a9b699602c44de08ff5f` |

Production metadata verification confirmed both capabilities are enabled. All 11 new public RPCs grant execution to authenticated users and deny anonymous execution. No private helper is executable by either client role. All seven private tables have RLS enabled and deny direct client access. The 27 historical relations and storage have active reference guards. No client role has direct DELETE or TRUNCATE on the four parent tables. The security advisor reports no errors. The 11 new warnings identify authenticated SECURITY DEFINER RPCs, and the seven new informational findings identify the deliberately inaccessible private tables.

## Production activation

1. Recheck PR head and `main`; preserve any upstream changes. Production preflight was PostgreSQL 17.6 through migration `20261210084928` (`117_role_scoped_background_web_push`), with no academic lifecycle schemas/RPCs. Recheck immediately before activation. Compare replaced production function definitions and the historical reference inventory with the reviewed files.
2. Apply the two reviewed SQL files through the authorized Supabase migration tool to project `dexquxtymmoyfzehjicf`. A prior approval rejection is not permission to use another mechanism. If approval review rejects activation, keep the PR unmerged and state the specific blocked action and required approval. Do not delete or copy real student/teacher records for a smoke test.
3. Read back migration history, new function signatures/grants, RLS, trigger inventory and release flags. The tool assigns migration versions; align local filenames with those recorded versions without changing the tested SQL bodies. Review security advisors against the preflight baseline; new authenticated API-definer warnings and private deny-all RLS tables must be explained by explicit ACLs, not made broadly accessible.
4. Push the validated existing PR branch, mark #209 ready and merge at its exact expected head. Do not manually rerun GitHub Actions or add paid services. Verify Vercel project `prj_E1c69Y9hdTpGj46q4A1yCKyAZUD0` reports production READY for the resulting exact `main` SHA, and the production domain serves that deployment. Use only read-only smoke checks.
5. Record the final `main` SHA, production deployment ID/URL, migration IDs and actual check results in the PR/issue closure. Close #210 only after production verification.

## Operational rollback

Use the authorized migration/SQL mechanism to disable both new capabilities while retaining audit, tombstones, records and constraints:

```sql
begin;
set local lock_timeout = '5s';
update academic_private.release_control
set substitution_enabled = false, deletion_enabled = false
where singleton;
notify pgrst, 'reload schema';
commit;
```

In-flight operations serialize on this control row. Once committed, no new substitute authority or physical deletion is allowed. Capability polling hides the tools; server guards remain authoritative immediately. Ordinary assigned-teacher access remains available, and an inactive substitution no longer suppresses it. This rollback is covered by the isolated release assertions. Preserve the private schemas and guards: dropping them or restoring permissive old functions would restore bypasses and lose evidence.

If a web rollback is also needed, select the last known good production Vercel deployment and verify its SHA before promoting it. Retain the disabled database safeguards. The pre-release production baseline was `dpl_CsYzrjD1R5ze7QPLHrA9L3QdLSxP`, SHA `d06f95695601d0585a5495c2e184bc28613ceed0`; recheck it before use. Re-enable only after fixing and rerunning the failed gates.
