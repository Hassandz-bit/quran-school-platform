// Run with node scripts/sidebar-browser-qa.mjs after Playwright Chromium is installed.
// Use the real router and layouts. All school and session data are synthetic.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { createServer } from "vite";
import { setTimeout as delay } from "node:timers/promises";

const api = "http://127.0.0.1:54321";
const user = "11111111-1111-4111-8111-111111111111";
const school = "22222222-2222-4222-8222-222222222222";
const child = "33333333-3333-4333-8333-333333333333";
const cases = [
  ["school_admin", "/dashboard", ["الطلاب", "المعلمون", "الحضور", "المالية", "الرئيسية"]],
  ["teacher", "/attendance", ["مركز قيادة الحصة", "حفظ الجديد", "المراجعة", "الإشعارات", "الحضور"]],
  ["guardian", "/parent", ["محصلة اليوم", "المراجعة", "المستحقات", "الإشعارات", "أبنائي"]],
];

async function mockSchool(page, role, origin) {
  const data = {
    profiles: [{ id: user, full_name: "حساب تجريبي", locale: "ar", status: "active" }],
    schools: [{ id: school, name: "مدرسة تجريبية", status: "active", currency_code: "DZD" }],
    school_memberships: role === "guardian" ? [] : [{ id: "m", school_id: school, profile_id: user, status: "active" }],
    roles: [{ id: "r", code: role, school_id: school, status: "active" }],
    membership_roles: [{ id: "mr", school_id: school, membership_id: "m", role_id: "r", branch_id: null }],
    web_draft_keys: [{ material: "aa".repeat(32) }],
    branches: [{ id: "branch", name: "test", school_id: school, status: "active" }],
    has_branch_permission: true,
    list_my_guardian_students: [{
      school_id: school, school_name: "مدرسة تجريبية", student_id: child,
      student_first_name: "تلميذ", student_last_name: "تجريبي", branch_id: "branch",
      branch_name: "تجريبي", relationship_type: "father",
    }],
  };
  await page.addInitScript(id => {
    localStorage.setItem("sb-127-auth-token", JSON.stringify({
      access_token: "test", refresh_token: "test", expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id, email: "test@example.invalid" },
    }));
  }, user);
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      // Leave enough frames for a full-screen Suspense fallback to be detected.
      if (url.pathname.includes("/pages/")) await delay(200);
      return route.continue();
    }
    if (url.origin !== api) return route.abort();
    const key = url.pathname.split("/").pop();
    if (key === "has_branch_permission") await delay(200);
    return route.fulfill({ json: data[key] ?? [], headers: { "Access-Control-Allow-Origin": "*" } });
  });
}

async function check(browser, origin, width, [role, path, labels]) {
  const page = await browser.newPage({ serviceWorkers: "block", viewport: { width, height: 680 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await mockSchool(page, role, origin);
    await page.goto(origin + path);
    const mobile = width < 768;
    const bar = page.locator(mobile ? ".qos-themed-shell > nav" : ".qos-themed-shell > aside");
    const header = page.locator(".qos-themed-shell header").first();
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("button", { name: labels[0], exact: true })).toBeVisible();
    const height = (await header.boundingBox()).height;
    assert.ok(height <= 100, "The title must have enough room to wrap normally");
    const original = await bar.elementHandle();
    await original.evaluate(element => {
      const issues = new Set();
      element.navigationIssues = issues;
      const observe = () => {
        const box = element.getBoundingClientRect();
        if (!element.isConnected || !box.width || getComputedStyle(element).visibility === "hidden")
          issues.add("Navigation disappeared");
        if (element.lockedBox && ["x", "y", "width", "height"].some(k => box[k] !== element.lockedBox[k]))
          issues.add("Navigation moved");
        requestAnimationFrame(observe);
      };
      observe();
    });
    async function visit(label) {
      const button = bar.getByRole("button", { name: label, exact: true });
      await button.scrollIntoViewIfNeeded();
      const before = await button.boundingBox();
      await original.evaluate(element => { element.lockedBox = element.getBoundingClientRect(); });
      await button.click();
      await expect(button).toHaveAttribute("aria-current", "page");
      await expect(bar.locator('[aria-current="page"]')).toHaveCount(1);
      await page.waitForLoadState("networkidle");
      assert.deepEqual(await button.boundingBox(), before, label);
      assert.equal((await header.boundingBox()).height, height, label);
    }
    if (mobile) {
      await visit(labels[0]);
      await bar.getByRole("button", { name: "المزيد" }).click();
      const drawer = page.locator('[role="presentation"] > aside');
      await drawer.getByRole("button", { name: labels[1], exact: true }).click();
      await expect(drawer).toBeHidden();
      await page.waitForLoadState("networkidle");
    } else {
      for (const label of labels) await visit(label);
      await original.evaluate(element => { element.lockedBox = null; });
      await page.getByRole("button", { name: /^طي (الشريط|القائمة) الجانب/ }).click();
      await expect(bar).toHaveCSS("width", "80px");
      await visit(labels[1]);
      await visit(labels[2]);
      await page.goBack();
      await expect(bar).toHaveCSS("width", "80px");
    }
    assert.deepEqual(await original.evaluate(element => [...element.navigationIssues]), []);
    assert.deepEqual(errors, []);
    console.log("PASS", role, width);
  } finally {
    await page.close();
  }
}

process.env.VITE_SUPABASE_URL = api;
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
const server = await createServer({ server: { host: "127.0.0.1", port: 0, open: false, hmr: false } });
let browser;
try {
  await server.listen();
  const origin = new URL(server.resolvedUrls.local[0]).origin;
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    ignoreDefaultArgs: ["--hide-scrollbars"],
  });
  for (const width of [768, 1280, 390]) {
    await Promise.all(cases.map(scenario => check(browser, origin, width, scenario)));
  }
} finally {
  await browser?.close();
  await server.close();
}
