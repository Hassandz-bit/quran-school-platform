import assert from "node:assert/strict";
import test from "node:test";
import { summarizeLocalSync } from "../client/src/lib/offline-sync-summary.ts";

const a = (syncState, operationId = "op", userId = "u", schoolId = "s") => ({ syncState, operationId, userId, schoolId });
const m = (state, userId = "u", schoolId = "s") => ({ state, userId, schoolId });

test("counts drafts independently from cached rosters and distinguishes local, queued and review", () => {
  assert.deepEqual(summarizeLocalSync("u", "s",
    [a("pending", null), a("pending"), a("syncing"), a("failed"), a("conflict")],
    [m("draft"), m("pending"), m("syncing"), m("conflict")]),
    { attendance: 5, memorization: 4, local: 2, queued: 4, review: 3 });
});
test("excludes other accounts and schools and requires both scopes", () => {
  const attendance = [a("pending"), a("pending", "op", "other"), a("failed", "op", "u", "other")];
  const memorization = [m("draft"), m("pending", "other"), m("conflict", "u", "other")];
  assert.deepEqual(summarizeLocalSync("u", "s", attendance, memorization),
    { attendance: 1, memorization: 1, local: 1, queued: 1, review: 0 });
  assert.deepEqual(summarizeLocalSync("u", "", attendance, memorization),
    { attendance: 0, memorization: 0, local: 0, queued: 0, review: 0 });
});
