import assert from "node:assert/strict";
import test from "node:test";
import { groupLocalSyncReview, summarizeLocalSync, nextQueuedSession } from "../client/src/lib/offline-sync-summary.ts";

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

test("review groups are read-only and isolated by user, school, class and date", () => {
  const location = { branchId: "b", classId: "c", recordDate: "2026-12-10" };
  const records = [{ ...m("conflict"), ...location }, { ...m("conflict"), ...location },
    { ...m("failed"), ...location, classId: "d" }, { ...m("pending"), ...location },
    { ...m("conflict", "other"), ...location }, { ...m("failed", "u", "other"), ...location }];
  const result = groupLocalSyncReview("u", "s", [{ ...a("failed"), branchId: "b", classId: "c", sessionDate: "2026-12-11" }], records);
  assert.equal(result.length, 3);
  assert.equal(result[0].date, "2026-12-11");
  assert.equal(result.find(row => row.state === "conflict").count, 2);
  assert.equal(result.reduce((sum,row) => sum + row.count, 0), 4);
  assert.deepEqual(groupLocalSyncReview("","s",[],records),[]);
});

test("resume opens exact queued class and historical date, not local or conflicting drafts", () => {
  const loc = {branchId:"b",classId:"c",sessionDate:"2026-12-01",savedAt:"2026-12-01T10:00:00Z"};
  const memo = {...m("pending"),branchId:"b2",classId:"c2",recordDate:"2026-12-03",savedAt:"2026-12-03T10:00:00Z"};
  const blocked = [{...a("conflict"),...loc},{...a("pending",null),...loc},{...a("pending","op","other"),...loc},{...a("pending","op","u","other"),...loc}];
  assert.deepEqual(nextQueuedSession("u","s",blocked,[memo]),{path:"/memorization",branchId:"b2",classId:"c2",date:"2026-12-03",savedAt:memo.savedAt});
  assert.equal(nextQueuedSession("u","s",[...blocked,{...a("pending"),...loc}],[memo]).date,"2026-12-01");
  assert.equal(nextQueuedSession("u","s",[{...a("pending"),...loc,sessionDate:"2026-02-30"}],[]),null);
  assert.equal(nextQueuedSession("u","s",blocked,[]),null);
});
