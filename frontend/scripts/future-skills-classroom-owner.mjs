/* Visible local C03 owner review; synthetic volatile fixture, writes blocked. */
import { chromium } from "@playwright/test";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const frontend = "http://127.0.0.1:5319";
const fixture = "http://127.0.0.1:58353";
const headers = { authorization: "Bearer fixture-student-8" };
const health = await fetch(`${fixture}/health`);
if (!health.ok || !(await health.json()).mode.includes("synthetic fixture")) throw new Error("Synthetic fixture unavailable");
const response = await fetch(`${fixture}/api/future-skills/submissions/C03?version=1`, { headers });
if (!response.ok) throw new Error("Synthetic C03 workspace unavailable");
const work = await response.json();
if (work.attempts?.length !== 1 || work.attempts[0].feedback.type !== "pending_review" || !work.attempts[0].artifact.includes("Quiet reading area")) throw new Error("Expected C03 synthetic submission unavailable");
const browser = await chromium.launch({ headless: false });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5319" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic C03 learner" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const url = new URL(route.request().url()); url.hostname = "127.0.0.1"; url.port = "58353";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: headers.authorization } });
  });
  await page.goto(frontend);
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
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByRole("button", { name: "Row 2, column 5: Flexible desk" }).waitFor();
  await page.getByRole("heading", { name: "Design your classroom" }).scrollIntoViewIfNeeded();
  console.log(`REVIEW READY: ${frontend}/ — synthetic Grade 8 C03 Stage 2, fixture 58353; writes blocked`);
  await new Promise((resolve) => page.once("close", resolve));
} finally {
  await browser.close();
}
