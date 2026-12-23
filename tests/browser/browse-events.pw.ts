/**
 * Shopify's standard browse events, sent by the real script from Shopify's CDN.
 */

import type { Page } from "@playwright/test";

import { expect, gotoReady, test } from "./fixtures";

/* Shopify's analytics beacons can be cut short by the next navigation. */
test.use({ expectedProblem: /requestfailed: .*ERR_ABORTED/ });

interface Sent {
  name: string;
  detail: unknown;
  result?: unknown;
}

async function recordEvents(page: Page) {
  await page.addInitScript(() => {
    const sent: Sent[] = [];
    Object.assign(window, { sent });
    for (const name of [
      "shopify:collection:view",
      "shopify:collection:update",
      "shopify:search:update",
    ]) {
      document.addEventListener(name, (event) => {
        const { collection, search, promise } = event as Event & {
          collection?: unknown;
          search?: unknown;
          promise?: Promise<unknown>;
        };
        const entry: Sent = { name, detail: collection ?? search };
        sent.push(entry);
        void promise?.then((result) => {
          entry.result = result;
        });
      });
    }
  });
  return () =>
    page.evaluate(() => (window as unknown as { sent: Sent[] }).sent);
}

test.describe("standard browse events", () => {
  test("reports a collection view once and each change once", async ({
    page,
  }) => {
    const sent = await recordEvents(page);
    const names = async () => (await sent()).map(({ name }) => name);
    await gotoReady(page, "/shop/outerwear");
    await expect.poll(names).toEqual(["shopify:collection:view"]);

    await page.getByLabel("Sort").selectOption("price-descending");
    await page.getByRole("button", { name: "Apply" }).first().click();
    await expect(page).toHaveURL(/sort_by=price-descending/);
    await expect
      .poll(async () => (await sent()).at(-1)?.result)
      .toEqual({ productsCount: expect.any(Number) });

    const update = (await sent()).length;
    await page.getByLabel("Sort").selectOption("price-ascending");
    await page.getByRole("button", { name: "Apply" }).first().click();
    await expect(page).toHaveURL(/sort_by=price-ascending/);
    await expect.poll(async () => (await sent()).length).toBe(update + 1);
    await page.goBack();
    await expect(page).toHaveURL(/sort_by=price-descending/);

    /* Back shows an earlier page; it is not a new choice. */
    await page.goBack();
    await expect(page).toHaveURL(/outerwear$/);
    await expect(page.getByLabel("Sort")).toHaveValue("collection-default");
    expect(await names()).toEqual([
      "shopify:collection:view",
      "shopify:collection:update",
      "shopify:collection:update",
    ]);
  });

  test("reports a submitted search with the store's total", async ({
    page,
  }) => {
    const sent = await recordEvents(page);
    await gotoReady(page, "/search");
    await page.locator('main input[name="q"]').fill("shell");
    await page.locator('main input[name="q"]').press("Enter");
    await expect(page).toHaveURL(/q=shell/);
    await expect.poll(sent).toEqual([
      {
        name: "shopify:search:update",
        detail: { query: "shell" },
        result: { totalCount: expect.any(Number) },
      },
    ]);
  });
});
