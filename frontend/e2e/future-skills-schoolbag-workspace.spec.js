import { mkdir } from "node:fs/promises";
import process from "node:process";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

test("C01 compact workspace preserves eight features through human review", async ({ page, request }) => {
  test.setTimeout(180000);
  const fixture = process.env.C01_FIXTURE_PORT || "8161";
  const evidence = process.env.C01_EVIDENCE_DIR || "/tmp/c01-compact-workspace-20260712";
  await mkdir(evidence, { recursive: true });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5299" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic student" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = fixture;
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("http://127.0.0.1:5299/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  for (let i = 0; i < 25; i++) {
    await expect(page.getByText(`Question ${i + 1} of 25`, { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: "Not sure yet", exact: true }).check();
    await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore Skill Quests" }).click();
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
  const quest = page.getByRole("button", { name: /Open quest 1: Redesign the School Bag/ }).first();
  await quest.click();
  await page.getByLabel("Who needs the bag?").fill("Students carrying books");
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByLabel("Concept 1 name").fill("Comfort explorer");
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByLabel("Chosen concept").selectOption("0");
  const names = ["Bottle pocket", "Padded straps", "Reflective strip", "Lunch compartment", "Easy-grip handle", "Pencil organiser", "Rain cover", "Book divider"];
  for (let i = 0; i < names.length; i++) {
    await page.getByRole("button", { name: "Add labelled feature" }).click();
    await expect(page.locator(".fs-bag-selected-editor")).toHaveCount(1);
    await page.getByLabel(`Feature ${i + 1} label`).fill(names[i]);
    await page.getByLabel(`Feature ${i + 1} location`).selectOption(i < 4 ? "front" : "left");
  }
  const list = page.locator(".fs-bag-workspace .fs-bag-feature-list");
  for (let i = 0; i < names.length; i++) {
    await list.getByRole("button", { name: new RegExp(names[i]) }).click();
    await expect(page.getByLabel(`Feature ${i + 1} label`)).toHaveValue(names[i]);
    await expect(page.locator(".fs-bag-selected-editor")).toHaveCount(1);
    await expect(page.getByRole("button", { name: `${i < 4 ? "Front" : "Left side"}: 4 labelled features` })).toHaveAttribute("aria-pressed", "true");
  }
  await list.getByRole("button", { name: /Reflective strip/ }).click();
  await page.getByLabel("How feature 3 helps").fill("Makes the student visible");
  await list.getByRole("button", { name: /Rain cover/ }).focus();
  await page.keyboard.press("Enter");
  await list.getByRole("button", { name: /Reflective strip/ }).click();
  await expect(page.getByLabel("How feature 3 helps")).toHaveValue("Makes the student visible");
  await list.getByRole("button", { name: /Book divider/ }).click();
  await page.getByRole("button", { name: "Remove feature 8" }).click();
  await expect(page.getByRole("button", { name: "Left side: 3 labelled features" })).toBeVisible();
  await page.getByRole("button", { name: "Add labelled feature" }).click();
  await page.getByLabel("Feature 8 label").fill("Book divider");
  await page.getByLabel("Feature 8 location").selectOption("left");
  await page.getByRole("button", { name: "Front: 4 labelled features" }).click();
  await expect(list.locator(".fs-bag-group-member")).toHaveCount(4);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const dark of [false, true]) {
      await page.evaluate((enabled) => document.body.classList.toggle("dark-mode", enabled), dark);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.locator(".fs-bag-editor").screenshot({ path: `${evidence}/stage3-${width}-${dark ? "dark" : "light"}.png` });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => document.body.classList.remove("dark-mode"));
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved successfully.")).toBeVisible();
  const url = `http://127.0.0.1:${fixture}/api/future-skills/submissions/C01?version=1`;
  const headers = { authorization: "Bearer fixture-student-8" };
  const saved = await (await request.get(url, { headers })).json();
  expect(saved.draft.artifact).toContain("Makes the student visible");
  await page.getByRole("button", { name: "← Back to world" }).click();
  await quest.click();
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByRole("button", { name: "Next stage" }).click();
  await expect(list.locator("li")).toHaveCount(8);
  await list.getByRole("button", { name: /Reflective strip/ }).click();
  await expect(page.getByLabel("How feature 3 helps")).toHaveValue("Makes the student visible");
  await page.getByRole("button", { name: "Review saved draft" }).click();
  await expect(page.getByRole("heading", { name: "Review your saved work" })).toBeVisible();
  await page.getByRole("button", { name: "Submit saved draft" }).click();
  await expect(page.getByText(/Pending human review/)).toBeVisible();
  const submitted = await (await request.get(url, { headers })).json();
  expect(submitted.attempts).toHaveLength(1);
  expect(submitted.attempts[0].artifact).toBe(saved.draft.artifact);
  expect(submitted.attempts[0].feedback.type).not.toBe("objective");
});
