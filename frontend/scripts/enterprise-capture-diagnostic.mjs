import { chromium } from "@playwright/test";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const origin = "http://127.0.0.1:5329";
const api = "http://127.0.0.1:58241";
const headers = { authorization: "Bearer fixture-student-8" };
async function work(id) {
  const r = await fetch(`${api}/api/future-skills/submissions/${id}?version=1`, { headers });
  assert.equal(r.status, 200);
  return r.json();
}
const ids = ["E01", "E02", "E03", "E04"];
const before = await Promise.all(ids.map(work));
const dir = await mkdtemp(join(tmpdir(), "enterprise-capture-diagnostic-"));
const browser = await chromium.launch({ headless: process.env.ENTERPRISE_HEADED !== "1" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(30000);
try {
  await page.route("**/*", (r) => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8" }, authProfile: { grade: "Grade 8" } });
  await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (r) => {
    if (r.request().method() !== "GET") return r.abort();
    const u = new URL(r.request().url());
    u.hostname = "127.0.0.1"; u.port = "58241";
    return r.continue({ url: u.toString(), headers: { ...r.request().headers(), ...headers } });
  });
  await page.goto(origin);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Enterprise Village", exact: true }).click();
  await page.getByRole("button", { name: /Open quest 4: Discover a Community Need/ }).first().click();
  const target = page.getByLabel("Community service design workspace");
  await target.waitFor();
  const results = [];
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
    });
    const geometry = await page.evaluate(() => {
      const root = document.documentElement;
      const r = document.querySelector(".ev-workspace").getBoundingClientRect();
      return { innerWidth, clientWidth: root.clientWidth, scrollWidth: root.scrollWidth, scrollHeight: root.scrollHeight, dpr: devicePixelRatio, workspace: { x: r.x, y: r.y + scrollY, width: r.width, height: r.height } };
    });
    const full = await page.screenshot({ path: join(dir, `full-${width}.png`), fullPage: true, animations: "disabled" });
    const element = await target.screenshot({ path: join(dir, `element-${width}.png`), animations: "disabled" });
    results.push({ width, geometry, fullPng: { width: full.readUInt32BE(16), height: full.readUInt32BE(20) }, elementPng: { width: element.readUInt32BE(16), height: element.readUInt32BE(20) } });
  }
  for (let i = 0; i < ids.length; i++) assert.deepEqual(await work(ids[i]), before[i]);
  await writeFile(join(dir, "geometry.json"), JSON.stringify(results, null, 2));
  console.log("DIAGNOSTIC", dir, JSON.stringify(results, null, 2));
} finally { await browser.close(); }
