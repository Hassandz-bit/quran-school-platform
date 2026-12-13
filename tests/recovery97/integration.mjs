import pg from "pg";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compareRows, handle } from "../../supabase/functions/school-recovery/service.ts";
import { parseSource, sha } from "../../supabase/functions/school-recovery/archive.ts";
import { pack, unpack } from "../../client/src/lib/recovery-archive.ts";
import { extract } from "../../scripts/recover-school-offline.mjs";
const config = {
  host: "127.0.0.1",
  port: 55435,
  user: "postgres",
  password: "synthetic97",
  database: "quran_recovery",
};
const db = new pg.Client(config),
  restored = new pg.Client({ ...config, database: "quran_isolated" }),
  service = new pg.Client(config);
await Promise.all([db.connect(), service.connect(), restored.connect()]);
await service.query("set role service_role");
const s = "10000000-0000-4000-8000-000000000001", other = s.slice(0, -1) + "2";
const admin = "60000000-0000-4000-8000-000000000001",
  teacher = admin.slice(0, -1) + "3",
  owner = admin.slice(0, -2) + "10";
const archive = "school-recovery-v2", snapshot = randomUUID();
const capture = async () =>
  (await db.query("select recovery_private.capture($1)::text data", [s])).rows[0].data;
const original = await capture();
const parsed = parseSource(original, s);
const objects = new Map(), cloud = new Map();
for (const f of parsed.objects) {
  objects.set(f.bucket + "/" + f.path, {
    data: new TextEncoder().encode("محتوى اصطناعي " + f.path),
    type: f.bucket === "school-documents" ? "application/pdf" : "image/png",
  });
}
assert.equal(objects.size, 4);
function adapter(map) {
  return {
    async read(b, p) {
      const file = map.get(b + "/" + p);
      if (!file) throw Error("recovery_file_missing");
      return file;
    },
    async put(b, p, data, type) {
      assert(!map.has(b + "/" + p), "object overwrite");
      if (b !== archive) {
        await db.query("insert into storage.objects(bucket_id,name) values($1,$2)", [b, p]);
      }
      map.set(b + "/" + p, { data, type });
    },
    async links(paths) {
      return paths.map((p) => archive + "/" + p);
    },
    async purge(prefix) {
      for (const k of map.keys()) if (k.startsWith(archive + "/" + prefix)) map.delete(k);
    },
  };
}
const svc = {
  actor: async (req) => req.headers.get("test-user"),
  backend: "remote",
  live: adapter(objects),
  store: () => adapter(cloud),
  async rpc(...params) {
    try {
      return (await service.query("select public.school_recovery_v2($1,$2,$3,$4,$5) as result", params))
        .rows[0].result;
    } catch (e) {
      if (!/^recovery_/.test(e.message)) console.error(e.code, e.message, e.where?.slice(0, 180));
      throw e;
    }
  },
};
async function call(action, actor = admin, params = {}, code = 200, worker = "") {
  const r = await handle(
    new Request("https://localhost", {
      method: "POST",
      headers: { "test-user": actor, "x-qos-worker": worker },
      body: JSON.stringify({ action, school: s, snapshot, ...params }),
    }),
    svc,
  );
  const v = await r.json();
  assert.equal(r.status, code, action + " " + JSON.stringify(v.error));
  return v;
}
try {
  const auth = await db.query(
    "select has_function_privilege('authenticated','public.school_recovery_v2(text,uuid,uuid,uuid,jsonb)','execute') exposed,has_schema_privilege('anon','recovery_private','usage') leaked",
  );
  assert.deepEqual(auth.rows[0], { exposed: false, leaked: false });
  await call("settings", teacher, {}, 403);
  await call("create", admin, { school: other }, 403);
  await call("tick", admin, {}, 403, "a".repeat(64));
  assert.equal((await call("settings")).daily, false);
  console.log("PASS no anonymous access, teacher, cross-school and forged scheduler denied");
  assert.equal((await call("create")).status, "ready");
  assert.equal((await call("create")).status, "ready");
  assert.equal(cloud.size, 5);
  await call("download", teacher, {}, 403);
  await call("download", admin, { school: other }, 409);
  const { ticket } = await call("download");
  const fileAt = (n) => cloud.get(archive + "/" + s + "/" + snapshot + "/" + n).data;
  const password = "synthetic testing 97";
  const blob = await pack(ticket, password, fileAt);
  assert.equal(Buffer.from(await blob.arrayBuffer()).includes(Buffer.from("اختبار الاسترجاع")), false);
  await assert.rejects(unpack(blob, password, other));
  await assert.rejects(unpack(blob, "bad phrase", s));
  await assert.rejects(unpack(blob.slice(0, -1), password, s));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  bytes[bytes.length - 1] ^= 1;
  await assert.rejects(unpack(new Blob([bytes]), password, s));
  const { manifest, hash } = await unpack(blob, password, s);
  assert.equal(hash, ticket.hash);
  assert.equal(manifest.source, original);
  const deleted = JSON.parse(original);
  const student = deleted.tables["public.students"].pop();
  deleted.tables["academic_lifecycle_private.deletion_audit"].push({ entity_id: student.id });
  assert.equal(compareRows(parsed, deleted).protectedMissing, 1);
  const forged = JSON.parse(original);
  forged.tables["public.students"][0].school_id = other;
  assert.throws(() => parseSource(JSON.stringify(forged), s));
  const attack = JSON.parse(original);
  attack.objects[0].path = s + "/../a";
  assert.throws(() => parseSource(JSON.stringify(attack), s));
  const broken = JSON.parse(original);
  broken.tables["public.branches"] = [];
  assert.throws(() => parseSource(JSON.stringify(broken), s));
  const secret = JSON.parse(original);
  secret.tables["public.students"][0].password = "test";
  assert.throws(() => parseSource(JSON.stringify(secret), s));
  console.log(
    "PASS idempotent encrypted backup, password, tamper, truncation, secret, path and FK validation",
  );
  const dest = join(await mkdtemp(join(tmpdir(), "recovery97-")), "files");
  const result = await extract(restored, blob, s, password, hash, dest);
  assert.equal(result.tables, 72);
  assert.equal(result.files, 4);
  for (const [path, f] of objects) {
    assert.equal(await sha(await readFile(join(dest, path))), await sha(f.data));
  }
  const table = (k) => result.schema + ".public__" + k;
  for (
    const [k, expr] of [["payments", "sum(amount)"], ["attendance_records", "count(*)"], [
      "role_permissions",
      "count(*)",
    ], ["students", "count(*)"]]
  ) {
    const restoredValue = (await restored.query("select " + expr + " as n from " + table(k))).rows[0].n;
    const expected =
      (await db.query("select " + expr + " as n from public." + k + " where school_id=$1", [s])).rows[0]
        .n;
    assert.equal(restoredValue, expected);
    assert.ok(Number(restoredValue) > 0);
  }
  console.log(
    "PASS separate-database restoration of 72 tables, permissions, attendance, payments and 4 binary objects",
  );
  if (process.env.QOS_BROWSER === "1") {
    await (await import("./browser.mjs")).browserCheck(svc, cloud, admin, snapshot);
  }
  fileAt(2)[13] ^= 1;
  await call("inspect", admin, {}, 409);
  fileAt(2)[13] ^= 1;
  assert.equal((await call("inspect")).eligible, false);
  const lost = parsed.objects.find((f) => f.bucket === "student-photos");
  objects.delete(lost.bucket + "/" + lost.path);
  await db.query("delete from storage.objects where bucket_id=$1 and name=$2", [lost.bucket, lost.path]);
  await db.query("delete from class_categories where school_id=$1", [s]);
  const plan = await call("inspect");
  assert.equal(plan.missingFiles, 1);
  assert.equal(plan.missing, 1);
  assert.equal(plan.eligible, true);
  await call("request", admin, { plan: "stale" }, 409);
  await call("request", admin, { plan: plan.plan });
  await call("approve", admin, { plan: plan.plan, confirm: snapshot }, 403);
  await call("queue", admin, {}, 403);
  assert.equal((await call("queue", owner)).requests[0].snapshot, snapshot);
  assert.equal((await call("review", owner)).eligible, true);
  await db.query(
    "insert into class_categories(school_id,branch_id,name,created_by) values($1,$2,'additional',$3)",
    [s, "20000000-0000-4000-8000-000000000001", admin],
  );
  assert.equal((await call("review", owner)).eligible, false);
  await call("approve", owner, { plan: plan.plan, confirm: snapshot }, 409);
  await db.query("delete from class_categories where name='additional' and school_id=$1", [s]);
  assert.equal((await call("review", owner)).eligible, true);
  const approved = await call("approve", owner, { plan: plan.plan, confirm: snapshot });
  assert.equal(approved.event, "restore_completed");
  assert.equal(approved.added, 1);
  assert.ok(approved.safety);
  assert.equal((await call("inspect")).eligible, false);
  assert.equal(objects.size, 4);
  await call("approve", owner, { plan: plan.plan, confirm: snapshot }, 403);
  console.log(
    "PASS dry-run, stale plan, separate approval, safety snapshot, create-only file/row recovery and replay protection",
  );
  const worker =
    (await db.query("select decrypted_secret from vault.decrypted_secrets where name='qos97_worker'"))
      .rows[0].decrypted_secret;
  await call("settings", admin, { daily: true });
  await call("tick", admin, {}, 200, worker);
  await call("tick", admin, {}, 200, worker);
  assert.equal(
    (await db.query(
      "select count(*) n from school_backup_snapshots where backup_kind='scheduled' and status='ready'",
    )).rows[0].n,
    "1",
  );
  await db.query("update school_backup_snapshots set expires_at=now()-interval '1 day' where id=$1", [
    snapshot,
  ]);
  await call("tick", admin, {}, 200, worker);
  assert.equal(cloud.has(archive + "/" + s + "/" + snapshot + "/0"), false);
  assert.equal(cloud.has(archive + "/" + s + "/" + approved.safety + "/0"), true);
  await call("download", admin, {}, 409);
  const one = parsed.objects[0], sourcePath = one.bucket + "/" + one.path;
  const saved = objects.get(sourcePath);
  objects.delete(sourcePath);
  const incomplete = randomUUID();
  await db.query("update school_backup_snapshots set created_at=now()-interval '1 hour' where id=$1", [
    snapshot,
  ]);
  await call("create", admin, { snapshot: incomplete }, 409);
  assert.equal(
    (await db.query("select status from school_backup_snapshots where id=$1", [incomplete])).rows[0]
      .status,
    "failed",
  );
  objects.set(sourcePath, saved);
  console.log("PASS missing binary fails closed");
  await db.query("update public.schools set status='suspended' where id=$1", [s]);
  await call("settings", admin, {}, 403);
  await call("create", admin, { snapshot: randomUUID() }, 403);
  await call("download", admin, { snapshot: approved.safety }, 403);
  console.log("PASS suspended school access denied and safe deletion respected");
  console.log("PASS opted-in daily scheduler, same-day deduplication, expiry and scoped retention");
} finally {
  await Promise.all([db.end(), restored.end(), service.end()]);
}
