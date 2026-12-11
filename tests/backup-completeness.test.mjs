import assert from "node:assert/strict";
import test from "node:test";
import { requireCompleteRows, readReferencedRows, requirePortableByteSize, MAX_PORTABLE_BACKUP_BYTES } from "../supabase/functions/create-school-backup/completeness.ts";

const ok = data => ({ data, count: data.length, error: null });

test("rejects silent truncation, absent exact count and API errors", () => {
  assert.deepEqual(requireCompleteRows(ok([]), "students"), []);
  assert.throws(() => requireCompleteRows({ data: Array(1000).fill({}), count: 1001, error: null }, "students"), /backup_incomplete_rows/);
  assert.throws(() => requireCompleteRows({ data: [], count: null, error: null }, "students"), /backup_incomplete_rows/);
  assert.throws(() => requireCompleteRows({ data: null, count: null, error: {} }, "students"), /backup_table_failed/);
});
test("batches referenced IDs without duplicates or oversized URLs", async () => {
  const ids = Array.from({ length: 251 }, (_, i) => String(i));
  const batches = [];
  const rows = await readReferencedRows([...ids, "0"], "profiles", async batch => {
    batches.push(batch.length);
    return ok(batch.map(id => ({ id })));
  });
  assert.deepEqual(batches, [100, 100, 51]);
  assert.deepEqual(rows.map(row => row.id), ids);
  assert.deepEqual(await readReferencedRows([], "profiles", () => { throw Error("unexpected request"); }), []);
});
test("rejects missing, duplicate and foreign referenced IDs", async () => {
  await assert.rejects(readReferencedRows(["a", "b"], "profiles", async () => ok([{ id: "a" }])), /backup_reference_missing/);
  await assert.rejects(readReferencedRows(["a", "b"], "profiles", async () => ok([{ id: "a" }, { id: "a" }])), /backup_reference_mismatch/);
  await assert.rejects(readReferencedRows(["a"], "profiles", async () => ok([{ id: "other" }])), /backup_reference_mismatch/);
});
test("enforces the existing importer byte limit using UTF-8 bytes", () => {
  assert.equal(requirePortableByteSize("قرآن"), 8);
  assert.equal(requirePortableByteSize("x".repeat(MAX_PORTABLE_BACKUP_BYTES)), MAX_PORTABLE_BACKUP_BYTES);
  assert.throws(() => requirePortableByteSize("x".repeat(MAX_PORTABLE_BACKUP_BYTES + 1)), /backup_size_limit/);
});
