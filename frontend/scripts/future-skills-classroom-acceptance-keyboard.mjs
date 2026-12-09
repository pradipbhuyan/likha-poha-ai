import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const dir = await mkdtemp(join(tmpdir(), "c03-keyboard-"));
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
try {
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    return u.hostname === "127.0.0.1" && u.port === "5319" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic C03 learner" }, authProfile: { grade: "Grade 8" } });
  await page.route((u) => ["localhost", "127.0.0.1"].includes(u.hostname) && ["8000", "8001", "8049"].includes(u.port) && u.pathname.startsWith("/api/future-skills"), (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const u = new URL(route.request().url()); u.hostname = "127.0.0.1"; u.port = "63324";
    return route.continue({ url: u.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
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
  await page.getByRole("button", { name: "Revise your work" }).click();
  await page.addStyleTag({ content: "* { pointer-events: none !important; }" });
  async function tabTo(locator) {
    for (let i = 0; i < 250; i++) {
      if (await locator.evaluate((e) => e === document.activeElement).catch(() => false)) return;
      await page.keyboard.press("Tab");
    }
    throw new Error(`Control not reached through Tab: ${locator}`);
  }
  async function activate(name, key = "Enter") {
    await tabTo(page.getByRole("button", { name, exact: true }));
    await page.keyboard.press(key);
  }
  await activate("Next stage");
  const library = page.getByLabel("Furniture library");
  await tabTo(library);
  await page.keyboard.press("s");
  await page.keyboard.press("Enter");
  const chosen = await library.inputValue();
  assert.ok(chosen);
  const place = page.getByRole("button", { name: "Place selected library item" });
  await tabTo(place);
  await page.keyboard.press("Space");
  await activate("Row 2, column 2: empty");
  const label = page.getByLabel("Item label");
  await tabTo(label);
  await page.keyboard.press("Meta+A");
  await page.keyboard.type("Keyboard furniture");
  await page.getByRole("group", { name: "Selected item" }).screenshot({ path: `${dir}/focus.png` });
  await activate("Move selected item");
  await activate("Row 2, column 3: empty");
  assert.equal(await page.getByRole("button", { name: "Row 2, column 3: Keyboard furniture" }).count(), 1);
  await activate("Remove selected item", "Space");
  await activate("Next stage");
  await activate("Row 2, column 3: empty");
  await activate("Add annotation at selected cell", "Space");
  const annotation = page.getByLabel("Annotation label");
  await tabTo(annotation);
  await page.keyboard.type("Keyboard annotation");
  const help = page.getByLabel("Who does it help and why?");
  await tabTo(help);
  await page.keyboard.type("A keyboard-only explanation.");
  await activate("Next stage");
  assert.ok((await page.locator(".fs-class-review").innerText()).includes("Keyboard annotation"));
  await activate("Previous stage");
  await tabTo(page.getByRole("button", { name: /Keyboard annotation/ }));
  await page.keyboard.press("Enter");
  assert.equal(await page.getByLabel("Who does it help and why?").inputValue(), "A keyboard-only explanation.");
  console.log(`PASS partial keyboard-only C03 editing; pointer disabled; focus capture ${dir}/focus.png; save/resume NOT VERIFIED (fixture read-only)`);
} catch (error) {
  await page.screenshot({ path: `${dir}/failure.png`, fullPage: true }).catch(() => {});
  console.error(`FAIL keyboard evidence=${dir}`, error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
