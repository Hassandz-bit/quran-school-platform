/** Compare and mutate inside one IndexedDB transaction, never across separate reads/writes. */
export function mutateDraftForOperation<T extends { operationId: string | null }>(
  db: IDBDatabase, storeName: string, key: string,
  expectedOperationId: string | null | undefined,
  transform: (current: T) => T | null
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const read = store.get(key);
    let changed = false;
    read.onsuccess = () => {
      const current = read.result as T | undefined;
      if (!current || (expectedOperationId !== undefined && current.operationId !== expectedOperationId)) return;
      try {
        const next = transform(current);
        if (next === null) store.delete(key);
        else store.put(next);
        changed = true;
      } catch (error) {
        tx.abort();
        reject(error);
      }
    };
    tx.oncomplete = () => resolve(changed);
    tx.onerror = () => reject(tx.error ?? new Error("offline_draft_mutation_failed"));
    tx.onabort = () => reject(tx.error ?? new Error("offline_draft_mutation_aborted"));
  });
}
