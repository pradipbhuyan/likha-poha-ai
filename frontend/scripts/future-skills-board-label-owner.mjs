/* Visible, read-only review of the existing synthetic Fraction Quest board. */
import { chromium } from "@playwright/test";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const fixture = "http://127.0.0.1:52517";
const token = "fixture-student-8";
const response = await fetch(`${fixture}/api/future-skills/submissions/C02?version=1`, { headers: { authorization: `Bearer ${token}` } });
if (!response.ok) throw new Error("Synthetic workspace unavailable");
const work = await response.json();
if (work.attempts?.length !== 1 || work.attempts[0].id !== "9ae32892-64dd-468d-aeb9-70663968f1a4" || !work.attempts[0].artifact.includes("Fraction Quest — Race to the Finish")) throw new Error("Expected original synthetic Fraction Quest submission");

const browser = await chromium.launch({ headless: false });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5319" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Fraction Quest synthetic student" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const url = new URL(route.request().url()); url.hostname = "127.0.0.1"; url.port = "52517";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: `Bearer ${token}` } });
  });
  await page.goto("http://127.0.0.1:5319/");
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
  await page.getByRole("button", { name: "Space 9: Order three fractions, Challenge" }).waitFor();
  await page.getByRole("heading", { name: "Design your game" }).scrollIntoViewIfNeeded();
  console.log("REVIEW READY: http://127.0.0.1:5319/ — synthetic Grade 8, completed Fraction Quest board, fixture 52517; writes blocked");
  await new Promise((resolve) => page.once("close", resolve));
} finally {
  await browser.close();
}
