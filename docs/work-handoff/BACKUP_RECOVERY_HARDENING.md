# Recovery hardening — historical v1 coverage and release gates

For v2 scope, evidence and operating instructions, see the [current recovery runbook](../school-backup-recovery-runbook.md).

Read-only production metadata comparison on 2026-12-10 against main 478b059caa20774f1b80f3d4e59f8c6ed8d81ff0: 71 public relations have a school_id column; the v1 export explicitly includes 46 of them; 25 are not in that allowlist. The attached manifest is a dated schema snapshot, not a live inventory. It does not enumerate non-school_id relations, private schemas, storage objects, or auth identities.

Eleven operational relations are V2 candidates, subject to exact field/secret classification, dependencies, RLS and permissions review. Four sync/import/notification relations require separate review because replay, audit and sensitive payload semantics must be preserved. Ten administrative or sensitive relations are not ordinary school export candidates. Exclusions do not mean that platform-level disaster recovery may ignore them.

V1 exports selected rows and document paths, not the binary objects. It is an unencrypted JSON download with a SHA-256 integrity check, not a complete disaster recovery package. The UI now describes these limits before download. Existing v1 format and read-only validator remain unchanged; do not reinterpret a valid v1 file as a full backup.

## Required recovery work, in order
1. Inventory all schemas, storage object types, relationships and newer feature tables. Classify field sensitivity, platform ownership and replay constraints; do not blindly export all school_id relations.
2. Design a versioned v2 manifest and preserve v1 read-only validation. Freeze the export/validation schema contract and test missing/extra/foreign-tenant rows and secrets.
3. Add safe consistent snapshots, paginated export and independent encrypted object storage with a separate access and retention policy. Never store credentials or auth tokens in school exports. Do not create a paid service without approval.
4. Rehearse isolated restoration with synthetic school, compare row counts, cross-tenant permissions, financial totals, attendance, learning targets, staff schedules, and binary document/photo checksum coverage. Never overwrite production as a test.
5. Set proposed RPO <= 24 hours, RTO <= 4 hours and measure recovery time before claiming either objective is met. Add periodic restore drills and documented rollback.

No production database mutation, backup download, real record inspection, storage change, automatic schedule, or restore occurred during this assessment. The v2 exporter and actual disaster recovery remain pending.

## V1 completeness guard (2026-12-11)
The manual exporter now requests exact counts and rejects any truncated or uncounted table response before marking the snapshot ready. Referenced profiles and permissions are read in bounded batches (100 IDs), with exact membership checks. The exporter rejects files beyond the existing 50 MiB import limit. This is fail-closed protection, not large-table pagination or an atomic cross-table snapshot. Large schools above the configured API limit may now receive a generation failure rather than an incomplete download. Full consistent V2 export, storage binaries, encryption, and recovery rehearsal are still required. No live backup or restore was performed.

## Keyset pagination (2026-12-11)
Read-only catalog inspection confirms all 46 v1 relations use a single id primary key except official_receipt_counters (school_id). Export now walks these keys in bounded pages, checks tenant, monotonic UUID keys and exact remaining counts, and rejects empty incomplete pages or observed count changes. This supports schools above the API row cap. It is not a transactionally consistent snapshot: concurrent updates or balanced inserts/deletes can still evade count checks. No production export or restore was performed. Full Edge integration and isolated recovery rehearsal are required.

## Local encrypted downloads (2026-12-11)
The client preserves compact JSON serialization used for the registry checksum. Optional encrypted downloads default on and use a versioned binary envelope QOSBK001 with random 16-byte salt, random 12-byte IV, PBKDF2-SHA256 (600,000 iterations), AES-256-GCM and authenticated header. Password is used locally and not sent to the Edge function. The dry-run decrypts locally and checks the original v1 JSON. Plain JSON remains an explicitly warned compatibility option. This does not encrypt server snapshots, add binary document coverage, make exports transactionally consistent, or implement database restore. Password loss makes the encrypted file unrecoverable; test encrypted-file download and validation with synthetic data before release. Legacy pretty-printed files may still mismatch the registry and are not silently accepted.

## Unified read-only validation (2026-12-11)
Browser and server-side validation now share one pure structural validator. It rejects absent or duplicate referenced profiles and permissions, absent/duplicate table primary keys and document manifest discrepancies. The UI exposes validation reason codes. This is a structural preflight, not a restore engine or verification of binary object presence. Existing checksum and tenant gates remain unchanged.

## Core reference preflight (2026-12-11)
26 selected single and composite FK relationships were verified from pg_constraint metadata (no school rows read). The read-only validator indexes exported parent rows and detects unresolved non-null references and incorrect branch/class tuples for attendance, Quran records, documents, roles and core financial records. Nullable and omitted fields are not treated as schema-complete; all required-column, trigger, FK, unique, storage and audit validation still belongs to an isolated database rehearsal. No actual restore, database change or storage copy was performed.
