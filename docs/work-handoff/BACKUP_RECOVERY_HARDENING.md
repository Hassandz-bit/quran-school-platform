# Recovery hardening — current coverage and release gates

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
