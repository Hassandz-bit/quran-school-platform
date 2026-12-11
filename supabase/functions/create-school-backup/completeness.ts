export const MAX_PORTABLE_BACKUP_BYTES = 50 * 1024 * 1024;

type CountedResponse<T> = { data: T[] | null; count: number | null; error: unknown };

/** Never silently certify an API-limited or otherwise incomplete response. */
export function requireCompleteRows<T>(response: CountedResponse<T>, table: string): T[] {
  if (response.error) throw new Error("backup_table_failed:" + table);
  const { data, count } = response;
  if (!Array.isArray(data) || count === null || !Number.isSafeInteger(count) || count < 0 || data.length !== count) {
    throw new Error("backup_incomplete_rows:" + table);
  }
  return data;
}

/** Bound URL size and check that every referenced ID is returned exactly once. */
export async function readReferencedRows<T extends { id: string }>(
  ids: readonly string[], table: string,
  fetchBatch: (ids: string[]) => PromiseLike<CountedResponse<T>>
): Promise<T[]> {
  const unique = [...new Set(ids)];
  const result: T[] = [];
  for (let offset = 0; offset < unique.length; offset += 100) {
    const batch = unique.slice(offset, offset + 100);
    const rows = requireCompleteRows(await fetchBatch(batch), table);
    const expected = new Set(batch);
    for (const row of rows) {
      if (!expected.delete(row.id)) throw new Error("backup_reference_mismatch:" + table);
      result.push(row);
    }
    if (expected.size) throw new Error("backup_reference_missing:" + table);
  }
  return result;
}

export function requirePortableByteSize(serialized: string): number {
  const size = new TextEncoder().encode(serialized).byteLength;
  if (size > MAX_PORTABLE_BACKUP_BYTES) throw new Error("backup_size_limit");
  return size;
}

/** Keyset pagination for school-scoped tables with a verified UUID primary key.
 * Exact counts detect observed cardinality changes, but cannot prove an atomic snapshot.
 */
export async function readSchoolPages<T extends Record<string, unknown>>(
  table: string, schoolId: string, key: "id" | "school_id",
  fetchPage: (after: string | null, limit: number) => PromiseLike<CountedResponse<T>>,
): Promise<T[]> {
  const rows: T[] = [];
  let after: string | null = null;
  let expectedRemaining: number | null = null;
  let bytes = 0;
  for (let page = 0; page < 2000; page++) {
    const response = await fetchPage(after, 250);
    if (response.error) throw new Error("backup_table_failed:" + table);
    const { data, count } = response;
    if (!Array.isArray(data) || count === null || !Number.isSafeInteger(count) || count < 0 ||
      data.length > count || data.length > 250 ||
      (expectedRemaining !== null && count !== expectedRemaining) ||
      (count > 0 && data.length === 0)) throw new Error("backup_incomplete_rows:" + table);
    for (const row of data) {
      const id = row[key];
      if (row.school_id !== schoolId || typeof id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) ||
          (after !== null && id <= after)) throw new Error("backup_page_scope_or_order:" + table);
      after = id;
      bytes += new TextEncoder().encode(JSON.stringify(row)).byteLength + 1;
      if (bytes > MAX_PORTABLE_BACKUP_BYTES) throw new Error("backup_size_limit");
      rows.push(row);
    }
    expectedRemaining = count - data.length;
    if (expectedRemaining === 0) return rows;
  }
  throw new Error("backup_page_limit:" + table);
}
