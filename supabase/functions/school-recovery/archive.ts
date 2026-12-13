import { columns, references } from "./schema.ts";
export type Bytes = Uint8Array<ArrayBuffer>;
export type Row = Record<string, unknown>;
export type Source = { schoolId: string; tables: Record<string, Row[]>; objects: SourceFile[] };
export type SourceFile = {
  bucket: string;
  path: string;
  id: string | null;
  version: string | null;
  updated: string | null;
  size: string | null;
  etag: string | null;
};
export type Entry = { hash: string; type: string; bytes: number; missing?: boolean };
export type Manifest = {
  format: "quranos-school-backup";
  formatVersion: 2;
  snapshot: string;
  school: string;
  created: string;
  source: string;
  files: Entry[];
  counts: Record<string, number>;
};
export type Ticket = { school: string; snapshot: string; key: string; hash: string };
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const digest = /^[a-f0-9]{64}$/;
const text = new TextEncoder();
const limits: Record<string, number> = {
  "school-documents": 10,
  "school-logos": 1,
  "student-photos": 5,
  "paper-followup-archive": 20,
};
export function ensure(value: unknown, code = "recovery_invalid"): asserts value {
  if (!value) throw new Error(code);
}
export async function sha(data: Bytes | string) {
  const raw = await crypto.subtle.digest("SHA-256", typeof data === "string" ? text.encode(data) : data);
  return Array.from(new Uint8Array(raw), (b) => b.toString(16).padStart(2, "0")).join("");
}
export async function keyFor(hex: string) {
  ensure(digest.test(hex));
  const raw = Uint8Array.from(hex.match(/../g)!, (v) => parseInt(v, 16));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function seal(key: CryptoKey, scope: string, plain: Bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: text.encode(scope) },
    key,
    plain,
  );
  const bytes = new Uint8Array(12 + ciphertext.byteLength);
  bytes.set(iv);
  bytes.set(new Uint8Array(ciphertext), 12);
  return bytes;
}
export async function unseal(key: CryptoKey, scope: string, bytes: Bytes) {
  ensure(bytes.length > 28);
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: text.encode(scope) },
      key,
      bytes.slice(12),
    ),
  );
}
export function identity(t: string, r: Row) {
  if (t === "excellence_private.participants") return String(r.race_id) + ":" + String(r.student_id);
  return String(t === "public.official_receipt_counters" ? r.school_id : r.id);
}
function sameKeys(x: object, expected: string[]) {
  return Object.keys(x).length === expected.length &&
    expected.every((k) => Object.prototype.hasOwnProperty.call(x, k));
}
function safeTree(x: unknown): void {
  if (!x || typeof x !== "object") return;
  for (const [field, value] of Object.entries(x)) {
    ensure(
      !/(^|_)(password|passphrase|secret|token|access_token|refresh_token|private_key|auth_key|service_role|signed_url|authorization|api_key|recovery_link|password_hash|otp)($|_)/i
        .test(field),
      "recovery_sensitive",
    );
    if (typeof value === "string") {
      ensure(
        !/(?:[?&#](?:token|token_hash|access_token|refresh_token|apikey|signature|x-amz-signature)=|Bearer\s+eyJ)/i
          .test(value),
        "recovery_sensitive",
      );
    } else safeTree(value);
  }
}
export function parseSource(source: string, school: string): Source {
  ensure(uuid.test(school) && typeof source === "string" && source.length <= 20971520);
  const x = JSON.parse(source) as Source;
  ensure(
    x.schoolId === school && sameKeys(x, ["schoolId", "tables", "objects"]) &&
      sameKeys(x.tables, Object.keys(columns)),
  );
  safeTree(x);
  const tables = x.tables;
  ensure(tables["public.schools"].length === 1 && tables["public.schools"][0].id === school);
  for (const [t, fields] of Object.entries(columns)) {
    const keys = fields.split(","), seen = new Set<string>();
    ensure(Array.isArray(tables[t]));
    for (const row of tables[t]) {
      const id = identity(t, row);
      ensure(
        sameKeys(row, keys) && (!keys.includes("school_id") || row.school_id === school) &&
          id.split(":").every((k) => uuid.test(k)) && !seen.has(id),
        "recovery_scope",
      );
      seen.add(id);
    }
  }
  for (const [child, fields, parent, target] of references) {
    const p = target.split(","), f = fields.split(",");
    const ids = new Set(tables[parent].map((r) => JSON.stringify(p.map((k) => r[k]))));
    for (const row of tables[child]) {
      const values = f.map((k) => row[k]);
      if (!values.includes(null)) ensure(ids.has(JSON.stringify(values)), "recovery_reference");
    }
  }
  const related = new Set(
    ["school_memberships", "student_guardians", "teachers", "employees"].flatMap((t) =>
      tables["public." + t].map((r) => r.profile_id ?? r.guardian_profile_id ?? r.linked_profile_id)
    ).filter(Boolean),
  );
  const used = new Set(tables["public.role_permissions"].map((r) => r.permission_id));
  for (const [rel, set] of [["public.profiles", related], ["public.permissions", used]] as const) {
    ensure(tables[rel].length === set.size && tables[rel].every((r) => set.has(r.id)), "recovery_scope");
  }
  const required = new Set<string>(), paper = new Set<string>();
  for (
    const [table, bucket, field] of [["students", "student-photos", "photo_path"], [
      "schools",
      "school-logos",
      "logo_path",
    ], ["document_records", "school-documents", "object_path"]]
  ) {
    for (const row of tables["public." + table]) {
      if (row[field] != null) required.add(bucket + "/" + row[field]);
    }
  }
  for (const row of tables["excellence_private.paper_followup_sheets"]) {
    if (row.committed_at && row.scan_digest) {
      paper.add(school + "/" + row.id + "/" + row.scan_digest);
    }
  }
  ensure(Array.isArray(x.objects));
  for (const f of x.objects) {
    ensure(
      Object.prototype.hasOwnProperty.call(limits, f.bucket) && f.path.startsWith(school + "/") &&
        f.path.length <= 500 &&
        f.path.split("/").every((k) => /^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(k)),
      "recovery_path",
    );
    ensure(
      f.bucket === "paper-followup-archive"
        ? paper.delete(f.path)
        : required.delete(f.bucket + "/" + f.path),
      "recovery_path",
    );
  }
  ensure(required.size === 0, "recovery_file_missing");
  return x;
}
export function counts(source: Source) {
  return Object.fromEntries([...Object.entries(source.tables).map(([k, v]) => [k, v.length]), [
    "files",
    source.objects.length,
  ]]) as Record<string, number>;
}
export function scope(t: Pick<Ticket, "school" | "snapshot">, n: number) {
  return t.school + "/" + t.snapshot + "/" + n;
}
export async function checkFile(f: SourceFile, bytes: Bytes, e?: Entry) {
  ensure(
    bytes.length > 0 && bytes.length <= limits[f.bucket] * 1048576 &&
      (f.size == null || Number(f.size) === bytes.length),
    "recovery_file_size",
  );
  const hash = await sha(bytes);
  if (e) ensure(hash === e.hash && bytes.length === e.bytes, "recovery_file_hash");
  // scan_digest in a paper path identifies the source PDF/page. Hash the archived raster independently.
  return hash;
}
export async function openIndex(ticket: Ticket, bytes: Bytes) {
  ensure(
    uuid.test(ticket.school) && uuid.test(ticket.snapshot) && bytes.length <= 50 * 1048576 &&
      await sha(bytes) === ticket.hash,
    "recovery_checksum",
  );
  const key = await keyFor(ticket.key);
  const manifest = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(await unseal(key, scope(ticket, 0), bytes)),
  ) as Manifest;
  ensure(
    manifest.format === "quranos-school-backup" && manifest.formatVersion === 2 &&
      manifest.school === ticket.school && manifest.snapshot === ticket.snapshot,
  );
  const source = parseSource(manifest.source, ticket.school);
  const expected = counts(source);
  ensure(
    sameKeys(manifest.counts, Object.keys(expected)) &&
      Object.entries(expected).every(([k, n]) => manifest.counts[k] === n),
  );
  ensure(manifest.files.length === source.objects.length);
  manifest.files.forEach((f, i) =>
    ensure(
      f.missing
        ? source.objects[i].id === null && f.bytes === 0
        : digest.test(f.hash) && Number.isSafeInteger(f.bytes) && f.bytes > 0 && f.bytes <= 20971520,
    )
  );
  return { key, manifest, source };
}
