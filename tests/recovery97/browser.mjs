// Optional authenticated UI check, run against the same loopback fixtures as integration.mjs.
import { chromium, expect } from "@playwright/test";
import { handle } from "../../supabase/functions/school-recovery/service.ts";
import { readFile } from "node:fs/promises";
export async function browserCheck(svc, cloud, admin, snapshot) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ?? "/usr/bin/chromium",
    headless: true,
    args: ["--no-sandbox"],
  });
  const ctx = await browser.newContext({ serviceWorkers: "block" });
  const web = "http://127.0.0.1:5173", api = "http://127.0.0.1:55434";
  const p = await ctx.newPage();
  try {
    await ctx.route("**/*", async (route) => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin === "https://backup.example.test") {
        return route.fulfill({
          status: 200,
          headers: { "Access-Control-Allow-Origin": web },
          body: Buffer.from(cloud.get(url.pathname.slice(1)).data),
        });
      }
      if (![web, api].includes(url.origin)) return route.abort();
      if (url.pathname !== "/functions/v1/school-recovery") return route.continue();
      if (req.method() === "OPTIONS") {
        return route.fulfill({
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": web,
            "Access-Control-Allow-Headers": "*",
            "Access-Control-Allow-Methods": "POST",
          },
        });
      }
      const token = req.headers().authorization?.split(" ")[1];
      const actor = token && JSON.parse(Buffer.from(token.split(".")[1], "base64url")).sub;
      const r = await handle(
        new Request(req.url(), {
          method: "POST",
          body: req.postData(),
          headers: { "test-user": actor === admin ? admin : "" },
        }),
        svc,
      );
      const body = await r.json();
      if (body.urls) body.urls = body.urls.map((k) => "https://backup.example.test/" + k);
      await route.fulfill({
        status: r.status,
        headers: Object.fromEntries(r.headers),
        body: JSON.stringify(body),
      });
    });
    await p.goto(web + "/login?portal=admin");
    await p.locator("input[type=email]").fill("admin-a@example.test");
    await p.locator("input[type=password]").fill("Synthetic-QA-only-210");
    await p.locator("button[type=submit]").click();
    await expect(p).not.toHaveURL(/login/, { timeout: 15000 });
    await p.goto(web + "/backups");
    const toggle = p.getByRole("checkbox", { name: "نسخ تلقائي كل يوم" });
    await expect(toggle).toBeEnabled({ timeout: 15000 });
    await p.getByRole("button", { name: "تنزيل مشفّر", exact: true }).first().click();
    await p.getByLabel("كلمة مرور التنزيل (12 حرفًا على الأقل)").fill("synthetic-password97");
    await p.getByLabel("تأكيد كلمة المرور", { exact: true }).fill("synthetic-password97");
    const downloading = p.waitForEvent("download", { timeout: 15000 });
    await p.getByRole("button", { name: "تنزيل الملف", exact: true }).click();
    const file = await downloading;
    expect(file.suggestedFilename()).toContain(snapshot);
    await p.getByLabel("كلمة مرور الملف المشفر (إن وجدت)").fill("synthetic-password97");
    await p.locator("input[type=file]").setInputFiles({
      name: file.suggestedFilename(),
      mimeType: "application/octet-stream",
      buffer: await readFile(await file.path()),
    });
    await expect(p.getByRole("status").filter({ hasText: "الملفات 4" })).toBeVisible({ timeout: 10000 });
    await p.getByRole("button", { name: "فحص ومقارنة" }).first().click();
    await expect(p.getByText("لم يُعثر على عناصر مفقودة في المدرسة.")).toBeVisible();
    console.log("PASS Chromium encrypted download, local validation, registry and cloud dry-run");
  } catch (e) {
    console.log((await p.locator("body").innerText()).slice(-1100));
    throw e;
  } finally {
    await browser.close();
  }
}
