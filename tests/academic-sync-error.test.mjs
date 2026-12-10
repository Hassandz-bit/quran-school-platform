import assert from "node:assert/strict";
import test from "node:test";
import { academicSyncErrorText, isAcademicSyncConflict, isAcademicSyncNetworkFailure } from "../client/src/lib/academic-sync-error.ts";

test("plain PostgREST permission errors are never treated as connectivity failures", () => {
  for (const error of [{code:"42501",message:"ACADEMIC_SUBSTITUTION_REQUIRED"},{code:"PGRST301",message:"JWT expired"},{message:"ATTENDANCE_ROSTER_CHANGED"},{message:"MEMORIZATION_TEACHER_IDENTITY_MISMATCH"},{message:"SUBSTITUTION_SESSION_ENDED"}]) {
    assert.ok(isAcademicSyncConflict(error));
    assert.equal(isAcademicSyncNetworkFailure(error,true),false);
    assert.equal(isAcademicSyncNetworkFailure(error,false),false);
  }
});
test("network failure remains retryable with structured and Error inputs", () => {
  for (const error of [new TypeError("Failed to fetch"),{message:"Network request failed"},{code:"503",message:"Unavailable"}]) {
    assert.ok(isAcademicSyncNetworkFailure(error,true));
    assert.equal(isAcademicSyncConflict(error),false);
  }
  assert.equal(isAcademicSyncNetworkFailure(new Error("validation error"),true),false);
  assert.equal(isAcademicSyncNetworkFailure(new Error("connection lost"),false),true);
  assert.equal(academicSyncErrorText({code:"42501",message:"Forbidden"}),"42501 forbidden");
});
