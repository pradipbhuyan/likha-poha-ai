/* Read-only C02 board-label check using the existing isolated Fraction Quest submission. */
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdtemp, copyFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const dir = await mkdtemp(join(tmpdir(), "c02-board-label-review-"));
const fixture = "http://127.0.0.1:52517";
const token = "fixture-student-8";
const labels = ["Start", "1/2 or 3/4?", "2/3 or 5/6?", "3/5 or 7/10?", "Equal? 4/8 and 1/2", "Bonus step", "5/8 or 3/4?", "Simplify 6/9", "Order three fractions", "7/8 or 5/6?", "Explain your method", "Finish"];
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true });
const captures = [];
try {
  const response = await fetch(`${fixture}/api/future-skills/submissions/C02?version=1`, { headers: { authorization: `Bearer ${token}` } });
  const before = await response.json();
  assert.equal(before.attempts.length, 1);
  assert.equal(before.attempts[0].id, "9ae32892-64dd-468d-aeb9-70663968f1a4");
  await copyFile("/tmp/fraction-quest-1f3c6007-fc2d-4a14-8170-f96e1207a7fe/03-complete-board.png", `${dir}/before-desktop-light.png`);
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    return u.hostname === "127.0.0.1" && u.port === "5319" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Fraction Quest synthetic student" }, authProfile: { grade: "Grade 8" } });
  await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const u = new URL(route.request().url()); u.hostname = "127.0.0.1"; u.port = "52517";
    return route.continue({ url: u.toString(), headers: { ...route.request().headers(), authorization: `Bearer ${token}` } });
  });
  await page.goto("http://127.0.0.1:5319/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
  await page.getByRole("button", { name: /Open quest 2: Invent a Learning Game/ }).first().click();
  await page.getByText(/Pending human review/).waitFor();
  const snapshot = page.getByRole("region", { name: "Submitted work" });
  const disclosure = snapshot.locator(".fs-game-space-disclosure");
  await disclosure.locator("summary").focus();
  await page.keyboard.press("Enter");
  assert.equal(await disclosure.evaluate((el) => el.open), true);
  for (const label of labels) assert.ok((await disclosure.innerText()).includes(label));
  await disclosure.locator("summary").click();
  await page.getByRole("button", { name: "Revise your work" }).click();
  await page.getByRole("button", { name: "Next stage" }).click();
  const board = page.getByRole("region", { name: "Game design preview" });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(700);
    const close = page.getByRole("button", { name: "Close navigation menu" });
    const box = await close.count() ? await close.boundingBox() : null;
    if (box && box.x >= 0 && box.x < width) await close.click();
    for (const dark of [false, true]) {
      await page.evaluate((enabled) => document.body.classList.toggle("dark-mode", enabled), dark);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const geometry = await page.locator(".fs-game-board").evaluate((el) => {
        const buttons = [...el.querySelectorAll("button")];
        return {
          count: buttons.length,
          overflow: buttons.some((b) => b.scrollWidth > b.clientWidth || b.scrollHeight > b.clientHeight),
          overlap: buttons.some((a, i) => buttons.slice(i + 1).some((b) => {
            const x = a.getBoundingClientRect(), y = b.getBoundingClientRect();
            return x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom;
          })),
        };
      });
      assert.deepEqual(geometry, { count: 12, overflow: false, overlap: false });
      const name = `after-${width}-${dark ? "dark" : "light"}.png`;
      await board.screenshot({ path: `${dir}/${name}` });
      captures.push(name);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => document.body.classList.remove("dark-mode"));
  const target = page.getByRole("button", { name: "Space 9: Order three fractions, Challenge" });
  await target.focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.getByLabel("Space label").inputValue(), "Order three fractions");
  assert.equal(await target.getAttribute("aria-pressed"), "true");
  assert.equal(await target.evaluate((el) => el.matches(":focus-visible")), true);
  const long = "A".repeat(100);
  await page.getByLabel("Space label").fill(long);
  await page.getByRole("button", { name: "Space 8: Simplify 6/9, Challenge" }).click();
  await page.getByRole("button", { name: `Space 9: ${long}, Challenge` }).click();
  assert.equal(await page.getByLabel("Space label").inputValue(), long);
  const editorDisclosure = page.locator(".fs-game-workshop .fs-game-space-disclosure");
  await editorDisclosure.locator("summary").click();
  assert.ok((await editorDisclosure.innerText()).includes(long));
  await page.setViewportSize({ width: 390, height: 900 });
  await page.getByRole("button", { name: `Space 9: ${long}, Challenge` }).tap();
  assert.equal(await page.getByLabel("Space label").inputValue(), long);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByLabel("Game format").selectOption("Card game");
  await page.getByRole("button", { name: "Add card or prompt" }).click();
  await page.getByLabel("Element label").fill("Card regression");
  assert.ok((await page.getByRole("region", { name: "Game design preview" }).innerText()).includes("Card regression"));
  const after = await (await fetch(`${fixture}/api/future-skills/submissions/C02?version=1`, { headers: { authorization: `Bearer ${token}` } })).json();
  assert.equal(after.attempts.length, 1);
  assert.equal(after.attempts[0].artifact, before.attempts[0].artifact);
  assert.equal(after.draft, before.draft);
  const gallery = `<!doctype html><meta charset="utf-8"><title>C02 board label before and after</title><style>body{font:16px system-ui;max-width:1100px;margin:2rem auto;background:#eef4ff;color:#102b59}img{max-width:100%;height:auto;border:1px solid #9ab}figure{margin:2rem 0}</style><h1>C02 Fraction Quest board labels</h1><p>Before uses the prior synthetic run. After views use the same submitted work; no fixture writes.</p>${["before-desktop-light.png", ...captures].map((n) => `<figure><figcaption>${n}</figcaption><a href="${n}"><img src="${n}" alt="${n}"></a></figure>`).join("")}`;
  await writeFile(`${dir}/index.html`, gallery);
  console.log(`PASS: 12-space geometry, keyboard/touch selection, full-label disclosure in review/editor, 100-character label, card fallback; fixture unchanged. Gallery: ${dir}/index.html`);
} catch (error) {
  await page.screenshot({ path: `${dir}/failure.png`, fullPage: true }).catch(() => {});
  console.error(`FAIL: ${dir}`, error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
