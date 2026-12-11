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
