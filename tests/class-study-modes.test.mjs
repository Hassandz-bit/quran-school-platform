import assert from "node:assert/strict";
import test from "node:test";
import { studyMode, uniformModes, isStudyModes, effectivePassage } from "../client/src/lib/class-study-modes.ts";
import { buildClassInsert } from "../client/src/lib/classes.ts";

const form = { branchId: "branch", name: "النور", code: "TEST", status: "active", scheduleLabel: "" };
const modes = { ...uniformModes("individual"), new_hifz: "group", distant_revision: "group" };

test("one class insert saves all four choices and rejects incomplete or unknown values", () => {
  assert.deepEqual(buildClassInsert("school", form).study_modes, uniformModes("individual"));
  assert.deepEqual(buildClassInsert("school", { ...form, studyModes: modes }).study_modes, modes);
  for (const v of [
    null,
    {},
    [1, 2, 3, 4],
    { ...modes, assessment: "individual" },
    { ...modes, new_hifz: "invalid" },
  ]) {
    assert.equal(isStudyModes(v), false);
  }
  assert.throws(() => buildClassInsert("school", { ...form, studyModes: { new_hifz: "group" } }));
  assert.equal(studyMode(null, "new_hifz"), undefined);
  assert.equal(studyMode(modes, "assessment"), undefined);
  assert.equal(studyMode(modes, "near_revision"), "individual");
  assert.equal(studyMode(modes, "distant_revision"), "group");
});
test("shared bounds are projected on evaluated students without copying errors, notes or future work", () => {
  const individual = { surah: "3", start: "5", end: "9", errors: "2", notes: "خاص", next: "واجب" };
  const shared = { surah: "2", start: "1", end: "5", notes: "not personal", errors: "0" };
  assert.deepEqual(effectivePassage(individual, "group", shared), {
    ...individual,
    surah: "2",
    start: "1",
    end: "5",
  });
  assert.equal(effectivePassage(individual, "group").start, "");
  assert.deepEqual(effectivePassage(individual, "group", shared, { surah: 112, start: 1, end: 4 }), {
    ...individual,
    surah: "112",
    start: "1",
    end: "4",
  });
  for (const mode of ["individual", undefined])
    assert.equal(effectivePassage(individual, mode, shared), individual);
});
