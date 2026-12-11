import assert from "node:assert/strict";
import test from "node:test";
import { mutateDraftForOperation } from "../client/src/lib/offline-draft-mutation.ts";

// Minimal transaction double; real browser IndexedDB acceptance remains separate.
function database(initial) {
  let row = initial;
  let transactions = 0;
  const db = { transaction(name, mode) {
    assert.equal(mode, "readwrite");
    transactions++;
    const tx = { objectStore() { return {
      get() { const req = {}; queueMicrotask(() => { req.result = row; req.onsuccess(); tx.oncomplete(); }); return req; },
      put(value) { row = value; },
      delete() { row = undefined; },
    }; }, abort() { tx.onabort(); } };
    return tx;
  } };
  return { db, row: () => row, transactions: () => transactions };
}
test("an older acknowledgement cannot delete or mark a newer operation", async () => {
  const store = database({ operationId: "new", state: "pending" });
  assert.equal(await mutateDraftForOperation(store.db, "drafts", "key", "old", () => null), false);
  assert.equal(await mutateDraftForOperation(store.db, "drafts", "key", "old", row => ({ ...row, state: "failed" })), false);
  assert.deepEqual(store.row(), { operationId: "new", state: "pending" });
});
test("matching operation is updated then removed in one transaction each", async () => {
  const store = database({ operationId: "op", state: "pending" });
  assert.equal(await mutateDraftForOperation(store.db, "drafts", "key", "op", row => ({ ...row, state: "syncing" })), true);
  assert.equal(store.row().state, "syncing");
  assert.equal(await mutateDraftForOperation(store.db, "drafts", "key", "op", () => null), true);
  assert.equal(store.row(), undefined);
  assert.equal(store.transactions(), 2);
});
test("missing drafts are not recreated and unsubmitted drafts are not deleted by queued acknowledgements", async () => {
  const missing = database(undefined);
  assert.equal(await mutateDraftForOperation(missing.db, "drafts", "key", "op", row => row), false);
  const local = database({ operationId: null, state: "pending" });
  assert.equal(await mutateDraftForOperation(local.db, "drafts", "key", "op", () => null), false);
  assert.equal(local.row().operationId, null);
});
