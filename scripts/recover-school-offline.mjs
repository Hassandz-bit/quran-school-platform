// Offline extraction only. Requires a trusted SHA-256 from the school's registry.
// Creates a fresh owner-only schema and a new file directory, never edits live tables.
import { openAsBlob } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { unpack } from "../client/src/lib/recovery-archive.ts";
import { columns } from "../supabase/functions/school-recovery/schema.ts";
import { ensure, uuid } from "../supabase/functions/school-recovery/archive.ts";

export async function extract(db, blob, school, password, expectedHash, directory) {
  ensure(uuid.test(school) && /^[0-9a-f]{64}$/.test(expectedHash));
  const verified = await unpack(blob, password, school);
  ensure(verified.hash === expectedHash, "recovery_checksum");
  const schema = "recovered_" + randomUUID().replaceAll("-", "");
  await mkdir(directory, { mode: 0o700 });
  await db.query("begin");
  try {
    await db.query("set local search_path=pg_catalog");
    await db.query("create schema " + schema);
    await db.query("revoke all on schema " + schema + " from public,anon,authenticated,service_role");
    for (const [relation, fields] of Object.entries(columns)) {
      const dest = schema + "." + relation.replace(".", "__");
      // All identifiers come from the frozen contract, never from the input file.
      await db.query(
        "create table " + dest + " as select " + fields + " from " + relation + " with no data",
      );
      await db.query("revoke all on " + dest + " from public,anon,authenticated,service_role");
      const r = await db.query(
        "insert into " + dest + " select * from jsonb_populate_recordset(null::" + dest +
          ", $1::jsonb->'tables'->$2::text)",
        [verified.manifest.source, relation],
      );
      ensure(r.rowCount === verified.manifest.counts[relation]);
    }
    const again = await unpack(blob, password, school, async (f, _entry, bytes) => {
      const path = join(directory, f.bucket, ...f.path.split("/"));
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
    });
    ensure(again.hash === expectedHash);
    await db.query("commit");
    return {
      schema,
      snapshot: verified.manifest.snapshot,
      files: verified.manifest.files.length,
      tables: Object.keys(columns).length,
    };
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [archive, school, hash, directory] = process.argv.slice(2);
  const db = new pg.Client({
    host: "127.0.0.1",
    port: Number(process.env.QOS_RECOVERY_PORT ?? 5432),
    user: process.env.PGUSER,
    database: "quran_isolated",
  });
  await db.connect();
  try {
    console.log(
      await extract(
        db,
        await openAsBlob(archive),
        school,
        process.env.QOS_RECOVERY_PASSWORD,
        hash,
        directory,
      ),
    );
  } finally {
    await db.end();
  }
}
