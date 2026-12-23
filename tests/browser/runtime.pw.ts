/**
 * Runtime health — repeated navigation cycles and console/network cleanliness
 * across the route inventory.
 */

import { expect, gotoReady, test } from "./fixtures.ts";

const TOUR = [
  "/",
  "/shop",
  "/shop/outerwear",
  "/products/weatherline-shell",
  "/search?q=shell",
  "/journal",
  "/cart",
  "/policies/privacy-policy",
] as const;

test.describe("route health", () => {
  test("serves every representative route cleanly", async ({ page }) => {
    for (const path of TOUR) {
      const response = await gotoReady(page, path);
      expect(response?.status(), `${path} did not answer 200`).toBe(200);
      await expect(page.getByRole("banner")).toHaveCount(1);
      await expect(page.getByRole("contentinfo")).toHaveCount(1);
      await expect(page.locator("[data-mini-cart-mount]")).toHaveCount(1);
      await expect(page.locator("#main-content")).toBeVisible();
    }
  });

  test("survives repeated navigation cycles without leaking shell state", async ({
    page,
  }) => {
    await gotoReady(page, "/");

    for (let cycle = 0; cycle < 3; cycle += 1) {
      for (const path of [
        "/shop",
        "/products/weatherline-shell",
        "/cart",
        "/",
      ]) {
        await gotoReady(page, path);
        await expect(page.getByRole("banner")).toHaveCount(1);
        await expect(page.locator("[data-mini-cart-mount]")).toHaveCount(1);
        await expect(
          page.getByRole("dialog", { name: "Site menu" }),
        ).toHaveCount(0);
        await expect(
          page.getByRole("region", { name: "Shop field index" }),
        ).toHaveCount(0);
        expect(
          await page.evaluate(() =>
            document.body.classList.contains("overflow-hidden"),
          ),
          `${path} left the body locked`,
        ).toBe(false);
      }
    }
  });
});
