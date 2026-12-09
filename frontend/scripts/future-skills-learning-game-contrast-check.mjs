/* C02 accessibility regression: local mock authentication and disposable fixture only. */
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const frontend = "5319", fixture = "8189";
const dir = "/tmp/c02-visual-closure-captures";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true });
const page = await context.newPage();
page.setDefaultTimeout(15000);
const measurements = [];
function rgb(text) {
  const values = text.match(/[\d.]+/g)?.map(Number);
  assert.ok(values && values.length >= 3 && (values.length < 4 || values[3] === 1), `Expected opaque RGB: ${text}`);
  return values.slice(0, 3);
}
function ratio(a, b) {
  const luminance = (v) => v.map((n) => { const x = n / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }).reduce((s, n, i) => s + n * [0.2126, 0.7152, 0.0722][i], 0);
  const x = luminance(rgb(a)), y = luminance(rgb(b));
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
async function colors(locator) {
  return locator.evaluate((el) => {
    const style = getComputedStyle(el);
    return { color: style.color, background: style.backgroundColor, border: style.borderTopColor, borderWidth: style.borderTopWidth, outline: style.outlineColor, outlineWidth: style.outlineWidth, outlineStyle: style.outlineStyle };
  });
}
async function checkStage(stage, width, dark) {
  const nav = page.getByRole("navigation", { name: "Game project stages" });
  const buttons = nav.getByRole("button");
  assert.equal(await buttons.count(), 4);
  for (let i = 0; i < 4; i++) {
    const badge = await colors(buttons.nth(i).locator("span"));
    const contrast = ratio(badge.color, badge.background);
    assert.ok(contrast >= 4.5, `Stage ${stage}, badge ${i + 1}, ${width}, dark ${dark}: ${contrast}`);
    measurements.push({ type: "stage-number", stage, index: i + 1, width, dark, contrast });
  }
  assert.equal(await buttons.nth(stage).getAttribute("aria-current"), "step");
}
async function capture(name, selector = ".fs-game-workshop") {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(400);
    for (const dark of [false, true]) {
      await page.evaluate((value) => document.body.classList.toggle("dark-mode", value), dark);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Horizontal overflow ${name} ${width} ${dark}`);
      await page.locator(selector).first().screenshot({ path: `${dir}/${name}-${width}-${dark ? "dark" : "light"}.png` });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => document.body.classList.remove("dark-mode"));
}
try {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === frontend ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic student" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url()); url.hostname = "127.0.0.1"; url.port = fixture;
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.goto(`http://127.0.0.1:${frontend}/`);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  for (let i = 0; i < 25; i++) {
    await page.getByText(`Question ${i + 1} of 25`, { exact: true }).waitFor();
    await page.getByRole("radio", { name: "Not sure yet", exact: true }).check();
    await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore Skill Quests" }).click();
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
  const quest = page.getByRole("button", { name: /Open quest 2: Invent a Learning Game/ }).first();
  await quest.click();
  await page.getByLabel("Game title").fill("Contrast test game");
  await page.getByLabel("School concept").fill("A classroom concept");
  await page.getByLabel("Learning goal").fill("Practise explaining ideas");
  const options = ["Board game", "Card game", "Quiz game", "Other original game"];
  for (const option of options) {
    await page.getByRole("button", { name: option, exact: true }).click();
    assert.equal(await page.getByRole("button", { name: option, exact: true }).getAttribute("aria-pressed"), "true");
  }
  const board = page.getByRole("button", { name: "Board game", exact: true });
  await board.click();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const dark of [false, true]) {
      await page.evaluate((v) => document.body.classList.toggle("dark-mode", v), dark);
      await board.hover();
      const button = await colors(board), label = await colors(board.locator("strong")), icon = await colors(board.locator("span"));
      const text = ratio(label.color, button.background), iconRatio = ratio(icon.color, button.background), border = ratio(button.border, button.background);
      assert.ok(text >= 4.5 && iconRatio >= 3 && border >= 3 && parseFloat(button.borderWidth) >= 2, JSON.stringify({ width, dark, button, label, icon, text, iconRatio, border }));
      measurements.push({ type: "selected-board-hover", width, dark, text, icon: iconRatio, border });
      await page.getByLabel("Learning goal").focus();
      await page.keyboard.press("Tab");
      assert.equal(await board.evaluate((el) => el === document.activeElement), true, "Tab order from learning goal to Board game");
      assert.equal(await board.evaluate((el) => el.matches(":focus-visible")), true);
      const focus = await colors(board);
      assert.notEqual(focus.outlineStyle, "none");
      assert.ok(parseFloat(focus.outlineWidth) >= 3);
      await board.screenshot({ path: `${dir}/focus-board-${width}-${dark ? "dark" : "light"}.png` });
      const nav = page.getByRole("navigation", { name: "Game project stages" });
      await nav.getByRole("button", { name: /Discover/ }).focus();
      await page.keyboard.press("Tab");
      const stage = nav.getByRole("button", { name: /Design your game/ });
      assert.equal(await stage.evaluate((el) => el === document.activeElement && el.matches(":focus-visible")), true);
      assert.ok(parseFloat((await colors(stage)).outlineWidth) >= 3);
      await nav.screenshot({ path: `${dir}/focus-stage-${width}-${dark ? "dark" : "light"}.png` });
      await checkStage(0, width, dark);
    }
  }
  await capture("discover");
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByLabel("Space label").fill("Start");
  await page.getByLabel("Space role").selectOption("Start");
  await page.getByRole("button", { name: "Add playing piece" }).click();
  await page.getByLabel("Element label").fill("Explorer");
  await capture("board");
  await page.getByLabel("Game format").selectOption("Card game");
  await page.getByRole("button", { name: "Add card or prompt" }).click();
  await page.getByLabel("Element label").fill("Discuss an idea");
  await capture("cards");
  await page.getByLabel("Game format").selectOption("Board game");
  await page.getByRole("button", { name: "Rules", exact: true }).click();
  await page.getByLabel("How to begin").fill("Choose a piece");
  await page.getByLabel("What players do on a turn").fill("Discuss an idea");
  await capture("rules");
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByLabel("What was tested").fill("Synthetic observation only");
  await capture("play-test");
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByLabel("Proposed improvement").fill("Clarify the turn");
  await capture("review");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const dark of [false, true]) {
      await page.evaluate((v) => document.body.classList.toggle("dark-mode", v), dark);
      for (let stage = 0; stage < 4; stage++) {
        await page.getByRole("navigation", { name: "Game project stages" }).getByRole("button").nth(stage).click();
        await checkStage(stage, width, dark);
      }
    }
  }
  await page.setViewportSize({ width: 390, height: 900 });
  await page.getByRole("navigation", { name: "Game project stages" }).getByRole("button").nth(1).tap();
  await page.getByRole("button", { name: /Space 2:/ }).tap();
  assert.equal(await page.getByRole("button", { name: /Space 2:/ }).getAttribute("aria-pressed"), "true");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByText("Draft saved successfully.").waitFor();
  const api = `http://127.0.0.1:${fixture}/api/future-skills/submissions/C02?version=1`;
  const headers = { authorization: "Bearer fixture-student-8" };
  const saved = await (await fetch(api, { headers })).json();
  assert.equal(saved.attempts.length, 0);
  assert.ok(saved.draft.artifact.includes("Explorer"));
  assert.ok(saved.draft.artifact.includes("Discuss an idea"));
  await page.getByRole("button", { name: "← Back to world" }).click();
  await quest.click();
  assert.equal(await page.getByLabel("Game title").inputValue(), "Contrast test game");
  await page.getByRole("button", { name: "Next stage" }).click();
  assert.equal(await page.getByRole("button", { name: "Piece 1: Explorer" }).count(), 1);
  await capture("resumed");
  await page.getByRole("button", { name: "Review saved draft" }).click();
  await page.getByRole("button", { name: "Submit saved draft" }).click();
  await page.getByText(/Pending human review/).waitFor();
  const submitted = await (await fetch(api, { headers })).json();
  assert.equal(submitted.attempts.length, 1);
  assert.equal(submitted.attempts[0].artifact, saved.draft.artifact);
  assert.equal(submitted.attempts[0].draft_revision, saved.draft.revision);
  await writeFile(`${dir}/measurements.json`, JSON.stringify(measurements, null, 2));
  console.log("PASS: selected contrast/hover/focus, stage badges/navigation, formats, keyboard tab order, mobile touch, draft resume and one human-review submission");
} catch (error) {
  await page.screenshot({ path: `${dir}/failure.png`, fullPage: true }).catch(() => {});
  console.error("FAIL:", error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
