/* Visible local review; synthetic login and volatile fixture only. */
import { chromium } from "@playwright/test";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const frontend = "5319";
const fixture = "8179";
const response = await fetch(`http://127.0.0.1:${fixture}/api/future-skills/assessment`, { headers: { authorization: "Bearer fixture-student-8" } });
if (!response.ok || (await response.json()).storage !== "volatile_fixture") throw new Error("Synthetic fixture unavailable");
const browser = await chromium.launch({ headless: false });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === frontend ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic student" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = fixture;
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.goto(`http://127.0.0.1:${frontend}/`);
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Skill Quests", exact: true }).click();
  await page.getByRole("button", { name: "Explore Imagination Island", exact: true }).click();
  await page.getByRole("button", { name: /Open quest 2: Invent a Learning Game/ }).first().click();
  await page.getByText(/Pending human review/).waitFor();
  await page.getByRole("button", { name: "Revise your work" }).click();
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByRole("heading", { name: "Design your game" }).scrollIntoViewIfNeeded();
  console.log(`REVIEW READY: http://127.0.0.1:${frontend}/ — synthetic Grade 8, C02 designer, fixture ${fixture}. Existing submission unchanged.`);
  await new Promise((resolve) => page.once("close", resolve));
} finally {
  await browser.close();
}
