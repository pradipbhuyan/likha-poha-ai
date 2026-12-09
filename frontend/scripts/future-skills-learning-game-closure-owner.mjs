/* Visible local synthetic C02 Discover review; fixture records are read-only. */
import { chromium } from "@playwright/test";
import { mockSupabaseLogin } from "../e2e/support/mockAuth.js";

const browser = await chromium.launch({ headless: false });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5319" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, { profile: { role: "student", grade: "Grade 8", username: "Synthetic student" }, authProfile: { grade: "Grade 8" } });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = "8179";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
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
  const board = page.getByRole("button", { name: "Board game", exact: true });
  await board.waitFor();
  if (await board.getAttribute("aria-pressed") !== "true") throw new Error("Synthetic submission is not a Board game");
  await page.getByRole("heading", { name: "Discover your game idea" }).scrollIntoViewIfNeeded();
  console.log("REVIEW READY: http://127.0.0.1:5319/ — synthetic Grade 8, C02 Discover, Board selected, fixture 8179; no fixture writes");
  await new Promise((resolve) => page.once("close", resolve));
} finally {
  await browser.close();
}
