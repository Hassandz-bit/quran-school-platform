import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/099_guardian_school_branding.sql", import.meta.url), "utf8");

test("guardian school logo lookup is restricted to active relationships at the same school", () => {
  assert.match(sql, /security definer[\s\S]*?set search_path = ''/i);
  assert.match(sql, /school\.id = target_school_id/i);
  assert.match(sql, /student\.school_id = relationship\.school_id/i);
  assert.match(sql, /relationship\.school_id = school\.id/i);
  assert.match(sql, /relationship\.guardian_profile_id = \(select auth\.uid\(\)\)/i);
  assert.match(sql, /relationship\.status = 'active'/i);
  assert.match(sql, /guardian_profile\.status = 'active'/i);
  assert.match(sql, /revoke all on function public\.get_my_guardian_school_logo\(uuid\) from public, anon/i);
  assert.match(sql, /grant execute on function public\.get_my_guardian_school_logo\(uuid\) to authenticated/i);
});
