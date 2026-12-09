import process from "node:process";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

test.describe.configure({ mode: "serial" });
const fixturePort = process.env.FUTURE_SKILLS_TEST_PORT || "8040";
const frontendPort = process.env.FUTURE_SKILLS_FRONTEND_PORT || "5185";

async function login(page, role, grade = 8) {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1" && url.port === frontendPort) return route.continue();
    return route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role, grade: `Grade ${grade}`, username: `Acceptance ${role}` },
    authProfile: { grade: `Grade ${grade}` },
  });
  await page.route((url) => url.hostname === "127.0.0.1" && ["8001", "8049"].includes(url.port) &&
    (url.pathname.startsWith("/api/future-skills") || url.pathname.startsWith("/api/admin/future-skills")),
  async (route) => {
    const url = new URL(route.request().url());
    url.port = fixturePort;
    await route.continue({
      url: url.toString(),
      headers: {
        ...route.request().headers(),
        authorization: `Bearer fixture-${role}${role === "student" ? `-${grade}` : ""}`,
      },
    });
  });
  await page.goto(`http://127.0.0.1:${frontendPort}/`);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill(`${role}@example.com`);
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", {
    name: role === "admin" ? "Admin Dashboard" : "Dashboard", exact: true,
  })).toBeVisible({ timeout: 20000 });
}

async function openStudio(page) {
  const content = page.getByRole("button", { name: "Content & Learning", exact: true });
  if (await content.getAttribute("aria-expanded") === "false") await content.click();
  await page.getByRole("button", { name: "Future Skills Studio", exact: true }).click();
}

test("fixture-backed React and FastAPI preserve reviewed V1 after rubric publication and V2 replacement", async ({ page, browser }) => {
  test.setTimeout(120000);
  page.on("dialog", (dialog) => dialog.accept());
  await login(page, "admin");
  await openStudio(page);

  await page.getByRole("button", { name: "Rubric Management", exact: true }).click();
  await page.getByLabel("Choose a rubric").selectOption("tech_ai:1");
  await page.getByRole("button", { name: "Create replacement draft" }).click();
  await page.getByLabel("Label", { exact: true }).first().fill("Acceptance evidence");
  await page.getByRole("button", { name: "Save rubric draft" }).click();
  await expect(page.getByText("Draft revision 1")).toBeVisible();
  const rubricPublish = page.waitForResponse((response) =>
    response.url().endsWith("/rubrics/tech_ai/publish") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Simulate publish rubric" }).click();
  expect((await rubricPublish).status()).toBe(200);

  await page.getByRole("button", { name: "Challenge Management", exact: true }).click();
  await page.getByRole("button", { name: "Create draft challenge" }).click();
  await page.getByLabel("Challenge ID").fill("ACCEPTANCE_FINAL");
  await page.getByLabel("Title", { exact: true }).fill("Acceptance history challenge");
  await page.getByLabel("Scenario").fill("Investigate the version one problem.");
  await page.getByLabel("Deliverable", { exact: true }).fill("A short evidence report.");
  await page.getByLabel("Objectives (one per line)").fill("Explain the evidence");
  await page.getByLabel("Steps (one per line)").fill("Investigate the problem");
  await page.getByLabel("Rubric version").selectOption("2");
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.getByRole("button", { name: "Simulate publish", exact: true }).click();
  await expect(page.getByText("Status: Active")).toBeVisible();

  const context = await browser.newContext();
  try {
    const student = await context.newPage();
    await login(student, "student", 8);
    await student.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    await student.getByRole("button", { name: "Start assessment" }).click();
    for (let index = 0; index < 25; index += 1) {
      await expect(student.getByText(`Question ${index + 1} of 25`)).toBeVisible();
      await student.getByRole("radio", { name: "Not sure yet" }).check();
      await student.getByRole("button", { name: index === 24 ? "See my results" : "Next", exact: true }).click();
    }
    const scoreTable = student.getByRole("table", { name: "Self-reported interest scores, out of 100" });
    await expect(scoreTable.getByRole("row")).toHaveCount(5);
    for (const row of await scoreTable.getByRole("row").all()) {
      await expect(row.getByRole("cell")).toHaveText("50");
    }
    await student.getByRole("button", { name: "Explore my path" }).click();
    const recommendations = student.getByRole("heading", { name: "Recommended challenges" }).locator("..");
    await expect(recommendations.locator("article")).toHaveCount(6);
    for (const article of await recommendations.locator("article").all()) {
      const text = await article.innerText();
      const gradeRange = text.match(/Grades (\d+)–(\d+)/);
      expect(gradeRange).not.toBeNull();
      expect(Number(gradeRange[1])).toBeLessThanOrEqual(8);
      expect(Number(gradeRange[2])).toBeGreaterThanOrEqual(8);
    }
    await student.getByRole("button", { name: "Explore challenges and Passport" }).click();
    await student.getByRole("button", { name: "Explore challenges", exact: true }).click();
    await student.locator("article").filter({ has: student.getByRole("heading", { name: "Acceptance history challenge" }) })
      .getByRole("button", { name: "Open challenge" }).click();
    await student.getByRole("textbox", { name: "Your written work" }).fill("Acceptance version one work");
    await student.getByRole("button", { name: "Save draft" }).click();
    await expect(student.getByRole("button", { name: "Submit saved draft" })).toBeEnabled();
    await student.getByRole("button", { name: "Explore challenges", exact: true }).click();
    await student.locator("article").filter({ has: student.getByRole("heading", { name: "Acceptance history challenge" }) })
      .getByRole("button", { name: "Open challenge" }).click();
    await expect(student.getByRole("textbox", { name: "Your written work" })).toHaveValue("Acceptance version one work");
    await student.getByRole("button", { name: "Submit saved draft" }).click();
    await expect(student.getByText(/Pending human review/)).toBeVisible();

    await page.getByRole("button", { name: "Review Queue", exact: true }).click();
    await page.locator("article").filter({ hasText: "Acceptance history challenge" })
      .getByRole("button", { name: "View review detail" }).click();
    const criteria = page.locator("fieldset").filter({
      has: page.getByLabel("Score (leave blank for Not Assessed)"),
    });
    await expect(criteria).toHaveCount(4);
    for (let index = 0; index < 4; index += 1) {
      const criterion = criteria.nth(index);
      await criterion.getByLabel("Score (leave blank for Not Assessed)").fill("1");
      const evidence = criterion.locator("textarea");
      await evidence.fill("Acceptance V1 evidence");
      await expect(evidence).toHaveValue("Acceptance V1 evidence");
    }
    await page.getByLabel("Feedback", { exact: true }).fill("Acceptance V1 human feedback");
    await page.getByRole("button", { name: "Submit human review" }).click();
    await expect(page.getByText("No submissions match these filters.")).toBeVisible();

    await page.getByRole("button", { name: "Challenge Management", exact: true }).click();
    await page.getByLabel("Choose a challenge").selectOption("ACCEPTANCE_FINAL:1");
    await page.getByRole("button", { name: "Create new draft version" }).click();
    await page.getByLabel("Scenario").fill("Investigate the version two problem.");
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.getByRole("button", { name: "Simulate publish", exact: true }).click();
    await expect(page.getByText("Version 1 · Retired")).toBeVisible();
    await expect(page.getByText("Version 2 · Active")).toBeVisible();

    await student.getByRole("button", { name: "Explore challenges", exact: true }).click();
    await student.locator("article").filter({ has: student.getByRole("heading", { name: "Acceptance history challenge" }) })
      .getByRole("button", { name: "Open challenge" }).click();
    await expect(student.getByText("Investigate the version two problem.")).toBeVisible();
    await student.getByRole("textbox", { name: "Your written work" }).fill("Acceptance version two work");
    await student.getByRole("button", { name: "Save draft" }).click();
    await student.getByRole("button", { name: "Submit saved draft" }).click();
    await student.getByRole("button", { name: "Skills Passport" }).click();
    await expect(student.getByRole("heading", { name: "Acceptance history challenge · Version 1" })).toBeVisible();
    await expect(student.getByRole("heading", { name: "Acceptance history challenge · Version 2" })).toBeVisible();
    await expect(student.getByText("Acceptance version one work")).toBeVisible();
    await expect(student.getByText("Acceptance V1 human feedback")).toBeVisible();
    await expect(student.getByText("Acceptance version two work")).toBeVisible();
    const versionTwo = student.locator("article").filter({
      has: student.getByRole("heading", { name: "Acceptance history challenge · Version 2" }),
    });
    await expect(versionTwo.getByText("Pending review", { exact: true })).toBeVisible();
    const technologyProgress = student.locator("article").filter({
      has: student.getByRole("heading", { name: "Technology & AI", exact: true }),
    });
    await expect(technologyProgress.getByText("1 started · 1 submitted · 1 reviewed")).toBeVisible();
    const versionOne = student.locator("article").filter({
      has: student.getByRole("heading", { name: "Acceptance history challenge · Version 1" }),
    });
    await versionOne.getByRole("button", { name: "Open this version" }).click();
    await expect(student.getByText("Investigate the version one problem.")).toBeVisible();
    await student.getByRole("button", { name: "View attempt 1 · reviewed" }).click();
    await expect(student.getByText("Acceptance V1 human feedback")).toBeVisible();
  } finally {
    await context.close();
  }
});
