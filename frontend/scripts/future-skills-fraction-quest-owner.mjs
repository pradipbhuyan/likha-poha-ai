/* Read-only visible review of one isolated synthetic Fraction Quest test run. */
import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";
import process from "node:process";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const runPath = process.argv[2];
if (!runPath) throw new Error("Usage: node future-skills-fraction-quest-owner.mjs /tmp/fraction-quest-.../run.json");
const run = JSON.parse(await readFile(runPath, "utf8"));
if (run.synthetic !== true || run.frontend !== "http://127.0.0.1:5319" ||
    run.studentId !== "fixture-student-8" || !Number.isInteger(run.fixturePort) ||
    run.fixturePort < 1 || run.fixturePort > 65535 || typeof run.submissionId !== "string") {
  throw new Error("Invalid synthetic run metadata");
}
const fixture = `http://127.0.0.1:${run.fixturePort}`;
const headers = { authorization: `Bearer ${run.studentId}` };
const health = await (await fetch(`${fixture}/health`)).json();
if (!health.mode?.includes("no persistence or Supabase")) throw new Error("Expected a volatile synthetic fixture");
const work = await (await fetch(`${fixture}/api/future-skills/submissions/C02?version=1`, { headers })).json();
if (work.attempts?.length !== 1 || work.attempts[0].id !== run.submissionId ||
    !work.attempts[0].artifact.includes("Fraction Quest — Race to the Finish")) {
  throw new Error("Expected the exact submitted Fraction Quest snapshot");
}
const browser = await chromium.launch({ headless: false });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5319" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Fraction Quest synthetic student" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) &&
      ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1"; url.port = String(run.fixturePort);
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: `Bearer ${run.studentId}` } });
  });
  await page.goto(run.frontend);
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
  await snapshot.getByText("Fraction Quest — Race to the Finish").first().waitFor();
  await snapshot.scrollIntoViewIfNeeded();
  console.log(`REVIEW READY: ${run.frontend}/ — ${run.runId}, synthetic Grade 8 submitted snapshot, fixture ${run.fixturePort}; writes blocked`);
  await new Promise((resolve) => page.once("close", resolve));
} finally {
  await browser.close();
}
