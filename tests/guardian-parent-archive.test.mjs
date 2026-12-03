import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile("supabase/20261203081615_guardian_parent_archive_and_school_track.sql", "utf8");

test("archive and school track RPCs are scoped to an active guardian and expose no direct table policy", () => {
  const names = [
    "list_my_guardian_student_attendance_archive",
    "list_my_guardian_student_memorization_archive",
    "get_my_guardian_student_school_track",
  ];
  for (const name of names) {
    const start = migration.indexOf(`create or replace function public.${name}(`);
    assert.notEqual(start, -1, `${name} is missing`);
    const end = migration.indexOf("$$;", start);
    const body = migration.slice(start, end);
    assert.match(body, /security definer set search_path = ''/i);
    assert.match(body, /public\.is_active_guardian_of_student\(target_school_id, target_student_id\)/);
    assert.match(migration, new RegExp(`revoke all on function public\\.${name}\\([^)]+\\) from public, anon;`, "i"));
    assert.match(migration, new RegExp(`grant execute on function public\\.${name}\\([^)]+\\) to authenticated;`, "i"));
  }
  assert.doesNotMatch(migration, /create\s+policy|alter\s+table/i);
  assert.doesNotMatch(migration, /track\.notes|record\.notes|created_by|updated_by/i);
});

test("archive pages have bounded limits and stable date and id cursors", () => {
  assert.equal((migration.match(/target_limit > 100/g) ?? []).length, 2);
  assert.equal((migration.match(/\(target_before_date is null\) <> \(target_before_id is null\)/g) ?? []).length, 2);
  assert.match(migration, /\(session\.session_date, record\.id\) < \(target_before_date, target_before_id\)/);
  assert.match(migration, /\(record\.record_date, record\.id\) < \(target_before_date, target_before_id\)/);
});
