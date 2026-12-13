import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const app = readFileSync(new URL("../client/src/App.tsx", import.meta.url), "utf8");
const page = readFileSync(new URL("../client/src/pages/OfflineAttendance.tsx", import.meta.url), "utf8");
const attendance = readFileSync(new URL("../client/src/pages/Attendance.tsx", import.meta.url), "utf8");
const auth = readFileSync(new URL("../client/src/contexts/AuthContext.tsx", import.meta.url), "utf8");
const storage = readFileSync(new URL("../client/src/lib/attendance-offline.ts", import.meta.url), "utf8");
const memorization = readFileSync(new URL("../client/src/pages/Memorization.tsx", import.meta.url), "utf8");

test("offline attendance route is reachable without the online authorization route guard", () => {
  assert.match(app, /<Route path="\/offline">[\s\S]*?<OfflineAttendance \/>[\s\S]*?<\/Route>/);
  assert.doesNotMatch(app.slice(app.indexOf('<Route path="/offline">'), app.indexOf("</Route>", app.indexOf('<Route path="/offline">'))), /ProtectedRoute/);
});

test("offline navigation preserves cached work and an open substitution draft", () => {
  assert.match(app, /offlineAllowedPaths = \["\/offline", "\/attendance", "\/memorization", "\/academic-substitutions", "\/login"\]/);
  assert.match(app, /offlineSession[\s\S]*?return <Redirect to="\/offline" \/>/);
});

test("offline hub requires the locally restored user and only presents cached records read-only", () => {
  assert.match(page, /const \{ user, loading \} = useAuth\(\)/);
  assert.match(page, /listOfflineAttendanceRosters\(user\.id\)/);
  assert.match(page, /قراءة فقط/);
  assert.match(page, /لا تُرسل أي تغييرات إلى الخادم/);
  assert.match(page, /draftSyncState/);
  assert.match(page, /تحتاج إلى مراجعة/);
  assert.match(page, /بانتظار المزامنة/);
  assert.match(page, /window\.addEventListener\("online", resumeSyncWhenOnline\)/);
  assert.match(page, /window\.location\.assign\(sessionHref\(next\.path, next\.branchId, next\.classId, next\.date\)\)/);
  assert.doesNotMatch(page, /saveAttendance\(|\.insert\(|\.update\(|\.delete\(/);
});

test("cached attendance stays user-scoped and pending drafts survive sign-out", () => {
  assert.match(storage, /store\.index\("userId"\)\.getAll\(userId\)/);
  assert.match(storage, /clearOfflineAttendanceForUser/);
  assert.match(app, /offlineSession \? "\/offline" : "\/post-login"/);
  assert.doesNotMatch(auth, /clearOfflineAttendanceForUser/);
  assert.doesNotMatch(auth, /previousUserId/);
  assert.doesNotMatch(attendance, /clearOfflineAttendanceForUser/);
});

test("attendance and memorization retry pending synchronization when the app becomes visible online", () => {
  assert.match(attendance, /document\.addEventListener\("visibilitychange", retryWhenVisible\)/);
  assert.match(attendance, /document\.visibilityState !== "visible" \|\| !navigator\.onLine/);
  assert.match(memorization, /document\.addEventListener\("visibilitychange", retryWhenVisible\)/);
  assert.match(memorization, /document\.visibilityState === "visible" && navigator\.onLine/);
});

test("offline authorization restores only the same user's last verified local school context", () => {
  assert.match(auth, /getCachedAuthorization\(userId\)/);
  assert.match(auth, /setProfile\(cached\.profile\)/);
  assert.match(auth, /setMembership\(cached\.membership\)/);
  assert.match(auth, /setSchool\(cached\.school\)/);
  assert.match(auth, /setRoles\(cached\.roles\)/);
  assert.match(auth, /every queued write is[\s\S]*?revalidated by the server/);
  assert.doesNotMatch(auth, /setSession\(cached\.|setUser\(cached\./);
});
