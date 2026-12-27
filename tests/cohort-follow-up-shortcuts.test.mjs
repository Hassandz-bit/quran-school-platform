import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { selectSessionClass } from "../client/src/lib/teacher-session.ts";

const studentsList = readFileSync("client/src/pages/StudentsList.tsx", "utf8");
const attendance = readFileSync("client/src/pages/Attendance.tsx", "utf8");
const memorization = readFileSync("client/src/pages/Memorization.tsx", "utf8");
const groupEntry = readFileSync("client/src/components/GroupMemorizationEntry.tsx", "utf8");

test("student list follow-up shortcuts carry the selected cohort scope", () => {
  assert.match(studentsList, /\/attendance\?branchId=\$\{encodeURIComponent\(selectedCohort\.branch_id\)\}&classId=\$\{encodeURIComponent\(selectedCohort\.id\)\}/);
  assert.match(studentsList, /\/memorization\?branchId=\$\{encodeURIComponent\(selectedCohort\.branch_id\)\}&classId=\$\{encodeURIComponent\(selectedCohort\.id\)\}&mode=group/);
  assert.match(studentsList, /classes\.find\(classItem => classItem\.id === filterClass && \(filterBranch === "all" \|\| classItem\.branch_id === filterBranch\)\)/);
});

test("attendance and memorization only preselect a cohort present in their authorized scope", () => {
  for (const source of [attendance, memorization]) {
    assert.match(source, /new URLSearchParams\(window\.location\.search\)/);
    assert.match(source, /selectSessionClass\(nextScope\.classes, window\.location\.search\)/);
    assert.match(source, /firstClass\?\.id \?\?/);
  }
});

test("cohort selection preserves the exact class in authorized branch, or uses the legacy default", () => {
  const classes = [{ id: "first", branchId: "b", canManage: true }, { id: "requested", branchId: "b", canManage: true }];
  assert.equal(selectSessionClass(classes, "?branchId=b&classId=requested"), classes[1]);
  assert.equal(selectSessionClass(classes, "?branchId=other&classId=requested"), classes[0]);
  assert.equal(selectSessionClass(classes, "?session=1&branchId=other&classId=requested"), undefined);
});

test("group memorization uses one shared passage and per-student evaluation before a bulk save", () => {
  assert.match(groupEntry, /saveMemorizationGroup\(\{/);
  assert.match(groupEntry, /rating: entry\.rating/);
  assert.match(groupEntry, /notes: entry\.notes/);
  assert.match(groupEntry, /nextAssignment: entry\.nextAssignment/);
  assert.match(groupEntry, /ayahStart,/);
  assert.match(groupEntry, /ayahEnd,/);
});
