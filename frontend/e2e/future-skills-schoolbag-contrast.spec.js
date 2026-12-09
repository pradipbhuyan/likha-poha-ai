import { mkdir } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

test("C01 selected annotation is readable in light mode", async ({ page }) => {
  test.setTimeout(120000);
  const evidence = "/tmp/c01-contrast-hover-evidence-20260712";
  await mkdir(evidence, { recursive: true });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5299" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role: "student", grade: "Grade 8", username: "Synthetic student" },
    authProfile: { grade: "Grade 8" },
  });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) &&
    ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = "8159";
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
  await page.getByRole("button", { name: /Open quest 1: Redesign the School Bag/ }).first().click();
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByRole("button", { name: "Next stage" }).click();
  await page.getByRole("button", { name: "Add labelled feature" }).click();
  await page.getByLabel("Feature 1 label").fill("Bottle pocket");
  await page.getByLabel("How feature 1 helps").fill("Keeps water reachable");
  const marker = page.getByRole("button", { name: "Front: 1 labelled feature" });
  const row = page.locator(".fs-bag-feature-list button").first();
  await marker.click();
  await expect(row).toHaveAttribute("aria-pressed", "true");
  await row.click();
  await expect(marker).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(() => document.body.classList.remove("dark-mode"));

  async function checkContrast() {
    const styles = await row.evaluate((button) => {
      const style = getComputedStyle(button);
      return { color: style.color, background: style.backgroundColor, nested: getComputedStyle(button.querySelector("strong")).color,
        borderWidth: style.borderTopWidth, borderColor: style.borderTopColor };
    });
    const luminance = (value) => {
      const channels = value.match(/\d+/g).slice(0, 3).map(Number).map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    };
    const a = luminance(styles.color);
    const b = luminance(styles.background);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    expect(styles.nested).toBe(styles.color);
    expect(styles.borderWidth).toBe("3px");
    expect(styles.borderColor).toBe("rgb(217, 119, 6)");
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    console.log(`contrast ${ratio.toFixed(2)}:1`, styles);
  }

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.mouse.move(0, 0);
    await checkContrast();
    await row.hover();
    await checkContrast();
    await page.screenshot({ path: `${evidence}/annotations-${width}-light.png` });
    expect(await row.evaluate((button) => button.matches(":hover"))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
