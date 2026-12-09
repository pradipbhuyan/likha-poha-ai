import process from "node:process";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

test.describe.configure({ mode: "serial" });
const fixturePort = process.env.FUTURE_SKILLS_TEST_PORT || "8004";

async function login(page, role, grade, mobile, dropSubmit = null, barrier = null) {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1" && url.port === "5185") return route.continue();
    return route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role, grade: `Grade ${grade}`, username: `Synthetic ${role} ${grade}` },
    authProfile: { grade: `Grade ${grade}` },
  });
  await page.route((url) => url.hostname === "127.0.0.1" && url.port === "8001" &&
    (url.pathname.startsWith("/api/future-skills") || url.pathname.startsWith("/api/admin/future-skills")),
  async (route) => {
    const url = new URL(route.request().url());
    url.port = fixturePort;
    const options = {
      url: url.toString(),
      headers: { ...route.request().headers(), authorization: `Bearer fixture-${role}${role === "student" ? `-${grade}` : ""}` },
    };
    if (dropSubmit?.offline && route.request().method() === "GET" &&
        url.pathname.startsWith("/api/future-skills/submissions/")) {
      dropSubmit.outageObserved = true;
      await route.abort("failed");
      return;
    }
    if (barrier?.key && ((route.request().method() === "POST" && url.pathname.endsWith("/submit")) ||
        (route.request().method() === "PUT" && url.pathname.includes("/submissions/")))) {
      options.headers["x-fixture-submit-barrier"] = barrier.key;
    }
    if (dropSubmit && !dropSubmit.done && route.request().method() === "POST" && url.pathname.endsWith("/submit")) {
      if (dropSubmit.beforeCommit) {
        dropSubmit.done = true;
        await route.abort("failed");
        return;
      }
      const response = await route.fetch(options);
      expect(response.status()).toBe(200);
      dropSubmit.response = { status: response.status(), headers: response.headers(), body: await response.json(), request: route.request().postDataJSON() };
      dropSubmit.done = true;
      await route.abort("failed");
      return;
    }
    await route.continue(options);
  });
  await page.goto("http://127.0.0.1:5185/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill(`${role}@example.com`);
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: role === "admin" ? "Admin Dashboard" : "Dashboard", exact: true })).toBeVisible({ timeout: 20000 });
  if (mobile) await page.getByRole("button", { name: "Open navigation menu" }).click();
}

test("fixture recovers a committed submission after its response is dropped and the page refreshes", async ({ page, browser }) => {
  test.setTimeout(120000);
  const drop = { done: false };
  await login(page, "student", 6, false, drop);
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  for (let index = 0; index < 25; index++) {
    await expect(page.getByText(`Question ${index + 1} of 25`)).toBeVisible();
    await page.getByRole("radio", { name: "Not sure yet" }).check();
    await page.getByRole("button", { name: index === 24 ? "See my results" : "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore my path" }).click();
  await page.getByRole("button", { name: "Explore challenges and Passport" }).click();
  await page.getByRole("button", { name: "Explore challenges", exact: true }).click();
  await page.getByRole("button", { name: "Open challenge" }).first().click();
  await page.getByRole("textbox", { name: "Your written work" }).fill("Synthetic recovery evidence");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("button", { name: "Submit saved draft" })).toBeEnabled();
  const secondContext = await browser.newContext();
  try {
    const second = await secondContext.newPage();
    await login(second, "student", 6, false);
    await second.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    await second.getByRole("button", { name: "Explore challenges and Passport" }).click();
    await second.getByRole("button", { name: "Explore challenges", exact: true }).click();
    await second.getByRole("button", { name: "Open challenge" }).first().click();
    await expect(second.getByRole("textbox", { name: "Your written work" })).toHaveValue("Synthetic recovery evidence");
    await expect(second.getByRole("button", { name: "Submit saved draft" })).toBeEnabled();
    await page.getByRole("button", { name: "Submit saved draft" }).click();
    await expect.poll(() => drop.done).toBe(true);
    await expect(page.getByRole("button", { name: "Check submission status" })).toBeEnabled();
    const staleResponse = second.waitForResponse((response) =>
      response.url().includes("/api/future-skills/submissions/") &&
      response.url().endsWith("/submit") && response.request().method() === "POST");
    await second.getByRole("button", { name: "Submit saved draft" }).click();
    expect((await staleResponse).status()).toBe(409);
    await expect(second.getByRole("button", { name: "Check submission status" })).toBeEnabled();
    await second.getByRole("button", { name: "Check submission status" }).click();
    await expect(second.getByRole("button", { name: "Resolve submission conflict" })).toBeVisible();
    second.once("dialog", (dialog) => dialog.accept());
    await second.getByRole("button", { name: "Resolve submission conflict" }).click();
    await second.getByRole("button", { name: "Skills Passport" }).click();
    await expect(second.getByText("1 submitted attempt(s)")).toBeVisible();
    await expect(second.getByText("Synthetic recovery evidence")).toBeVisible();
  } finally {
    await secondContext.close();
  }
  page.on("dialog", (dialog) => dialog.accept());
  await page.reload();
  await expect(page.getByRole("button", { name: "Check submission status" })).toBeVisible({ timeout: 20000 });
  await page.getByRole("button", { name: "Check submission status" }).click();
  await expect(page.getByText(/Pending human review/)).toBeVisible();
  await page.getByRole("button", { name: "Skills Passport" }).click();
  await expect(page.getByText("1 submitted attempt(s)")).toBeVisible();
  await expect(page.getByText("Synthetic recovery evidence")).toBeVisible();
});

test("fixture retries a submission lost before reaching the backend", async ({ page }) => {
  test.skip(process.env.FUTURE_SKILLS_RECOVERY_TEST !== "true", "Requires a fresh isolated fixture server");
  test.setTimeout(120000);
  const drop = { done: false, beforeCommit: true };
  await login(page, "student", 7, false, drop);
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  for (let index = 0; index < 25; index++) {
    await expect(page.getByText(`Question ${index + 1} of 25`)).toBeVisible();
    await page.getByRole("radio", { name: "Not sure yet" }).check();
    await page.getByRole("button", { name: index === 24 ? "See my results" : "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore my path" }).click();
  await page.getByRole("button", { name: "Explore challenges and Passport" }).click();
  await page.getByRole("button", { name: "Explore challenges", exact: true }).click();
  await page.getByRole("button", { name: "Open challenge" }).first().click();
  await page.getByRole("textbox", { name: "Your written work" }).fill("Synthetic pre-commit recovery");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("button", { name: "Submit saved draft" })).toBeEnabled();
  await page.getByRole("button", { name: "Submit saved draft" }).click();
  await expect.poll(() => drop.done).toBe(true);
  await expect(page.getByRole("button", { name: "Check submission status" })).toBeEnabled();
  const operation = await page.evaluate(() => JSON.parse(sessionStorage.getItem("future-skills-pending:fixture-student-7")));
  const url = `http://127.0.0.1:${fixturePort}/api/future-skills/submissions/${operation.challenge}`;
  const before = await page.request.get(url, { headers: { authorization: "Bearer fixture-student-7" } });
  expect((await before.json()).attempts).toHaveLength(0);
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await login(page, "student", 11, false);
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start assessment" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Check submission status" })).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("future-skills-pending:fixture-student-7")))).toEqual(operation);
  await page.getByRole("button", { name: "Logout", exact: true }).click();
  await login(page, "student", 7, false, drop);
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await expect(page.getByRole("button", { name: "Check submission status" })).toBeVisible({ timeout: 20000 });
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await expect(page.getByRole("button", { name: "Check submission status" })).toBeVisible({ timeout: 20000 });
  await page.reload();
  await expect(page.getByRole("button", { name: "Check submission status" })).toBeVisible({ timeout: 20000 });
  drop.offline = true;
  await page.getByRole("button", { name: "Check submission status" }).click();
  await expect.poll(() => drop.outageObserved).toBe(true);
  await expect(page.getByRole("alert")).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("future-skills-pending:fixture-student-7")))).toEqual(operation);
  drop.offline = false;
  await page.getByRole("button", { name: "Check submission status" }).click();
  await page.getByRole("button", { name: "Retry original submission" }).click();
  await expect(page.getByText(/Pending human review/)).toBeVisible();
  const after = await page.request.get(url, { headers: { authorization: "Bearer fixture-student-7" } });
  const attempts = (await after.json()).attempts;
  expect(attempts).toHaveLength(1);
  expect(attempts[0].request_id).toBe(operation.request_id);
  expect(attempts[0].artifact).toBe("Synthetic pre-commit recovery");
});

test("fixture concurrent same-ID submission survives a lost committed response", async ({ page, browser }) => {
  test.skip(process.env.FUTURE_SKILLS_RACE_TEST !== "true", "Requires a fresh isolated fixture server");
  test.setTimeout(120000);
  const gate = { key: null };
  const drop = { done: false };
  await login(page, "student", 10, false, drop, gate);
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  for (let index = 0; index < 25; index++) {
    await expect(page.getByText(`Question ${index + 1} of 25`)).toBeVisible();
    await page.getByRole("radio", { name: "Not sure yet" }).check();
    await page.getByRole("button", { name: index === 24 ? "See my results" : "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore my path" }).click();
  await page.getByRole("button", { name: "Explore challenges and Passport" }).click();
  await page.getByRole("button", { name: "Explore challenges", exact: true }).click();
  await page.getByRole("button", { name: "Open challenge" }).first().click();
  await page.getByRole("textbox", { name: "Your written work" }).fill("Synthetic simultaneous lost response");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("button", { name: "Submit saved draft" })).toBeEnabled();
  const context = await browser.newContext();
  try {
    const second = await context.newPage();
    await login(second, "student", 10, false, null, gate);
    await second.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    await second.getByRole("button", { name: "Explore challenges and Passport" }).click();
    await second.getByRole("button", { name: "Explore challenges", exact: true }).click();
    await second.getByRole("button", { name: "Open challenge" }).first().click();
    await expect(second.getByRole("textbox", { name: "Your written work" })).toHaveValue("Synthetic simultaneous lost response");
    for (const tab of [page, second]) {
      await tab.evaluate(() => Object.defineProperty(crypto, "randomUUID", {
        configurable: true, value: () => "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      }));
    }
    gate.key = "lost-simultaneous";
    const responsePromise = second.waitForResponse((response) =>
      response.url().includes("/api/future-skills/submissions/") &&
      response.url().endsWith("/submit") && response.request().method() === "POST");
    await Promise.all([
      page.getByRole("button", { name: "Submit saved draft" }).click(),
      second.getByRole("button", { name: "Submit saved draft" }).click(),
    ]);
    const response = await responsePromise;
    await expect.poll(() => drop.done).toBe(true);
    expect(response.status()).toBe(200);
    expect(await response.headerValue("x-fixture-barrier-arrivals")).toBe("2");
    expect(drop.response.headers["x-fixture-barrier-arrivals"]).toBe("2");
    expect(drop.response.request).toEqual(response.request().postDataJSON());
    expect(drop.response.body).toEqual(await response.json());
    gate.key = null;
    const endpoint = new URL(response.url());
    endpoint.port = fixturePort;
    const retry = await page.request.post(endpoint.toString(), {
      headers: { authorization: "Bearer fixture-student-10" }, data: drop.response.request,
    });
    expect(retry.status()).toBe(200);
    expect(await retry.json()).toEqual(drop.response.body);
    endpoint.pathname = endpoint.pathname.replace(/\/submit$/, "");
    const workspace = await page.request.get(endpoint.toString(), {
      headers: { authorization: "Bearer fixture-student-10" },
    });
    expect((await workspace.json()).attempts).toHaveLength(1);
    page.on("dialog", (dialog) => dialog.accept());
    await page.reload();
    await expect(page.getByRole("button", { name: "Check submission status" })).toBeVisible({ timeout: 20000 });
    await page.getByRole("button", { name: "Check submission status" }).click();
    await expect(page.getByText(/Pending human review/)).toBeVisible();
    await page.getByRole("button", { name: "Skills Passport" }).click();
    await expect(page.getByText("1 submitted attempt(s)")).toBeVisible();
    await expect(page.getByText("Synthetic simultaneous lost response")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("fixture competing draft saves preserve different local content", async ({ page, browser }) => {
  test.skip(process.env.FUTURE_SKILLS_RACE_TEST !== "true", "Requires a fresh isolated fixture server");
  test.setTimeout(120000);
  const gate = { key: null };
  await login(page, "student", 9, false, null, gate);
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  for (let index = 0; index < 25; index++) {
    await expect(page.getByText(`Question ${index + 1} of 25`)).toBeVisible();
    await page.getByRole("radio", { name: "Not sure yet" }).check();
    await page.getByRole("button", { name: index === 24 ? "See my results" : "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore my path" }).click();
  await page.getByRole("button", { name: "Explore challenges and Passport" }).click();
  await page.getByRole("button", { name: "Explore challenges", exact: true }).click();
  await page.getByRole("button", { name: "Open challenge" }).first().click();
  await page.getByRole("textbox", { name: "Your written work" }).fill("Common saved draft");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("button", { name: "Submit saved draft" })).toBeEnabled();
  const context = await browser.newContext();
  try {
    const second = await context.newPage();
    await login(second, "student", 9, false, null, gate);
    await second.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    await second.getByRole("button", { name: "Explore challenges and Passport" }).click();
    await second.getByRole("button", { name: "Explore challenges", exact: true }).click();
    await second.getByRole("button", { name: "Open challenge" }).first().click();
    await expect(second.getByRole("textbox", { name: "Your written work" })).toHaveValue("Common saved draft");
    await page.getByRole("textbox", { name: "Your written work" }).fill("First competing draft");
    await second.getByRole("textbox", { name: "Your written work" }).fill("Second competing draft");
    gate.key = "competing-save";
    const waitSave = (tab) => tab.waitForResponse((response) =>
      response.url().includes("/api/future-skills/submissions/") && response.request().method() === "PUT");
    const pending = [waitSave(page), waitSave(second)];
    await Promise.all([
      page.getByRole("button", { name: "Save draft" }).click(),
      second.getByRole("button", { name: "Save draft" }).click(),
    ]);
    const responses = await Promise.all(pending);
    expect(responses.map((response) => response.status()).sort()).toEqual([200, 409]);
    for (const response of responses) expect(await response.headerValue("x-fixture-barrier-arrivals")).toBe("2");
    const bodies = responses.map((response) => response.request().postDataJSON());
    expect(bodies[0].expected_revision).toBe(bodies[1].expected_revision);
    expect(bodies[0].artifact).not.toBe(bodies[1].artifact);
    gate.key = null;
    const loser = responses[0].status() === 409 ? page : second;
    const loserText = responses[0].status() === 409 ? bodies[0].artifact : bodies[1].artifact;
    await expect(loser.getByRole("textbox", { name: "Your written work" })).toHaveValue(loserText);
    await loser.getByRole("button", { name: "Reload latest workspace" }).click();
    await expect(loser.getByRole("textbox", { name: "Your written work" })).toHaveValue(loserText);
    const url = new URL(responses[0].url());
    url.port = fixturePort;
    const workspace = await page.request.get(url.toString(), { headers: { authorization: "Bearer fixture-student-9" } });
    const state = await workspace.json();
    expect(state.attempts).toHaveLength(0);
    expect(state.draft.artifact).toBe(responses[0].status() === 200 ? bodies[0].artifact : bodies[1].artifact);
  } finally {
    await context.close();
  }
});

test("fixture concurrent Grade 8 submissions synchronize at the backend", async ({ page, browser }) => {
  test.skip(process.env.FUTURE_SKILLS_RACE_TEST !== "true", "Requires a fresh isolated fixture server");
  test.setTimeout(120000);
  page.on("dialog", (dialog) => dialog.accept());
  const gate = { key: null };
  await login(page, "student", 8, false, null, gate);
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  for (let index = 0; index < 25; index++) {
    await expect(page.getByText(`Question ${index + 1} of 25`)).toBeVisible();
    await page.getByRole("radio", { name: "Not sure yet" }).check();
    await page.getByRole("button", { name: index === 24 ? "See my results" : "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore my path" }).click();
  await page.getByRole("button", { name: "Explore challenges and Passport" }).click();
  const context = await browser.newContext();
  try {
    const second = await context.newPage();
    second.on("dialog", (dialog) => dialog.accept());
    await login(second, "student", 8, false, null, gate);
    await second.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    await second.getByRole("button", { name: "Explore challenges and Passport" }).click();
    let reviewedWorkspaceUrl;
    let reviewedSubmissionId;
    for (const [index, sameId] of [[0, true], [1, false]]) {
      for (const tab of [page, second]) {
        await tab.getByRole("button", { name: "Explore challenges", exact: true }).click();
        await tab.getByRole("button", { name: "Open challenge" }).nth(index).click();
      }
      const text = `Synthetic concurrent evidence ${index}`;
      await page.getByRole("textbox", { name: "Your written work" }).fill(text);
      await page.getByRole("button", { name: "Save draft" }).click();
      await expect(page.getByRole("button", { name: "Submit saved draft" })).toBeEnabled();
      // Reopen the second workspace after the save so both tabs hold the same revision.
      await second.getByRole("button", { name: "Explore challenges", exact: true }).click();
      await second.getByRole("button", { name: "Open challenge" }).nth(index).click();
      await expect(second.getByRole("textbox", { name: "Your written work" })).toHaveValue(text);
      let staleContext;
      let stale;
      if (!sameId) {
        staleContext = await browser.newContext();
        stale = await staleContext.newPage();
        await login(stale, "student", 8, false);
        await stale.getByRole("button", { name: "Skills for the Future", exact: true }).click();
        await stale.getByRole("button", { name: "Explore challenges and Passport" }).click();
        await stale.getByRole("button", { name: "Explore challenges", exact: true }).click();
        await stale.getByRole("button", { name: "Open challenge" }).nth(index).click();
        await expect(stale.getByRole("textbox", { name: "Your written work" })).toHaveValue(text);
        await stale.getByRole("textbox", { name: "Your written work" }).fill("Different unsaved local work");
      }
      if (sameId) {
        for (const tab of [page, second]) {
          await tab.evaluate(() => Object.defineProperty(crypto, "randomUUID", {
            configurable: true, value: () => "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          }));
        }
      } else {
        for (const tab of [page, second]) {
          await tab.evaluate(() => { delete crypto.randomUUID; });
        }
      }
      gate.key = `race-${index}`;
      const waitSubmit = (tab) => tab.waitForResponse((response) =>
        response.url().includes("/api/future-skills/submissions/") &&
        response.url().endsWith("/submit") && response.request().method() === "POST");
      const responses = [waitSubmit(page), waitSubmit(second)];
      await Promise.all([
        page.getByRole("button", { name: "Submit saved draft" }).click(),
        second.getByRole("button", { name: "Submit saved draft" }).click(),
      ]);
      const results = await Promise.all(responses);
      expect(results.map((response) => response.status()).sort()).toEqual(sameId ? [200, 200] : [200, 409]);
      for (const response of results) expect(await response.headerValue("x-fixture-barrier-arrivals")).toBe("2");
      if (sameId) expect(await results[0].json()).toEqual(await results[1].json());
      const successful = results.find((response) => response.status() === 200);
      const body = successful.request().postDataJSON();
      const endpoint = new URL(successful.url());
      endpoint.port = fixturePort;
      gate.key = null;
      const retry = await page.request.post(endpoint.toString(), {
        headers: { authorization: "Bearer fixture-student-8" }, data: body,
      });
      expect(retry.status()).toBe(200);
      expect(await retry.json()).toEqual(await successful.json());
      const conflicting = await page.request.post(endpoint.toString(), {
        headers: { authorization: "Bearer fixture-student-8" },
        data: { ...body, request_id: `other-${index}` },
      });
      expect(conflicting.status()).toBe(409);
      endpoint.pathname = endpoint.pathname.replace(/\/submit$/, "");
      const workspace = await page.request.get(endpoint.toString(), {
        headers: { authorization: "Bearer fixture-student-8" },
      });
      expect(workspace.status()).toBe(200);
      expect((await workspace.json()).attempts).toHaveLength(1);
      if (sameId) {
        const submission = await successful.json();
        reviewedWorkspaceUrl = endpoint.toString();
        reviewedSubmissionId = submission.id;
        const review = await page.request.post(
          `http://127.0.0.1:${fixturePort}/api/admin/future-skills/submissions/${submission.id}/review`,
          {
            headers: { authorization: "Bearer fixture-admin" },
            data: {
              criteria: submission.rubric.criteria.map((criterion, criterionIndex) => ({
                label: criterion.label,
                score: criterionIndex === 0 ? 1 : null,
                evidence: criterionIndex === 0 ? "Synthetic reviewed evidence" : "",
              })),
              feedback: "Synthetic earlier feedback",
            },
          },
        );
        expect(review.status()).toBe(200);
        const reviewedRetry = await page.request.post(`${endpoint.toString()}/submit`, {
          headers: { authorization: "Bearer fixture-student-8" }, data: body,
        });
        expect(reviewedRetry.status()).toBe(200);
        expect(await reviewedRetry.json()).toEqual(submission);
        const passport = await page.request.get(`http://127.0.0.1:${fixturePort}/api/future-skills/passport`, {
          headers: { authorization: "Bearer fixture-student-8" },
        });
        const projection = await passport.json();
        expect(projection.reviewed_evidence).toHaveLength(1);
        expect(projection.reviewed_evidence[0].submission_id).toBe(submission.id);
      }
      console.log(`race ${index}: arrivals=2, statuses=${results.map((r) => r.status())}, attempts after retries=1`);
      if (stale) {
        try {
          const saveResponse = stale.waitForResponse((response) =>
            response.url().includes("/api/future-skills/submissions/") &&
            response.request().method() === "PUT");
          await stale.getByRole("button", { name: "Save draft" }).click();
          expect((await saveResponse).status()).toBe(409);
          await expect(stale.getByRole("textbox", { name: "Your written work" })).toHaveValue("Different unsaved local work");
          await stale.getByRole("button", { name: "Reload latest workspace" }).click();
          await expect(stale.getByRole("textbox", { name: "Your written work" })).toHaveValue("Different unsaved local work");
          await expect(stale.getByRole("button", { name: "View attempt 1 · submitted" })).toBeVisible();
        } finally {
          await staleContext.close();
        }
        const freshContext = await browser.newContext();
        try {
          const fresh = await freshContext.newPage();
          await login(fresh, "student", 8, false);
          expect(await fresh.evaluate(() => sessionStorage.getItem("future-skills-pending:fixture-student-8"))).toBeNull();
          await fresh.getByRole("button", { name: "Skills for the Future", exact: true }).click();
          await fresh.getByRole("button", { name: "Explore challenges and Passport" }).click();
          await fresh.getByRole("button", { name: "Skills Passport" }).click();
          await expect(fresh.getByText(text)).toBeVisible();
          await expect(fresh.getByText("1 submitted attempt(s)")).toHaveCount(2);
          await expect(fresh.getByText("Synthetic earlier feedback")).toBeVisible();
          const passport = await fresh.request.get(`http://127.0.0.1:${fixturePort}/api/future-skills/passport`, {
            headers: { authorization: "Bearer fixture-student-8" },
          });
          expect((await passport.json()).reviewed_evidence).toHaveLength(1);
        } finally {
          await freshContext.close();
        }
      }
      for (const [tabIndex, tab] of [page, second].entries()) {
        if (results[tabIndex].status() === 200) {
          await expect(tab.getByText(/Pending human review/)).toBeVisible();
        } else {
          await expect(tab.getByRole("button", { name: "Check submission status" })).toBeEnabled();
        }
        await tab.reload();
        if (results[tabIndex].status() === 409) {
          await expect(tab.getByRole("button", { name: "Check submission status" })).toBeVisible({ timeout: 20000 });
          await tab.getByRole("button", { name: "Check submission status" }).click();
          await expect(tab.getByRole("button", { name: "Resolve submission conflict" })).toBeVisible();
          await tab.getByRole("button", { name: "Resolve submission conflict" }).click();
          await tab.getByRole("button", { name: "Skills Passport" }).click();
          await expect(tab.getByText(text)).toBeVisible();
        } else {
          await expect(tab.getByRole("heading", { name: "Continue My Path" })).toBeVisible({ timeout: 20000 });
          await tab.getByRole("button", { name: "Explore challenges and Passport" }).click();
          if (!sameId) {
            await tab.getByRole("button", { name: "Skills Passport" }).click();
            await expect(tab.getByText(text)).toBeVisible();
          }
        }
      }
    }
    const studentHeaders = { authorization: "Bearer fixture-student-8" };
    const prior = await page.request.get(reviewedWorkspaceUrl, { headers: studentHeaders });
    const priorWorkspace = await prior.json();
    expect(priorWorkspace.attempts).toHaveLength(1);
    const save = await page.request.put(reviewedWorkspaceUrl, {
      headers: studentHeaders,
      data: { artifact: "Synthetic revised work", expected_revision: priorWorkspace.revision },
    });
    expect(save.status()).toBe(200);
    const revised = await save.json();
    const resubmit = await page.request.post(`${reviewedWorkspaceUrl}/submit`, {
      headers: studentHeaders,
      data: { expected_revision: revised.revision, request_id: "same-workspace-revision-two" },
    });
    expect(resubmit.status()).toBe(200);
    const historyResponse = await page.request.get(reviewedWorkspaceUrl, { headers: studentHeaders });
    const history = await historyResponse.json();
    expect(history.attempts).toHaveLength(2);
    expect(history.attempts[0].id).toBe(reviewedSubmissionId);
    expect(history.attempts[0].feedback.feedback).toBe("Synthetic earlier feedback");
    expect(history.attempts[1].artifact).toBe("Synthetic revised work");
    const passport = await page.request.get(`http://127.0.0.1:${fixturePort}/api/future-skills/passport`, {
      headers: studentHeaders,
    });
    const projection = await passport.json();
    expect(projection.reviewed_evidence).toHaveLength(1);
    expect(projection.reviewed_evidence[0].submission_id).toBe(reviewedSubmissionId);
  } finally {
    await context.close();
  }
});

for (const [grade, mobile] of [[5, false], [8, false], [12, true]]) {
  test(`fixture Grade ${grade} student journey`, async ({ page }, testInfo) => {
    test.setTimeout(120000);
    await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    await login(page, "student", grade, mobile);
    const menu = page.getByRole("button", { name: "Skills for the Future", exact: true });
    await expect(menu).toBeVisible();
    await expect(page.getByRole("button", { name: "Future Skills Studio", exact: true })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`fixture-grade-${grade}-dashboard.png`), fullPage: true });
    await menu.click();
    await expect(page.getByRole("button", { name: "Start assessment" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`fixture-grade-${grade}-welcome.png`), fullPage: true });
    await page.getByRole("button", { name: "Start assessment" }).click();
    for (let index = 0; index < 25; index++) {
      await expect(page.getByText(`Question ${index + 1} of 25`)).toBeVisible();
      if (index === 0 || index === 24) await page.screenshot({ path: testInfo.outputPath(`fixture-grade-${grade}-question-${index + 1}.png`), fullPage: true });
      await page.getByRole("radio", { name: "Not sure yet" }).check();
      await page.getByRole("button", { name: index === 24 ? "See my results" : "Next", exact: true }).click();
    }
    const table = page.getByRole("table", { name: /interest scores/i });
    await expect(table).toBeVisible();
    await expect(table.locator("td")).toHaveCount(5);
    for (const cell of await table.locator("td").all()) await expect(cell).toHaveText("50");
    await page.screenshot({ path: testInfo.outputPath(`fixture-grade-${grade}-compass.png`), fullPage: true });
    await page.getByRole("button", { name: "Explore my path" }).click();
    await expect(page.getByRole("heading", { name: "Continue My Path" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Recommended challenges" }).locator("..").locator("article")).toHaveCount(6);
    await page.screenshot({ path: testInfo.outputPath(`fixture-grade-${grade}-path.png`), fullPage: true });
    await page.getByRole("button", { name: "Explore challenges and Passport" }).click();
    await page.getByRole("button", { name: "Explore challenges", exact: true }).click();
    await page.getByRole("button", { name: "Open challenge" }).first().click();
    await page.getByRole("textbox", { name: "Your written work" }).fill(`Synthetic Grade ${grade} evidence.`);
    await page.screenshot({ path: testInfo.outputPath(`fixture-grade-${grade}-workspace.png`), fullPage: true });
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("button", { name: "Submit saved draft" })).toBeEnabled();
    await page.getByRole("button", { name: "Explore challenges", exact: true }).click();
    await page.getByRole("button", { name: "Open challenge" }).first().click();
    await expect(page.getByRole("textbox", { name: "Your written work" })).toHaveValue(`Synthetic Grade ${grade} evidence.`);
    await expect(page.getByRole("button", { name: "Submit saved draft" })).toBeEnabled();
    await page.getByRole("button", { name: "Submit saved draft" }).click();
    await expect(page.getByText(/Pending human review/)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`fixture-grade-${grade}-feedback.png`), fullPage: true });
    await page.getByRole("button", { name: "Skills Passport" }).click();
    await expect(page.getByRole("heading", { name: "My private Skills Passport" })).toBeVisible();
    await expect(page.getByText(`Synthetic Grade ${grade} evidence.`)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`fixture-grade-${grade}-passport.png`), fullPage: true });
    await page.reload();
    await expect(page.getByRole("heading", { name: "Continue My Path" })).toBeVisible({ timeout: 20000 });
    await page.getByRole("button", { name: "Retake assessment" }).click();
    for (let index = 0; index < 25; index++) {
      await expect(page.getByText(`Question ${index + 1} of 25`)).toBeVisible();
      await page.getByRole("radio", { name: "Interested", exact: true }).check();
      await page.getByRole("button", { name: index === 24 ? "See my results" : "Next", exact: true }).click();
    }
    await page.getByRole("button", { name: "Explore my path" }).click();
    await page.getByRole("button", { name: "Explore challenges and Passport" }).click();
    await page.getByRole("button", { name: "Skills Passport" }).click();
    await expect(page.getByText("2 interest assessment(s). Interest scores are not challenge scores.")).toBeVisible();
    await expect(page.getByText(`Synthetic Grade ${grade} evidence.`)).toBeVisible();
  });
}

for (const grade of [6, 7, 9, 10, 11]) {
  test(`fixture Grade ${grade} can enter the student assessment`, async ({ page }) => {
    await login(page, "student", grade, false);
    const response = page.waitForResponse((item) =>
      item.url().includes("/api/future-skills/assessment") && item.request().method() === "GET" && item.ok());
    await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    const assessment = await (await response).json();
    expect(assessment.storage).toBe("volatile_fixture");
    expect(assessment.questionnaire.questions).toHaveLength(25);
    await expect(page.getByRole("button", { name: "Start assessment" })).toBeVisible();
  });
}

test("fixture Admin rubric draft workflow and stale revision", async ({ page }) => {
  await login(page, "admin", 8, false);
  const content = page.getByRole("button", { name: "Content & Learning", exact: true });
  if (await content.getAttribute("aria-expanded") === "false") await content.click();
  await page.getByRole("button", { name: "Future Skills Studio", exact: true }).click();
  await page.getByRole("button", { name: "Rubric Management", exact: true }).click();
  const selector = page.getByLabel("Choose a rubric");
  await selector.selectOption("tech_ai:1");
  await expect(page.getByText("This version is read-only.")).toBeVisible();
  await page.getByRole("button", { name: "Create replacement draft" }).click();
  await expect(page.getByText("Draft revision 0")).toBeVisible();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page.getByRole("button", { name: "Rubric Management", exact: true }).click();
  await page.getByLabel("Choose a rubric").selectOption("tech_ai:2");
  await expect(page.getByText("Draft revision 0")).toBeVisible();
  await page.getByLabel("Label", { exact: true }).first().fill("Synthetic edited criterion");
  await page.getByRole("button", { name: "Save rubric draft" }).click();
  await expect(page.getByText("Draft revision 1")).toBeVisible();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page.getByRole("button", { name: "Rubric Management", exact: true }).click();
  await page.getByLabel("Choose a rubric").selectOption("tech_ai:2");
  await expect(page.getByLabel("Label", { exact: true }).first()).toHaveValue("Synthetic edited criterion");
  const url = `http://127.0.0.1:${fixturePort}/api/admin/future-skills/rubrics/tech_ai/versions`;
  const get = await page.request.get(`${url}/2`, { headers: { authorization: "Bearer fixture-admin" } });
  const server = await get.json();
  server.criteria[0].label = "Other editor";
  const update = await page.request.put(url, {
    headers: { authorization: "Bearer fixture-admin" },
    data: { version: 2, revision: server.revision, criteria: server.criteria },
  });
  expect(update.status()).toBe(200);
  await page.getByLabel("Label", { exact: true }).first().fill("Unsaved local edit");
  const conflict = page.waitForResponse((response) =>
    response.url().endsWith("/api/admin/future-skills/rubrics/tech_ai/versions") &&
    response.request().method() === "PUT");
  await page.getByRole("button", { name: "Save rubric draft" }).click();
  expect((await conflict).status()).toBe(409);
  await expect(page.getByRole("alert")).toContainText("Your edits are still here");
  await expect(page.getByLabel("Label", { exact: true }).first()).toHaveValue("Unsaved local edit");
  await page.getByRole("button", { name: "View revision history" }).click();
  await expect(page.getByRole("region", { name: "Rubric revision history" })).toContainText("Other editor");
});

test("fixture publication makes a challenge visible to Grade 8", async ({ page, browser }) => {
  test.setTimeout(120000);
  page.on("dialog", (dialog) => dialog.accept());
  await login(page, "admin", 8, false);
  const content = page.getByRole("button", { name: "Content & Learning", exact: true });
  if (await content.getAttribute("aria-expanded") === "false") await content.click();
  await page.getByRole("button", { name: "Future Skills Studio", exact: true }).click();
  await page.getByRole("button", { name: "Rubric Management", exact: true }).click();
  await page.getByLabel("Choose a rubric").selectOption("tech_ai:1");
  await page.getByRole("button", { name: "Create replacement draft" }).click();
  await expect(page.getByText("Draft revision 0")).toBeVisible();
  await page.getByLabel("Label", { exact: true }).first().fill("Synthetic publication criterion");
  await page.getByRole("button", { name: "Save rubric draft" }).click();
  await expect(page.getByText("Draft revision 1")).toBeVisible();
  const rubricResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/admin/future-skills/rubrics/tech_ai/publish") &&
    response.request().method() === "POST");
  await page.getByRole("button", { name: "Simulate publish rubric" }).click();
  expect((await rubricResponse).status()).toBe(200);
  await page.getByRole("button", { name: "Challenge Management", exact: true }).click();
  await page.getByRole("button", { name: "Create draft challenge" }).click();
  await page.getByLabel("Challenge ID").fill("PUBLICATION01");
  await page.getByLabel("Title", { exact: true }).fill("Synthetic publication journey");
  await page.getByLabel("Scenario").fill("Explore an imagined problem.");
  await page.getByLabel("Deliverable", { exact: true }).fill("A report.");
  await page.getByLabel("Objectives (one per line)").fill("Explain the result");
  await page.getByLabel("Steps (one per line)").fill("Investigate the problem");
  await page.getByLabel("Rubric version").selectOption("2");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Revision 0")).toBeVisible();
  const challengeResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/admin/future-skills/challenges/PUBLICATION01/publish") &&
    response.request().method() === "POST");
  await page.getByRole("button", { name: "Simulate publish", exact: true }).click();
  const published = await challengeResponse;
  expect(published.status()).toBe(200);
  expect((await published.json()).rubric_version).toBe(2);
  const context = await browser.newContext();
  try {
    const student = await context.newPage();
    await login(student, "student", 8, false);
    await student.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    await student.getByRole("button", { name: "Start assessment" }).click();
    for (let index = 0; index < 25; index++) {
      await expect(student.getByText(`Question ${index + 1} of 25`)).toBeVisible();
      await student.getByRole("radio", { name: "Not sure yet" }).check();
      await student.getByRole("button", { name: index === 24 ? "See my results" : "Next", exact: true }).click();
    }
    await student.getByRole("button", { name: "Explore my path" }).click();
    await student.getByRole("button", { name: "Explore challenges and Passport" }).click();
    await student.getByRole("button", { name: "Explore challenges", exact: true }).click();
    await expect(student.getByRole("heading", { name: "Synthetic publication journey" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("fixture full challenge version lifecycle preserves both versions", async ({ page, browser }) => {
  test.setTimeout(120000);
  page.on("dialog", (dialog) => dialog.accept());
  await login(page, "admin", 8, false);
  const content = page.getByRole("button", { name: "Content & Learning", exact: true });
  if (await content.getAttribute("aria-expanded") === "false") await content.click();
  await page.getByRole("button", { name: "Future Skills Studio", exact: true }).click();
  await page.getByRole("button", { name: "Challenge Management", exact: true }).click();
  await page.getByRole("button", { name: "Create draft challenge" }).click();
  await page.getByLabel("Challenge ID").fill("LIFECYCLE01");
  await page.getByLabel("Title", { exact: true }).fill("Lifecycle challenge");
  await page.getByLabel("Scenario").fill("Investigate an imagined problem.");
  await page.getByLabel("Deliverable", { exact: true }).fill("A short report.");
  await page.getByLabel("Objectives (one per line)").fill("Explain the result");
  await page.getByLabel("Steps (one per line)").fill("Investigate the problem");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Revision 0")).toBeVisible();
  await page.getByRole("button", { name: "Simulate publish", exact: true }).click();
  await expect(page.getByText("Status: Active")).toBeVisible();

  const fixtureBase = `http://127.0.0.1:${fixturePort}/api/future-skills`;
  const otherHeaders = { authorization: "Bearer fixture-student-9" };
  const questionnaire = await page.request.get(`${fixtureBase}/assessment`, { headers: otherHeaders });
  const questions = (await questionnaire.json()).questionnaire.questions;
  const answers = Object.fromEntries(questions.map((question) => [question.id, 3]));
  const newStudentHeaders = { authorization: "Bearer fixture-student-10" };
  expect((await page.request.put(`${fixtureBase}/assessment/draft`, {
    headers: newStudentHeaders, data: { answers, expected_revision: 0 },
  })).status()).toBe(200);
  expect((await page.request.post(`${fixtureBase}/assessment/complete`, {
    headers: newStudentHeaders, data: { answers, expected_revision: 1, request_id: "new-student-assessment" },
  })).status()).toBe(200);
  expect((await page.request.put(`${fixtureBase}/assessment/draft`, {
    headers: otherHeaders, data: { answers, expected_revision: 0 },
  })).status()).toBe(200);
  expect((await page.request.post(`${fixtureBase}/assessment/complete`, {
    headers: otherHeaders, data: { answers, expected_revision: 1, request_id: "retirement-assessment" },
  })).status()).toBe(200);
  const otherWorkspace = `${fixtureBase}/submissions/LIFECYCLE01`;
  expect((await page.request.get(`${otherWorkspace}?version=1`, { headers: otherHeaders })).status()).toBe(200);
  expect((await page.request.put(otherWorkspace, {
    headers: otherHeaders, data: { artifact: "Started before retirement", expected_revision: 0, version: 1 },
  })).status()).toBe(200);

  const context = await browser.newContext();
  try {
    const student = await context.newPage();
    await login(student, "student", 8, false);
    await student.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    await student.getByRole("button", { name: "Start assessment" }).click();
    for (let index = 0; index < 25; index++) {
      await expect(student.getByText(`Question ${index + 1} of 25`)).toBeVisible();
      await student.getByRole("radio", { name: "Not sure yet" }).check();
      await student.getByRole("button", { name: index === 24 ? "See my results" : "Next", exact: true }).click();
    }
    await student.getByRole("button", { name: "Explore my path" }).click();
    await student.getByRole("button", { name: "Explore challenges and Passport" }).click();
    await student.getByRole("button", { name: "Explore challenges", exact: true }).click();
    await student.locator("article").filter({ has: student.getByRole("heading", { name: "Lifecycle challenge" }) })
      .getByRole("button", { name: "Open challenge" }).click();
    await student.getByRole("textbox", { name: "Your written work" }).fill("Lifecycle version one work");
    await student.getByRole("button", { name: "Save draft" }).click();
    await expect(student.getByRole("button", { name: "Submit saved draft" })).toBeEnabled();
    const v1Submit = student.waitForResponse((response) =>
      response.url().includes("/submissions/LIFECYCLE01/submit") && response.request().method() === "POST");
    await student.getByRole("button", { name: "Submit saved draft" }).click();
    const v1Response = await v1Submit;
    expect(v1Response.status()).toBe(200);
    const v1Request = v1Response.request().postDataJSON();
    expect(v1Request.version).toBe(1);
    const v1Submission = await v1Response.json();
    expect(v1Submission.rubric.version).toBe(1);
    await expect(student.getByText(/Pending human review/)).toBeVisible();

    await page.getByRole("button", { name: "Review Queue", exact: true }).click();
    await page.locator("article").filter({ has: page.getByRole("heading", { name: "Lifecycle challenge · attempt 1" }) })
      .getByRole("button", { name: "Review submission" }).click();
    await page.getByLabel("Score (leave blank for Not Assessed)").first().fill("1");
    await page.getByLabel("Evidence", { exact: true }).first().fill("Version one evidence");
    await page.getByLabel("Feedback", { exact: true }).fill("Version one human feedback");
    await page.getByRole("button", { name: "Submit human review" }).click();
    await expect(page.getByText("No submissions awaiting review.")).toBeVisible();
    const studentHeaders = { authorization: "Bearer fixture-student-8" };
    const workspaceUrl = `${fixtureBase}/submissions/LIFECYCLE01`;
    const reviewedBefore = (await (await page.request.get(`${workspaceUrl}?version=1`, { headers: studentHeaders })).json()).attempts[0];
    expect(reviewedBefore.feedback.feedback).toBe("Version one human feedback");
    expect(reviewedBefore.feedback.criteria[0].evidence).toBe("Version one evidence");
    await page.getByRole("button", { name: "Challenge Management", exact: true }).click();
    await page.getByLabel("Choose a challenge").selectOption("LIFECYCLE01:1");
    await page.getByRole("button", { name: "Create new draft version" }).click();
    await expect(page.getByText("Revision 0")).toBeVisible();
    await page.getByLabel("Scenario").fill("Investigate a revised imagined problem.");
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Revision 1")).toBeVisible();
    await page.getByRole("button", { name: "Simulate publish", exact: true }).click();
    await expect(page.getByText("Version 1 · Retired")).toBeVisible();
    await expect(page.getByText("Version 2 · Active")).toBeVisible();

    expect((await page.request.get(`${workspaceUrl}?version=1`, { headers: newStudentHeaders })).status()).toBe(404);
    const retiredSave = await page.request.put(otherWorkspace, {
      headers: otherHeaders, data: { artifact: "Completed after retirement", expected_revision: 1, version: 1 },
    });
    expect(retiredSave.status()).toBe(200);
    const retiredSubmit = await page.request.post(`${otherWorkspace}/submit`, {
      headers: otherHeaders, data: { expected_revision: 2, request_id: "retired-v1", version: 1 },
    });
    expect(retiredSubmit.status()).toBe(200);
    expect((await retiredSubmit.json()).challenge.version).toBe(1);
    const otherPassport = await page.request.get(`${fixtureBase}/passport`, { headers: otherHeaders });
    expect(JSON.stringify(await otherPassport.json())).not.toContain("Lifecycle version one work");

    await student.getByRole("button", { name: "Explore challenges", exact: true }).click();
    await student.locator("article").filter({ has: student.getByRole("heading", { name: "Lifecycle challenge" }) })
      .getByRole("button", { name: "Open challenge" }).click();
    await expect(student.getByText("Investigate a revised imagined problem.")).toBeVisible();
    await student.getByRole("textbox", { name: "Your written work" }).fill("Lifecycle version two work");
    await student.getByRole("button", { name: "Save draft" }).click();
    await expect(student.getByRole("button", { name: "Submit saved draft" })).toBeEnabled();
    const v2Submit = student.waitForResponse((response) =>
      response.url().includes("/submissions/LIFECYCLE01/submit") && response.request().method() === "POST");
    await student.getByRole("button", { name: "Submit saved draft" }).click();
    const v2Response = await v2Submit;
    expect(v2Response.status()).toBe(200);
    expect(v2Response.request().postDataJSON().version).toBe(2);
    expect((await v2Response.json()).challenge.version).toBe(2);
    expect((await page.request.post(`${workspaceUrl}/submit`, {
      headers: studentHeaders, data: { ...v1Request, version: 2 },
    })).status()).toBe(409);
    expect((await page.request.get(workspaceUrl, { headers: studentHeaders })).status()).toBe(409);
    expect((await page.request.put(workspaceUrl, {
      headers: studentHeaders, data: { artifact: "stale", expected_revision: 0, version: 2 },
    })).status()).toBe(409);
    const reviewedAfter = (await (await page.request.get(`${workspaceUrl}?version=1`, { headers: studentHeaders })).json()).attempts[0];
    expect(reviewedAfter).toEqual(reviewedBefore);
    await expect(student.getByText(/Pending human review/)).toBeVisible();
    await student.getByRole("button", { name: "Skills Passport" }).click();
    await expect(student.getByRole("heading", { name: "Lifecycle challenge · Version 1" })).toBeVisible();
    await expect(student.getByRole("heading", { name: "Lifecycle challenge · Version 2" })).toBeVisible();
    await expect(student.getByText("Lifecycle version one work")).toBeVisible();
    await expect(student.getByText("Lifecycle version two work")).toBeVisible();
    await expect(student.getByText("Version one human feedback")).toBeVisible();
    await expect(student.getByText("tech ai: 1 started · 1 submitted · 1 reviewed")).toBeVisible();
    await student.locator("article").filter({ has: student.getByRole("heading", { name: "Lifecycle challenge · Version 1" }) })
      .getByRole("button", { name: "Open this version" }).click();
    await expect(student.getByText("Investigate an imagined problem.")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("fixture Admin creates, reopens and edits a challenge draft", async ({ page }) => {
  await login(page, "admin", 8, false);
  const content = page.getByRole("button", { name: "Content & Learning", exact: true });
  if (await content.getAttribute("aria-expanded") === "false") await content.click();
  await page.getByRole("button", { name: "Future Skills Studio", exact: true }).click();
  await page.getByRole("button", { name: "Challenge Management", exact: true }).click();
  await page.getByRole("button", { name: "Create draft challenge" }).click();
  await page.getByLabel("Challenge ID").fill("BROWSER01");
  await page.getByLabel("Title", { exact: true }).fill("Synthetic challenge");
  await page.getByLabel("Scenario").fill("Explore a synthetic scenario.");
  await page.getByLabel("Deliverable", { exact: true }).fill("A short report.");
  await page.getByLabel("Objectives (one per line)").fill("Explain the result");
  await page.getByLabel("Steps (one per line)").fill("Investigate the question");
  const created = page.waitForResponse((response) =>
    response.url().endsWith("/api/admin/future-skills/challenges") &&
    response.request().method() === "POST");
  await page.getByRole("button", { name: "Save draft" }).click();
  expect((await created).status()).toBe(200);
  await expect(page.getByText("Revision 0")).toBeVisible();
  await page.getByRole("button", { name: "Dashboard", exact: true }).click();
  await page.getByRole("button", { name: "Challenge Management", exact: true }).click();
  const retrieved = page.waitForResponse((response) =>
    response.url().includes("/api/admin/future-skills/challenges/BROWSER01?") &&
    response.request().method() === "GET");
  await page.getByLabel("Choose a challenge").selectOption("BROWSER01:1");
  expect((await retrieved).status()).toBe(200);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("Synthetic challenge");
  await page.getByLabel("Title", { exact: true }).fill("Edited synthetic challenge");
  const saved = page.waitForResponse((response) =>
    response.url().endsWith("/api/admin/future-skills/challenges/BROWSER01") &&
    response.request().method() === "PUT");
  await page.getByRole("button", { name: "Save draft" }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByText("Revision 1")).toBeVisible();
});

test("fixture Admin sees Studio but not student navigation", async ({ page, browser }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, "admin", 8, false);
  await expect(page.getByRole("button", { name: "Skills for the Future", exact: true })).toHaveCount(0);
  const content = page.getByRole("button", { name: "Content & Learning", exact: true });
  if (await content.getAttribute("aria-expanded") === "false") await content.click();
  await expect(page.getByRole("button", { name: "Future Skills Studio", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("fixture-admin-navigation.png"), fullPage: true });
  await page.getByRole("button", { name: "Future Skills Studio", exact: true }).click();
  await expect(page.getByText(/Changes and publication are simulated/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("fixture-admin-studio.png"), fullPage: true });
  await page.getByRole("button", { name: "Review Queue", exact: true }).click();
  await page.getByRole("button", { name: "Review submission" }).first().click();
  await page.getByLabel("Score (leave blank for Not Assessed)").first().fill("1");
  await page.getByLabel("Evidence", { exact: true }).first().fill("Evidence in the synthetic submission");
  await page.getByLabel("Feedback", { exact: true }).fill("Synthetic human feedback");
  await page.screenshot({ path: testInfo.outputPath("fixture-admin-review.png"), fullPage: true });
  const reviewed = page.waitForResponse((response) =>
    response.url().includes("/api/admin/future-skills/submissions/") &&
    response.request().method() === "POST");
  await page.getByRole("button", { name: "Submit human review" }).click();
  expect((await reviewed).status()).toBe(200);
  await expect(page.getByText("Synthetic human feedback")).toHaveCount(0);
  await page.getByRole("navigation", { name: "Studio areas" }).getByRole("button", { name: "Analytics", exact: true }).click();
  await expect(page.getByText(/reviewed/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("fixture-admin-analytics.png"), fullPage: true });

  const studentContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const student = await studentContext.newPage();
    await login(student, "student", 5, false);
    await student.getByRole("button", { name: "Skills for the Future", exact: true }).click();
    await student.getByRole("button", { name: "Explore challenges and Passport" }).click();
    await student.getByRole("button", { name: "Skills Passport" }).click();
    await expect(student.getByText("Synthetic Grade 5 evidence.")).toBeVisible();
    await expect(student.getByText("Human-reviewed feedback")).toBeVisible();
    await expect(student.getByText("Synthetic human feedback")).toBeVisible();
  } finally {
    await studentContext.close();
  }
});
