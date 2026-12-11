import test from "node:test";
import assert from "node:assert/strict";
import {overlayState,overlayStack,shouldDismissOverlay,canConsumeOverlay,readNavigationTab,navigationTabPath,canReturnTo,navigationPushState,previousPath} from "../client/src/lib/navigation-history.ts";
test("parent section is encoded per navigation entry and keeps existing parameters",()=>{
 const allowed=["today","attendance","revision","hifz"];
 const p=navigationTabPath("/parent/students/child","?day=2026-12-10","revision");
 assert.equal(p,"/parent/students/child?day=2026-12-10&tab=revision");
 assert.equal(readNavigationTab("?tab=revision",allowed,"today"),"revision");
 assert.equal(readNavigationTab("?tab=attendance",allowed,"today"),"attendance");
 assert.equal(readNavigationTab("?tab=invalid",allowed,"today"),"today");
 assert.equal(readNavigationTab("",allowed,"today"),"today");
});
test("back from a nested overlay preserves the parent and base page",()=>{
 const base={other:"state"};
 const a=overlayState(base,"a",new Set(["a"]));
 const b=overlayState(a,"b",new Set(["a","b"]));
 assert.deepEqual(overlayStack(b),["a","b"]);
 assert.equal(shouldDismissOverlay(a,"b"),true);
 assert.equal(shouldDismissOverlay(a,"a"),false);
 assert.equal(shouldDismissOverlay(base,"a"),true);
 assert.equal(canConsumeOverlay(b,"b","/p","/p"),true);
 assert.equal(canConsumeOverlay(b,"a","/p","/p"),false);
 assert.equal(canConsumeOverlay(b,"b","/p","/other"),false);
 assert.deepEqual(overlayStack(overlayState(b,"c",new Set(["c"]))),["c"]);
 assert.equal(b.other,"state");
});
test("internal detail return records source but rejects login and cross-portal paths",()=>{
 const state=navigationPushState({other:1},"/academic-reports?tab=memorization","/students/child");
 assert.equal(previousPath(state),"/academic-reports?tab=memorization");
 assert.equal(canReturnTo(previousPath(state),"/students/child"),true);
 assert.equal(canReturnTo("/login","/students/child"),false);
 assert.equal(canReturnTo("/parent/students/child","/students/child"),false);
 assert.equal(canReturnTo("//external.test","/students/child"),false);
 assert.equal(canReturnTo("/students/child","/students/child"),false);
 const overlay=overlayState(state,"a",new Set(["a"]));
 assert.deepEqual(navigationPushState(overlay,"/students/child","/students/child"),overlay);
 assert.deepEqual(overlayStack(navigationPushState(overlay,"/students/child","/students")),[]);
});
