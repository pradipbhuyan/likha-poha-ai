import { chromium } from "@playwright/test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const base = "http://127.0.0.1:60727";
const headers = { authorization: "Bearer fixture-student-8" };
const dir = await mkdtemp(join(tmpdir(), "c04-contrast-"));
const before = await (await fetch(`${base}/api/future-skills/submissions/C04?version=1`, { headers })).json();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(15000);
const measurements = [];
function ratio(fg, bg) {
  const rgb = (s) => {
    const values = s.match(/[\d.]+/g)?.map(Number);
    assert.ok(values && values.length >= 3 && (values.length === 3 || values[3] === 1), `nonopaque color ${s}`);
    return values.slice(0, 3);
  };
  const lum = (s) => rgb(s).map((n) => { const x = n / 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0);
  const a = lum(fg), b = lum(bg);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}
async function measure(selector, parent, view) {
  const list = page.locator(selector);
  assert.ok(await list.count(), `missing ${selector} in ${view}`);
  for (let i = 0; i < await list.count(); i++) {
    const colors = await list.nth(i).evaluate((el, ancestor) => ({ text: el.textContent, fg: getComputedStyle(el).color, bg: getComputedStyle(el.closest(ancestor)).backgroundColor }), parent);
    const contrast = ratio(colors.fg, colors.bg);
    measurements.push({ view, ...colors, contrast });
    assert.ok(contrast >= 4.5, `${view}: ${JSON.stringify(colors)} ratio=${contrast}`);
  }
}
async function capture(name, width, dark) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.evaluate((v) => document.body.classList.toggle("dark-mode", v), dark);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true, animations: "disabled" });
}
try {
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    return u.hostname === "127.0.0.1" && u.port === "5329" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic C04 capture" }, authProfile: { grade: "Grade 8" } });
  await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const u = new URL(route.request().url()); u.hostname = "127.0.0.1"; u.port = "60727";
    return route.continue({ url: u.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
  });
  await page.goto("http://127.0.0.1:5329/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
  await page.getByRole("button", { name: /Open quest 4: Three Ways to Save Water/ }).first().click();
  await page.getByLabel("Project title").waitFor();
  assert.equal(await page.getByLabel("Project title").inputValue(), "Save Every Drop");
  await capture("discover-mobile-dark", 390, true);
  await measure(".fs-water-discover > p", ".fs-water-discover", "discover-mobile-dark");
  await page.getByRole("button", { name: "3. Build a prototype" }).click();
  await page.getByRole("button", { name: /After row 3, column 3: Turn tap off/ }).click();
  for (const [name, width, dark] of [["prototype-desktop-dark", 1440, true], ["prototype-mobile-dark", 390, true], ["prototype-desktop-light", 1440, false]]) {
    await capture(name, width, dark);
    await measure(".fs-water-builder .fs-water-label", "button", name);
  }
  await page.getByRole("button", { name: "4. Improve & review" }).click();
  await capture("review-desktop-dark", 1440, true);
  await measure(".fs-water-review .fs-water-label", "button", "review-desktop-dark");
  const after = await (await fetch(`${base}/api/future-skills/submissions/C04?version=1`, { headers })).json();
  assert.equal(after.draft.artifact, before.draft.artifact);
  assert.equal(after.draft.revision, before.draft.revision);
  assert.deepEqual(after.attempts, before.attempts);
  await writeFile(join(dir, "measurements.json"), JSON.stringify(measurements, null, 2));
  console.log(`PASS evidence=${dir} minimum=${Math.min(...measurements.map((m) => m.contrast)).toFixed(2)} measurements=${measurements.length}`);
} catch (error) {
  await page.screenshot({ path: join(dir, "failure.png"), fullPage: true }).catch(() => {});
  console.error(`FAIL evidence=${dir}`, error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
