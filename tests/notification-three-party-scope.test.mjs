import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = read("supabase/075_notification_three_party_scope.sql");
const legacyCountMigration = read("supabase/077_notification_remove_unscoped_unread_count.sql");
const retiredNotificationMigration = read("supabase/078_remove_student_learning_attendance_notifications.sql");
const studentMetadataMigration = read("supabase/079_remove_student_metadata_from_notification_rpcs.sql");
const contextMigration = read("supabase/074_notification_role_isolation.sql");
const page = read("client/src/pages/Notifications.tsx");
const lib = read("client/src/lib/notifications.ts");
const composer = read("client/src/components/NotificationComposerDialog.tsx");

test("only administration, teachers and guardians resolve as notification participants", () => {
  assert.match(migration, /permission\.code = 'notifications\.send'/);
  assert.match(migration, /membership_role\.branch_id is null/);
  assert.match(migration, /then 'staff'::text end/);
  assert.match(migration, /then 'teacher'::text end/);
  assert.match(migration, /then 'guardian'::text end/);
  assert.doesNotMatch(migration, /then 'student'::text end/);
  assert.match(migration, /array\['staff','teacher','guardian'\]::text\[\]/);
  assert.doesNotMatch(migration, /array\['staff','teacher','guardian','student'\]::text\[\]/);
});

test("non-administrative employees and students are excluded from the manual recipient directory", () => {
  assert.match(migration, /cross join lateral \(/i);
  assert.match(migration, /resolve_app_notification_audiences\(\s*target_school_id, recipient\.profile_id, null\s*\) as contexts/i);
  assert.match(migration, /where cardinality\(resolved\.contexts\) > 0/i);
  assert.match(migration, /notification_contexts text\[\]/);
  assert.match(migration, /case when 'staff' = any\(resolved\.contexts\) then 'staff'::text end/);
  assert.doesNotMatch(migration, /recipient\.audience_types/);
  assert.match(lib, /NotificationContext = "staff" \| "teacher" \| "guardian"/);
  assert.match(lib, /NotificationAudience = "staff" \| "teachers" \| "guardians"/);
  assert.doesNotMatch(lib, /"student"\]\s*\.includes/);
});

test("inbox and unread counts reject messages from unauthorized human senders", () => {
  assert.match(migration, /notification\.sender_profile_id is null or cardinality\(notification\.sender_audiences\) > 0/);
  assert.match(migration, /target_context not in \('staff','teacher','guardian'\)/);
});

test("teacher, guardian and administration portals use separate notification contexts", () => {
  assert.match(page, /parentMode[\s\S]*?\? "guardian"/);
  assert.match(page, /teacherMode[\s\S]*?\? "teacher"/);
  assert.match(page, /staffNotificationContext\(activeRoleCodes,isSchoolAdmin\)/);
  assert.match(page, /authorized\.contexts\.includes\(notificationContext\)/);
  assert.match(composer, /value: "staff", ar: "الإدارة", en: "Administration"/);
  assert.match(composer, /value: "teachers"/);
  assert.match(composer, /value: "guardians"/);
  assert.doesNotMatch(composer, /value: "students", ar: "أولياء الطلاب"/);
});

test("student, learning and attendance notification categories are removed from every notification surface", () => {
  for (const retired of ["students", "learning", "attendance", "التعليم والحفظ", "الحضور"]) {
    assert.ok(!lib.includes(retired), `notification library still contains retired category: ${retired}`);
    assert.ok(!page.includes(retired), `notification inbox still contains retired category: ${retired}`);
    assert.ok(!composer.includes(retired), `notification composer still contains retired category: ${retired}`);
  }
  assert.ok(!page.includes("الطالب"));
  assert.ok(!lib.includes("studentId") && !lib.includes("studentName") && !lib.includes("relatedStudents"));
  assert.ok(!studentMetadataMigration.includes("student_id"));
  assert.ok(!studentMetadataMigration.includes("student_name"));
  assert.ok(!studentMetadataMigration.includes("related_students"));
  assert.ok(!composer.includes("relatedStudents") && !composer.includes("/attendance"));
  assert.ok(retiredNotificationMigration.includes("drop trigger if exists guardian_notification_events_app_center"));
  assert.ok(retiredNotificationMigration.includes("delete from public.app_notifications"));
  assert.ok(retiredNotificationMigration.includes("category in ('students', 'learning', 'attendance')"));
  assert.ok(retiredNotificationMigration.includes("'administration', 'teachers', 'finance', 'guardians', 'system'"));
  assert.ok(page.includes('"administration", "finance", "guardians"'));
  assert.ok(composer.includes('"administration", "guardians"'));
});

test("unread notification counts always require an explicit authorized role context", () => {
  assert.match(legacyCountMigration, /drop function if exists public\.get_my_unread_notification_count\(\)/i);
  assert.match(lib, /fetchUnreadNotificationCount\(\s*context: NotificationContext/);
  assert.match(lib, /rpc\(["']get_my_unread_notification_count["'], \{\s*target_context: context/);
  assert.doesNotMatch(lib, /rpc\(["']get_my_unread_notification_count["']\s*\)/);
});
