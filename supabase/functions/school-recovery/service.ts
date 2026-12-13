import {
  type Bytes,
  checkFile,
  counts,
  ensure,
  identity,
  keyFor,
  type Manifest,
  openIndex,
  parseSource,
  type Row,
  scope,
  seal,
  sha,
  type Source,
  type Ticket,
  unseal,
  uuid,
} from "./archive.ts";

export interface Storage {
  read(bucket: string, path: string): Promise<{ data: Bytes; type: string }>;
  put(bucket: string, path: string, bytes: Bytes, type: string): Promise<void>;
  links(paths: string[]): Promise<string[]>;
  purge(prefix: string): Promise<void>;
}
export interface Services {
  actor(request: Request): Promise<string>;
  rpc(
    cmd: string,
    school: string | null,
    actor: string | null,
    id: string | null,
    args: Row,
  ): Promise<Record<string, any>>;
  live: Storage;
  backend: "local" | "remote";
  store(name: string): Storage;
}
const bucket = "school-recovery-v2";
const header = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
};
function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: header });
}
const protectedTables = new Set(
  [
    "schools",
    "profiles",
    "permissions",
    "roles",
    "membership_roles",
    "role_permissions",
    "school_memberships",
    "student_guardians",
    "app_notifications",
    "notification_campaigns",
    "official_receipt_counters",
    "financial_periods",
  ].map((k) => "public." + k),
);

export function compareRows(saved: Source, live: Source) {
  ensure(saved.schoolId === live.schoolId);
  let missing = 0, conflicts = 0, additional = 0, protectedMissing = 0;
  const changes: Record<string, number[]> = {};
  const deleted = new Set(live.tables["academic_lifecycle_private.deletion_audit"].map((r) => r.entity_id));
  for (const [t, rows] of Object.entries(saved.tables)) {
    const now = new Map(live.tables[t].map((r) => [identity(t, r), JSON.stringify(r)]));
    let lost = 0, changed = 0;
    for (const r of rows) {
      const id = identity(t, r);
      if (!now.has(id)) {
        lost++;
        if (deleted.has(id) && !protectedTables.has(t) && t.startsWith("public.")) protectedMissing++;
      } else if (now.get(id) !== JSON.stringify(r)) changed++;
      now.delete(id);
    }
    if (lost || changed || now.size) changes[t] = [lost, changed, now.size];
    if (protectedTables.has(t) || !t.startsWith("public.")) protectedMissing += lost;
    missing += lost;
    conflicts += changed;
    additional += now.size;
  }
  return { missing, conflicts, additional, protectedMissing, changes };
}

export async function generate(
  svc: Services,
  school: string,
  actor: string | null,
  snapshot: string,
  kind: string,
  extra: Row = {},
) {
  const call = (cmd: string, args: Row) => svc.rpc(cmd, school, actor, snapshot, args);
  const store = svc.store(svc.backend);
  const start = await call("start", { kind, backend: svc.backend, ...extra });
  if (start.replayed) return { id: snapshot, status: start.status, replayed: true };
  try {
    const source = parseSource(start.source, school);
    const key = await keyFor(start.key);
    const manifest: Manifest = {
      format: "quranos-school-backup",
      formatVersion: 2,
      school,
      snapshot,
      created: start.created,
      source: start.source,
      files: [],
      counts: counts(source),
    };
    let total = 0, complete = true;
    async function save(n: number, data: Bytes) {
      const path = scope(manifest, n);
      const encrypted = await seal(key, path, data);
      ensure(encrypted.length <= 50 * 1048576, "recovery_dataset_limit");
      await store.put(bucket, path, encrypted, "application/octet-stream");
      const stored = await store.read(bucket, path);
      const hash = await sha(encrypted);
      ensure(await sha(stored.data) === hash, "recovery_checksum");
      total += encrypted.length;
      return hash;
    }
    for (const [i, f] of source.objects.entries()) {
      if (f.id === null && kind === "pre_restore") {
        manifest.files.push({ hash: "", type: "", bytes: 0, missing: true });
        complete = false;
        continue;
      }
      ensure(f.id !== null, "recovery_file_missing");
      const file = await svc.live.read(f.bucket, f.path);
      const hash = await checkFile(f, file.data);
      await save(i + 1, file.data);
      manifest.files.push({ hash, type: file.type, bytes: file.data.length });
    }
    const hash = await save(0, new TextEncoder().encode(JSON.stringify(manifest)));
    await call("finish", { hash, bytes: total, counts: manifest.counts, complete });
    return { id: snapshot, status: "ready", digest: await sha(start.source) };
  } catch (e) {
    await call("fail", {}).catch(() => {});
    throw e;
  }
}

async function recover(
  svc: Services,
  actor: string,
  school: string,
  snapshot: string,
  action: string,
  input: Row,
) {
  const call = (cmd: string, args: Row) => svc.rpc(cmd, school, actor, snapshot, args);
  const access = await call("read", { action });
  const t: Ticket = { school, snapshot, key: access.key, hash: access.hash };
  const store = svc.store(access.backend);
  if (action === "download" || action === "links") {
    ensure(access.admin, "recovery_denied");
    const start = action === "download" ? 0 : Number(input.start);
    const length = action === "download" ? 1 : Number(input.length);
    ensure(
      Number.isSafeInteger(start) && start >= 0 && start < 1e7 && Number.isInteger(length) &&
        length > 0 && length <= 40,
    );
    const urls = await store.links(Array.from({ length }, (_, j) => scope(t, start + j)));
    return action === "download" ? { ticket: t, urls } : { urls };
  }
  ensure(action === "approve" || action === "review" ? access.owner : access.admin, "recovery_denied");
  const { key, manifest, source } = await openIndex(t, (await store.read(bucket, scope(t, 0))).data);
  const current = (await call("current", {})).source;
  const live = parseSource(current, school);
  const differences = compareRows(source, live);
  const liveFiles = new Map(live.objects.map((f) => [f.bucket + "/" + f.path, f]));
  const gaps: number[] = [];
  let changedFiles = 0;
  async function verified(n: number) {
    const path = scope(t, n + 1);
    const encrypted = (await store.read(bucket, path)).data;
    const file = await unseal(key, path, encrypted);
    await checkFile(source.objects[n], file, manifest.files[n]);
    return file;
  }
  for (const [i, f] of source.objects.entries()) {
    if (manifest.files[i].missing) {
      changedFiles++;
      continue;
    }
    await verified(i);
    const exists = liveFiles.get(f.bucket + "/" + f.path);
    if (!exists?.id) gaps.push(i);
    else if (await sha((await svc.live.read(f.bucket, f.path)).data) !== manifest.files[i].hash) {
      changedFiles++;
    }
  }
  const plan = await sha(JSON.stringify([t.hash, await sha(current), differences, gaps, changedFiles]));
  const eligible = access.kind !== "pre_restore" && !differences.conflicts &&
    !differences.protectedMissing && !changedFiles &&
    (differences.missing > 0 || gaps.length > 0);
  if (action === "review") {
    return {
      ...differences,
      plan,
      eligible: eligible && access.requestedPlan === plan,
      missingFiles: gaps.length,
      changedFiles,
      files: manifest.files.length,
    };
  }
  if (action === "inspect") {
    await call("inspect", { plan });
    return {
      ...differences,
      plan,
      eligible,
      missingFiles: gaps.length,
      changedFiles,
      files: manifest.files.length,
    };
  }
  ensure(eligible && input.plan === plan, "recovery_stale");
  if (action === "request") return await call("request", { plan });
  ensure(action === "approve" && input.confirm === snapshot, "recovery_denied");
  const safety = await generate(svc, school, actor, crypto.randomUUID(), "pre_restore", {
    origin: snapshot,
    plan,
  });
  try {
    ensure(safety.digest === await sha(current), "recovery_stale");
    for (const i of gaps) {
      const f = source.objects[i];
      const bytes = await verified(i);
      // Create only. A concurrent writer wins and can never be overwritten.
      await svc.live.put(f.bucket, f.path, bytes, manifest.files[i].type);
      await checkFile(f, (await svc.live.read(f.bucket, f.path)).data, manifest.files[i]);
    }
    return await call("apply", { source: manifest.source, plan, safetyDigest: safety.digest });
  } catch (e) {
    await call("abort", {}).catch(() => {});
    throw e;
  }
}

export async function handle(req: Request, svc: Services): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: header, status: 204 });
  if (req.method !== "POST") return reply({ error: "method" }, 405);
  try {
    ensure(Number(req.headers.get("content-length") ?? 0) <= 4096);
    const raw = await req.text();
    ensure(raw.length <= 4096);
    const body = JSON.parse(raw);
    const { action, school, snapshot } = body;
    if (action === "tick") {
      const credential = req.headers.get("x-qos-worker");
      ensure(credential && /^[0-9a-f]{64}$/.test(credential), "recovery_denied");
      const work = await svc.rpc("tick", null, null, null, { credential });
      for (const row of work.purge) {
        ensure(uuid.test(row.school_id) && uuid.test(row.id));
        await svc.store(row.backend).purge(row.school_id + "/" + row.id + "/");
        await svc.rpc("expired", row.school_id, null, row.id, {});
      }
      if (work.due) await generate(svc, work.due, null, crypto.randomUUID(), "scheduled");
      return reply({ ok: true });
    }
    const actor = await svc.actor(req);
    ensure(uuid.test(actor), "recovery_denied");
    if (action === "queue") return reply(await svc.rpc("queue", null, actor, null, {}));
    ensure(uuid.test(school), "recovery_denied");
    if (action === "settings") {
      return reply(await svc.rpc("settings", school, actor, null, { daily: body.daily }));
    }
    ensure(uuid.test(snapshot));
    if (action === "create") {
      const result = await generate(svc, school, actor, snapshot, "manual");
      return reply({ id: result.id, status: result.status });
    }
    if (action === "reject") return reply(await svc.rpc("reject", school, actor, snapshot, {}));
    ensure(["download", "links", "inspect", "request", "approve", "review"].includes(action));
    return reply(await recover(svc, actor, school, snapshot, action, body));
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    const error =
      /^recovery_(denied|unauthorized|file_missing|rate_limit|expired|file_changed|dataset_limit|stale|checksum|sensitive|reference|scope|invalid)$/
          .test(msg)
        ? msg
        : "recovery_failed";
    return reply(
      { error },
      error === "recovery_denied"
        ? 403
        : error === "recovery_unauthorized"
        ? 401
        : error === "recovery_rate_limit"
        ? 429
        : 409,
    );
  }
}
