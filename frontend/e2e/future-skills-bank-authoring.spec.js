import process from "node:process";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

const fixturePort = process.env.FUTURE_SKILLS_TEST_PORT || "8052";

async function login(page, role) {
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5186" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role, grade: "Grade 8", username: `Fixture ${role}` },
    authProfile: { grade: "Grade 8" },
  });
  await page.route((url) => url.hostname === "127.0.0.1" && ["8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/"), (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith("/api/future-skills") && !url.pathname.startsWith("/api/admin/future-skills")) return route.abort();
    url.port = fixturePort;
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: `Bearer fixture-${role}${role === "student" ? "-8" : ""}` } });
  });
  await page.goto("http://127.0.0.1:5186/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill(`${role}@example.com`);
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: role === "admin" ? "Admin Dashboard" : "Dashboard", exact: true })).toBeVisible({ timeout: 20000 });
}

test("admin authors an objective replacement and student completes it", async ({ page, browser }) => {
  test.setTimeout(120000);
  page.on("dialog", (dialog) => dialog.accept());
  await login(page, "admin");
  const content = page.getByRole("button", { name: "Content & Learning", exact: true });
  if (await content.getAttribute("aria-expanded") === "false") await content.click();
  await page.getByRole("button", { name: "Future Skills Studio", exact: true }).click();
  await page.getByRole("button", { name: "Challenge Management", exact: true }).click();
  await page.getByLabel("Choose a challenge").selectOption("T02:1");
  await page.getByRole("button", { name: "Create new draft version" }).click();
  await page.getByRole("button", { name: "Create or reopen question bank" }).click();
  await page.getByRole("button", { name: "Add question" }).click();
  let question = page.getByRole("group", { name: "Question 1", exact: true });
  await question.getByLabel("Prompt", { exact: true }).fill("Which value is two?");
  await question.getByLabel("Explanation", { exact: true }).fill("Two is the number 2.");
  await question.getByLabel("options label").nth(0).fill("2");
  await question.getByLabel("options label").nth(1).fill("3");
  await question.getByLabel("Correct option").selectOption("a");
  await page.getByRole("button", { name: "Add question" }).click();
  question = page.getByRole("group", { name: "Question 2", exact: true });
  await question.getByLabel("Question type").selectOption("MULTIPLE_CHOICE");
  await question.getByLabel("Prompt", { exact: true }).fill("Select both numbers.");
  await question.getByLabel("Explanation", { exact: true }).fill("Both options are numbers.");
  await question.getByLabel("options label").nth(0).fill("One");
  await question.getByLabel("options label").nth(1).fill("Two");
  await question.getByRole("checkbox", { name: "One" }).check();
  await question.getByRole("checkbox", { name: "Two" }).check();
  await page.getByRole("button", { name: "Validate and save bank" }).click();
  await expect(page.getByText("Question bank saved as an unpublished draft.")).toBeVisible();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page.getByRole("button", { name: "Challenge Management", exact: true }).click();
  await page.getByLabel("Choose a challenge").selectOption("T02:2");
  const restoredBank = page.waitForResponse((response) =>
    response.url().includes("/question-banks/T02/2/1") && response.request().method() === "GET");
  await page.getByRole("button", { name: "Create or reopen question bank" }).click();
  expect((await restoredBank).status()).toBe(200);
  const restoredQuestion = page.locator("fieldset").filter({
    has: page.locator("legend").filter({ hasText: /^Question 1$/ }),
  });
  await expect(restoredQuestion.locator("textarea").first()).toHaveValue("Which value is two?", { timeout: 15000 });
  await restoredQuestion.locator("textarea").nth(2).fill("The number 2 is two.");
  await page.getByRole("button", { name: "Validate and save bank" }).click();
  await expect(page.getByText(/Bank version 1 · Revision 2/)).toBeVisible();
  await page.getByRole("button", { name: "View bank history" }).click();
  await expect(page.getByText("Saved revisions: 1, 2")).toBeVisible();
  const bankUrl = `http://127.0.0.1:${fixturePort}/api/admin/future-skills/question-banks`;
  const savedBank = await page.request.get(`${bankUrl}/T02/2/1`, {
    headers: { Authorization: "Bearer fixture-admin" },
  });
  expect(savedBank.status()).toBe(200);
  const savedDefinition = (await savedBank.json()).definition;
  const stale = await page.request.put(bankUrl, {
    headers: { Authorization: "Bearer fixture-admin" },
    data: { definition: savedDefinition, expected_revision: 1 },
  });
  expect(stale.status()).toBe(409);
  await page.getByRole("button", { name: "Preview student questions" }).click();
  await expect(page.getByRole("heading", { name: "Student preview — no answers or explanations" })).toBeVisible();
  await page.screenshot({ path: "/tmp/fs-bank-admin-desktop.png", fullPage: true });
  await page.getByRole("button", { name: "Simulate publish objective challenge" }).click();
  await expect(page.getByLabel("Choose a challenge").locator('option[value="T02:2"]')).toHaveText("Design My Study Planner App · v2 · published");

  const context = await browser.newContext();
  try {
    const student = await context.newPage();
    student.on("dialog", (dialog) => dialog.accept());
    await login(student, "student");
    const denied = await student.request.get(`http://127.0.0.1:${fixturePort}/api/admin/future-skills/question-banks/T02/2/1`, {
      headers: { Authorization: "Bearer fixture-student-8" },
    });
    // The standalone fixture rejects non-admin tokens at its authentication boundary.
    expect(denied.status()).toBe(401);
    await student.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    await student.getByRole("button", { name: "Start assessment" }).click();
    for (let i = 0; i < 25; i++) {
      await expect(student.getByText(`Question ${i + 1} of 25`, { exact: true })).toBeVisible();
      await student.getByRole("radio", { name: "Not sure yet" }).check();
      await student.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).click();
    }
    await student.getByRole("button", { name: "Explore my path" }).click();
    await student.getByRole("button", { name: "Explore challenges and Passport" }).click();
    await student.getByRole("button", { name: "Explore challenges", exact: true }).click();
    await student.locator("article").filter({ has: student.getByRole("heading", { name: "Design My Study Planner App", exact: true }) }).getByRole("button", { name: "Open challenge" }).click();
    await student.getByRole("radio", { name: "2", exact: true }).check();
    await student.getByRole("button", { name: "Next question" }).click();
    await student.getByRole("checkbox", { name: "One" }).check();
    await student.getByRole("checkbox", { name: "Two" }).check();
    await student.getByRole("button", { name: "Review answers" }).click();
    await student.getByRole("button", { name: "Save draft" }).click();
    await expect(student.getByRole("button", { name: "Submit", exact: true })).toBeEnabled();
    await student.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(student.getByText("Automatically scored: 2 / 2")).toBeVisible();
    await student.getByRole("button", { name: "Skills Passport" }).click();
    await expect(student.getByText("Automatically scored: 2 / 2")).toBeVisible();
    await student.screenshot({ path: "/tmp/fs-bank-student-passport.png", fullPage: true });
  } finally {
    await context.close();
  }
});
