import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test("C01 supports keyboard navigation and touch annotation editing", async ({ page }) => {
  test.setTimeout(120000);
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5299" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role: "student", grade: "Grade 8", username: "Synthetic student" },
    authProfile: { grade: "Grade 8" },
  });
  await page.route(url => ["localhost", "127.0.0.1"].includes(url.hostname) &&
    ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), route => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = "8163";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.goto("http://127.0.0.1:5299/");
  await page.getByRole("button", { name: "Login", exact: true }).tap();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).tap();
  await page.getByRole("button", { name: "Open navigation menu" }).tap();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).tap();
  await page.getByRole("button", { name: "Start assessment" }).tap();
  for (let i = 0; i < 25; i++) {
    await expect(page.getByText(`Question ${i + 1} of 25`, { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: "Not sure yet", exact: true }).check();
    await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).tap();
  }
  await page.getByRole("button", { name: "Explore Skill Quests" }).tap();
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).tap();
  await page.getByRole("button", { name: /Open quest 1: Redesign the School Bag/ }).first().tap();
  await page.getByLabel("Who needs the bag?").tap();
  await page.getByLabel("Who needs the bag?").fill("Students");
  const next = page.getByRole("button", { name: "Next stage" });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Concept 1 name")).toBeVisible();
  await next.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Add labelled feature" }).tap();
  await page.getByLabel("Feature 1 label").tap();
  await page.getByLabel("Feature 1 label").fill("Pocket");
  await page.getByRole("button", { name: "Front: 1 labelled feature" }).tap();
  await expect(page.locator(".fs-bag-feature-list li").first().locator("button")).toHaveAttribute("aria-pressed", "true");
  await page.locator(".fs-bag-feature-list li").first().locator("button").tap();
  await expect(page.getByRole("button", { name: "Front: 1 labelled feature" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Choose location on bag" }).tap();
  await page.getByRole("button", { name: "Place feature 1 on Right side" }).tap();
  await expect(page.getByLabel("Feature 1 location")).toHaveValue("right");
  await page.getByRole("button", { name: "Place feature 1 on Bottom" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Feature 1 location")).toHaveValue("bottom");
  await page.getByLabel("Feature 1 location").selectOption("right");
  await expect(page.locator(".fs-bag-workspace .fs-bag-feature-list")).toContainText("Pocket");
  await expect(page.locator(".fs-bag-workspace .fs-bag-feature-list")).toContainText("Right side");
  await page.getByRole("button", { name: "Show zone counts" }).tap();
  await expect(page.getByRole("button", { name: "Right side: 1 labelled feature" })).toBeVisible();
  await page.getByRole("button", { name: "Remove feature 1" }).tap();
  await expect(page.locator(".fs-bag-workspace .fs-bag-feature-list")).not.toContainText("Pocket");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
