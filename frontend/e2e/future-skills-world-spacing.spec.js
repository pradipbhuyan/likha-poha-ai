import { mkdir } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { mockSupabaseLogin } from "./support/mockAuth.js";

const worlds = [
  ["tech_ai", "AI City"], ["creativity", "Imagination Island"],
  ["communication", "Communication Bridge"], ["enterprise", "Enterprise Village"],
  ["analysis", "Discovery Observatory"], ["collaboration", "Teamwork Base"],
];

test.use({ hasTouch: true });

test("world scenes retain aligned responsive layout and working missions", async ({ page }) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(15000);
  const output = "/tmp/future-skills-world-spacing-review";
  await mkdir(output, { recursive: true });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.hostname === "127.0.0.1" && url.port === "5199" ? route.continue() : route.abort();
  });
  await mockSupabaseLogin(page, {
    profile: { role: "student", grade: "Grade 8", username: "Synthetic student" },
    authProfile: { grade: "Grade 8" },
  });
  await page.route((url) => ["localhost", "127.0.0.1"].includes(url.hostname) && ["8000", "8001", "8049"].includes(url.port) && url.pathname.startsWith("/api/future-skills"), (route) => {
    const url = new URL(route.request().url());
    url.hostname = "127.0.0.1";
    url.port = "8064";
    return route.continue({ url: url.toString(), headers: { ...route.request().headers(), authorization: "Bearer fixture-student-8" } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("http://127.0.0.1:5199/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.locator("#login-username").fill("student@example.com");
  await page.locator("#login-password").fill("fixture-only");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Skills for the Future", exact: true }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  for (let i = 0; i < 25; i++) {
    await expect(page.getByText(`Question ${i + 1} of 25`, { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: "Not sure yet" }).check();
    await page.getByRole("button", { name: i === 24 ? "See my results" : "Next", exact: true }).click();
  }
  await page.getByRole("button", { name: "Explore Skill Quests" }).click();

  for (const [key, title] of worlds) {
    await page.locator(`.fs-map-world.fs-scene-${key}`).click();
    await page.getByRole("button", { name: `Explore ${title}`, exact: true }).click();
    const scene = page.locator(".fs-world-environment");
    const markers = scene.locator(".fs-world-stop");
    await expect(markers).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      const marker = markers.nth(i);
      const geometry = await marker.evaluate((element) => {
        const b = element.getBoundingClientRect();
        const parent = element.parentElement.getBoundingClientRect();
        return { x: (b.x + b.width / 2 - parent.x) / parent.width * 100, y: (b.y + b.height / 2 - parent.y) / parent.height * 100, left: parseFloat(element.style.left), top: parseFloat(element.style.top), width: b.width, height: b.height };
      });
      expect(Math.abs(geometry.x - geometry.left)).toBeLessThan(0.1);
      expect(Math.abs(geometry.y - geometry.top)).toBeLessThan(0.1);
      expect(geometry.width).toBeGreaterThanOrEqual(44);
      expect(geometry.height).toBeGreaterThanOrEqual(44);
      if (i === 0) {
        await marker.focus();
        await expect(marker).toBeFocused();
        await page.keyboard.press("Enter");
      } else await marker.click();
      await expect(marker).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".fs-world-selected .fs-world-mission-content h4")).toBeVisible();
    }

    for (const [width, inset] of [[1440, 24], [800, 20], [390, 16]]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      if (width === 390) {
        const sidebar = page.locator("aside.sidebar");
        if (await sidebar.evaluate((element) => element.classList.contains("mobile-open"))) {
          await page.getByRole("button", { name: "Close navigation menu" }).click();
        }
        await expect(sidebar).not.toHaveClass(/mobile-open/);
        await expect.poll(async () => {
          const box = await page.getByRole("button", { name: "Close navigation menu" }).boundingBox();
          return !box || box.x + box.width <= 0;
        }).toBe(true);
      }
      const metrics = await page.locator(".fs-world-journey").evaluate((card) => {
        const box = (selector) => card.querySelector(selector).getBoundingClientRect();
        const image = card.querySelector(".fs-world-environment img");
        const scene = card.querySelector(".fs-world-environment");
        const imageBox = image.getBoundingClientRect();
        const heading = box(".fs-world-adventure-heading");
        const landscape = box(".fs-world-environment");
        const legend = box(".fs-world-legend");
        const detail = box(innerWidth <= 700 ? ".fs-world-mobile-trail" : ".fs-world-selected");
        const style = getComputedStyle(card);
        return {
          paddingLeft: parseFloat(style.paddingLeft), paddingRight: parseFloat(style.paddingRight),
          imageRadius: getComputedStyle(image).borderRadius, sceneRadius: getComputedStyle(scene).borderRadius,
          imageLoaded: image.complete && image.naturalWidth > 0,
          ratio: imageBox.width / imageBox.height, intrinsicRatio: image.naturalWidth / image.naturalHeight,
          lefts: [heading.left, landscape.left, legend.left, detail.left],
          rights: [heading.right, landscape.right, legend.right, detail.right],
          headingGap: landscape.top - heading.bottom, legendGap: legend.top - landscape.bottom, detailGap: detail.top - legend.bottom,
          overflow: document.documentElement.scrollWidth > innerWidth,
        };
      });
      expect(metrics.paddingLeft).toBe(inset);
      expect(metrics.paddingRight).toBe(inset);
      expect(metrics.imageRadius).toBe("0px");
      expect(metrics.sceneRadius).toBe("0px");
      expect(metrics.imageLoaded).toBe(true);
      expect(Math.abs(metrics.ratio - metrics.intrinsicRatio)).toBeLessThan(0.01);
      expect(Math.max(...metrics.lefts) - Math.min(...metrics.lefts)).toBeLessThan(1);
      expect(Math.max(...metrics.rights) - Math.min(...metrics.rights)).toBeLessThan(1);
      expect(metrics.headingGap).toBeGreaterThanOrEqual(20);
      expect(metrics.headingGap).toBeLessThanOrEqual(24);
      expect(metrics.legendGap).toBeGreaterThanOrEqual(12);
      expect(metrics.legendGap).toBeLessThanOrEqual(16);
      expect(metrics.detailGap).toBeGreaterThanOrEqual(16);
      expect(metrics.detailGap).toBeLessThanOrEqual(20);
      expect(metrics.overflow).toBe(false);
      if (width === 390) {
        await expect(page.locator(".fs-world-mobile-stop")).toHaveCount(4);
        await expect(page.locator(".fs-world-legend-mobile")).toBeVisible();
        const action = page.locator(".fs-world-mobile-stop button").first();
        expect((await action.boundingBox()).height).toBeGreaterThanOrEqual(44);
      }
      if (width !== 800) await page.screenshot({ path: `${output}/${key}-${width}-light.png`, fullPage: true });
    }
    if (key === "tech_ai") {
      await page.getByRole("button", { name: "🌙 Dark" }).click();
      await page.screenshot({ path: `${output}/${key}-390-dark.png`, fullPage: true });
      await page.locator(".fs-world-mobile-stop button").first().tap();
      await expect(page.getByRole("button", { name: "← Back to world" })).toBeVisible();
      await page.getByRole("button", { name: "← Back to world" }).tap();
      await expect(page.locator(".fs-world-mobile-trail")).toBeVisible();
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.screenshot({ path: `${output}/${key}-1440-dark.png`, fullPage: true });
      await page.getByRole("button", { name: "☀️ Light" }).click();
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "← Adventure Map" }).click();
  }
});
