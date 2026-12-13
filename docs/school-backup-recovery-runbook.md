# School recovery v2 · #97

## School administrator

Open **النسخ الاحتياطي والاسترجاع** at `/backups`. The encrypted cloud section comes first. Select **إنشاء نسخة بالصور والملفات** to create a snapshot. Review its date, status, file count and expiration. A ready copy can be downloaded using **تنزيل مشفّر**. Choose a password of at least 12 characters and keep it separately. The password stays in the browser and cannot be recovered. Keep the downloaded file and a trusted copy of the registered SHA-256 outside the project.

Select a downloaded file in the verification panel to authenticate its contents and compare the encrypted index digest with the school registry. A missing registry produces a warning. A mismatched registry, wrong password, truncated archive, unexpected column, invalid relationship or modified file fails validation. An expired cloud copy can still be verified locally against its retained digest. Legacy JSON and QOSBK001 downloads remain available as explicitly partial exports. They cannot be submitted to the v2 recovery executor.

**نسخ تلقائي كل يوم** enrolls only the current school. It defaults off. The credential authorizing enrollment must remain an active school administrator. Cron checks eligible schools every five minutes, creating at most one scheduled snapshot for a school per UTC day. Expired objects are removed through the Storage API after seven days. Audit rows and hashes remain. Manual creation is limited to one successful copy per school per five minutes. Review failures in the history and retry once their source is fixed.

## What is protected

The service reads one PostgreSQL MVCC snapshot. The fixed projections and foreign-key manifest are in `supabase/functions/school-recovery/schema.ts`. They cover 57 public school-owned relations, school details, referenced profile and permission fields, nine excellence relations and three academic audit/substitution relations. Capture includes active references to student photos, school documents, school logos and committed paper archives. The digest embedded in a paper path identifies the input scan. The actual stored raster has its own SHA-256.

A missing referenced file fails creation. File inventory and versions are checked again before publication. A captured row set has a 20 MiB UTF-8 limit. File limits follow the four buckets (5, 10, 1 and 20 MiB respectively). Uploads use individually authenticated AES-256-GCM parts. Associated data binds school UUID, snapshot UUID and part index. The hash in the registry covers the exact encrypted index. That index contains the native JSON text, counts and every binary digest. Parts are read back before publication. A worker that times out leaves no ready copy. Stalled work is marked failed after 15 minutes and incomplete prefixes are cleaned up. A short-lived signed URL authorizes only a specific encrypted object for three minutes.

Excluded data includes passwords, Auth identities and credentials, push endpoints and private keys, invitations, operational queues and replay tokens, raw imports, subscription/payment administration, platform settings, backup internals and unreferenced storage debris. The school package is not a database-wide or authentication backup. Platform disaster recovery requires separate database and identity recovery procedures. This release does not change the managed Supabase plan or promise a measured RPO or RTO.

## Recovery approval

1. The school administrator selects **فحص ومقارنة**. The service rechecks the manifest and every stored object and reports missing, different and additional rows and changed/missing files. A comparison creates an audit entry without modifying school data.
2. The administrator may request missing items only. Protected authority records, private histories, notifications, identifiers barred by safe deletion and conflicting existing records cannot be overwritten. Existing extra rows are preserved. A registered cloud copy is the only allowable online source. A local file cannot inject rows into the application.
3. A separate active platform owner reviews the request under `/platform-owner`. The owner checks the school, requester, snapshot date and differences, then confirms or declines. The request expires in 24 hours. Changes since review require a fresh comparison. Repeated approved requests cannot execute twice.
4. The executor creates and verifies a pre-restore backup first. A pre-existing missing file is explicitly recorded as missing in this safety copy. It cannot be silently downloaded as complete. File inserts are create-only, never overwrites. Database writes use a single locked transaction with the existing constraints and triggers enabled. The final row sets must equal the union of the safety and source rows. Any discrepancy rolls back the entire database transaction. Storage and PostgreSQL are separate services. A verified file created before a database failure can remain. Recompare before retrying, never mass-delete restored files.
5. The audit is in `school_backup_events`. Review the safety snapshot ID, missing totals, school permissions, attendance and financial balances. A trigger-protected or conflicting recovery goes through offline review, without disabling safeguards or replaying authority records.

## Isolated extraction when the cloud copy is unavailable

Use the same application schema on a **local**, isolated PostgreSQL database named `quran_isolated`. Node 24, pnpm dependencies and the original encrypted portable file are required. Provide the password through a local secret manager as `QOS_RECOVERY_PASSWORD`, with normal PGUSER/PGPASSWORD and optionally `QOS_RECOVERY_PORT`. Do not place passwords on the command line or in Git.

```sh
node --experimental-strip-types scripts/recover-school-offline.mjs ARCHIVE SCHOOL_UUID TRUSTED_INDEX_SHA256 NEW_DIRECTORY
```

The extractor validates the entire package, requires the registered digest and creates a new private schema and restricted directory. It populates typed recovery tables in dependency order using PostgreSQL's native numeric conversion. Files are materialized only under the fresh directory with verified tenant paths. No public table, role or auth identity is replaced. Inspect the result before any subsequent reconciliation. An interrupted extraction can leave a partial local directory. Keep it private and retry with a new empty destination.

## Operations

- Deploy the versioned `school_recovery_v2` migration and the `school-recovery` Edge function before the web release. The old manual endpoint is independent. Auth validates bearer sessions before any service access. The separate Cron entry requires the random Vault worker credential. The RPC grants execution only to the backend service role. Vault stores the root key, worker credential and approved project endpoint. Retain the root key for the lifetime of the cloud copies.
- The default destination is the private `school-recovery-v2` Supabase Storage bucket in the application project. This is not an independent off-site copy. Keep portable downloads outside that project. For a separate Supabase Storage project, provision a private bucket of that exact name with no client policies, configure `SCHOOL_RECOVERY_STORAGE_URL` and `SCHOOL_RECOVERY_STORAGE_KEY` only in the Edge secret manager and rehearse with synthetic files before enrollment. Do not change a remote destination until its snapshots have expired. No public asset bucket is used.
- To pause automated creation, disable enrollment for the school. For an emergency outage pause `qos97-recovery` through Cron and disable the recovery Edge endpoint. Resume cleanup when safe. Never drop Vault keys, the private bucket or the registry to roll back a web release.
- Rehearse with `QOS_BROWSER=1 pnpm test:recovery`, then `pnpm build`. The lab creates throwaway PostgreSQL 17 databases, uses real SQL, PostgREST and Chromium, a synthetic sign-in gateway, inert Cron/Vault substitutes and in-memory object stores. It tests permissions, missing files, integrity, wrong passwords, stale approval, scheduling, retention and independent extraction. It does not use live school records, or test a live restore. Repeat after schema or storage-policy changes.
