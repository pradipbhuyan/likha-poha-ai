/* C03 read-only synthetic browser verification and visual evidence. */
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const fixture = "http://127.0.0.1:58353";
const headers = { authorization: "Bearer fixture-student-8" };
const dir = await mkdtemp(join(tmpdir(), "c03-review-"));
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true });
const screenshots = [];
try {
  const health = await (await fetch(`${fixture}/health`)).json();
  assert.ok(health.mode.includes("synthetic fixture"));
  const before = await (await fetch(`${fixture}/api/future-skills/submissions/C03?version=1`, { headers })).json();
  assert.equal(before.attempts.length, 1);
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    return u.hostname === "127.0.0.1" && u.port === "5319" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic C03 learner" }, authProfile: { grade: "Grade 8" } });
  await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const u = new URL(route.request().url()); u.hostname = "127.0.0.1"; u.port = "58353";
    return route.continue({ url: u.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
  });
  await page.goto("http://127.0.0.1:5319/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
  await page.getByRole("button", { name: /Open quest 3: Design an Inclusive Classroom/ }).first().click();
  await page.getByText(/Pending human review/).waitFor();
  const submittedRegion = page.getByRole("region", { name: "Submitted work" });
  const saved = JSON.parse(before.attempts[0].artifact.split("\n", 2)[1]);
  assert.equal(saved.objects.length, 9);
  assert.equal(saved.annotations.length, 1);
  assert.deepEqual(saved.route.path, ["0,0", "0,1", "0,2", "0,3"]);
  for (const object of saved.objects) {
    const cellName = new RegExp(`^Row ${object.y + 1}, column ${object.x + 1}:`);
    const found = submittedRegion.getByRole("button", { name: cellName });
    assert.equal(await found.count(), 1);
    assert.ok((await found.getAttribute("aria-label")).includes(object.label));
  }
  const submittedText = await submittedRegion.innerText();
  for (const text of [saved.scenario, saved.rationale, saved.improvement, saved.annotations[0].label, saved.annotations[0].help, "Door / entrance", "Reading corner"]) {
    assert.ok(submittedText.includes(text), `Submitted review missing ${text}`);
  }
  const items = submittedRegion.locator(".fs-class-plan details");
  await items.locator("summary").click();
  assert.ok((await items.innerText()).includes("Flexible desk — row 2, column 5, rotation 90°"));
  await page.getByRole("button", { name: "Revise your work" }).click();
  await page.getByRole("button", { name: "Next stage" }).click();
  async function capture(name, selector) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(700);
      const close = page.getByRole("button", { name: "Close navigation menu" });
      const box = await close.count() ? await close.boundingBox() : null;
      if (box && box.x >= 0 && box.x < width) await close.click();
      for (const dark of [false, true]) {
        await page.evaluate((v) => document.body.classList.toggle("dark-mode", v), dark);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        const filename = `${name}-${width}-${dark ? "dark" : "light"}.png`;
        await page.locator(selector).first().screenshot({ path: `${dir}/${filename}` });
        screenshots.push(filename);
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => document.body.classList.remove("dark-mode"));
  }
  await capture("designer", ".fs-classroom");
  const cell = page.getByRole("button", { name: "Row 2, column 2: empty" });
  await page.getByLabel("Furniture library").selectOption("seat");
  await cell.focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.getByRole("button", { name: "Row 2, column 2: Student seat" }).getAttribute("aria-pressed"), "true");
  await page.getByRole("button", { name: "Move selected item", exact: true }).click();
  await page.getByLabel("Target row").selectOption({ value: "1" });
  await page.getByLabel("Target column").selectOption({ value: "2" });
  await page.getByRole("button", { name: "Use target cell" }).focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.getByRole("button", { name: "Row 2, column 3: Student seat" }).count(), 1);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.getByLabel("Furniture library").selectOption("adjustable");
  await page.getByRole("button", { name: "Row 3, column 2: empty" }).tap();
  assert.equal(await page.getByRole("button", { name: "Row 3, column 2: Adjustable desk" }).count(), 1);
  await page.getByRole("button", { name: "Next stage" }).click();
  assert.equal(await page.locator(".fs-class-note-count").count(), 1);
  await capture("annotated", ".fs-classroom");
  await page.getByRole("button", { name: "Next stage" }).click();
  await capture("review", ".fs-classroom");
  const after = await (await fetch(`${fixture}/api/future-skills/submissions/C03?version=1`, { headers })).json();
  assert.equal(after.attempts.length, 1);
  assert.equal(after.attempts[0].artifact, before.attempts[0].artifact);
  assert.deepEqual(after.draft, before.draft);
  console.log(`PASS: keyboard cell activation/move, mobile touch placement, annotation marker and read-only fixture. Gallery: ${dir}/index.html`);
} catch (error) {
  await page.screenshot({ path: `${dir}/failure.png`, fullPage: true }).catch(() => {});
  console.error(`FAIL: ${dir}`, error);
  process.exitCode = 1;
} finally {
  await writeFile(`${dir}/index.html`, `<!doctype html><meta charset="utf-8"><title>C03 synthetic classroom review</title><h1>C03 synthetic classroom review</h1><p>Mocked Grade 8, conceptual grid; not a real accessibility audit.</p>${screenshots.map((s) => `<figure><figcaption>${s}</figcaption><a href="${s}"><img loading="lazy" style="max-width:100%" src="${s}" alt="${s}"></a></figure>`).join("")}`);
  await browser.close();
}
