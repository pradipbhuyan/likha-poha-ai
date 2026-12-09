import { chromium } from "@playwright/test";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";
import { mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const origin = "http://127.0.0.1:5329", port = 58376, api = `http://127.0.0.1:${port}`;
const headers = { authorization: "Bearer fixture-student-8" };
const dir = await mkdtemp(join(tmpdir(), "communication-geometry-"));
async function state(id) {
  const r = await fetch(`${api}/api/future-skills/submissions/${id}?version=1`, { headers });
  assert.equal(r.status, 200);
  return r.json();
}
const ids = ["M01", "M02", "M03", "M04"];
const before = {};
for (const id of ids) before[id] = await state(id);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(30000);
const results = [];
try {
  await page.route("**/*", r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8" }, authProfile: { grade: "Grade 8" } });
  await page.route(u => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), r => {
    if (r.request().method() !== "GET") return r.abort();
    const u = new URL(r.request().url()); u.hostname = "127.0.0.1"; u.port = String(port);
    return r.continue({ url: u.toString(), headers: { ...r.request().headers(), ...headers } });
  });
  await page.goto(origin);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Communication Bridge", exact: true }).click();
  await page.getByRole("button", { name: /Open quest 2: Listen Before Recommending/ }).first().click();
  await page.getByLabel("Needs and budget comparison").waitFor();
  for (const stage of ["workspace", "review"]) {
    if (stage === "review") {
      await page.getByRole("button", { name: "Review saved draft" }).click();
      await page.getByRole("heading", { name: "Review your saved work" }).waitFor();
    }
    for (const [width, height] of [[390, 844], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      for (const dark of [false, true]) {
        await page.evaluate(v => document.body.classList.toggle("dark-mode", v), dark);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(200);
        const name = `${stage}-${width}-${dark ? "dark" : "light"}`;
        const geometry = await page.evaluate(() => {
          const root = document.documentElement;
          const visible = [...document.querySelectorAll("body *")].filter(el => {
            const s = getComputedStyle(el), r = el.getBoundingClientRect();
            return s.visibility !== "hidden" && s.display !== "none" && r.width > 0 && r.height > 0;
          });
          const overflow = visible.filter(el => { const r = el.getBoundingClientRect(); return r.left < -1 || r.right > document.documentElement.clientWidth + 1; }).slice(0, 20).map(el => ({ tag: el.tagName, cls: String(el.className).slice(0, 100), rect: [el.getBoundingClientRect().left, el.getBoundingClientRect().right] }));
          return { innerWidth, clientWidth: root.clientWidth, scrollWidth: root.scrollWidth, scrollHeight: root.scrollHeight, dpr: devicePixelRatio, overflow };
        });
        await page.screenshot({ path: join(dir, `${name}-full.png`), fullPage: true, animations: "disabled" });
        const target = stage === "workspace" ? page.getByLabel("Needs and budget comparison") : page.getByLabel("Interview and recommendation preview");
        await target.screenshot({ path: join(dir, `${name}-element.png`), animations: "disabled" });
        results.push({ name, geometry, element: await target.boundingBox() });
      }
    }
  }
  for (const id of ids) assert.deepEqual(await state(id), before[id]);
  await writeFile(join(dir, "geometry.json"), JSON.stringify(results, null, 2));
  console.log(`GEOMETRY ${dir}\n${JSON.stringify(results, null, 2)}`);
} finally {
  await browser.close();
}
