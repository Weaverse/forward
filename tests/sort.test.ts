/**
 * The sort vocabulary: every option is a real Shopify sort key, for a
 * collection and for the whole catalog.
 */

import assert from "node:assert/strict";
import { describe, it } from "vite-plus/test";

import {
  catalogSortArguments,
  collectionSortArguments,
  parseProductSort,
  sortOptions,
} from "../src/lib/storefront/sort.ts";

describe("sort vocabulary", () => {
  it("maps every option to a real Shopify sort key", () => {
    for (const sort of [
      "featured",
      "price-asc",
      "price-desc",
      "name",
      "best-selling",
      "newest",
    ] as const) {
      assert.ok(collectionSortArguments(sort).sortKey.length > 0);
      assert.ok(catalogSortArguments(sort).sortKey.length > 0);
    }
    assert.equal(collectionSortArguments("name").sortKey, "TITLE");
    assert.equal(catalogSortArguments("newest").sortKey, "CREATED_AT");
    assert.equal(collectionSortArguments("newest").sortKey, "CREATED");
    assert.equal(collectionSortArguments("price-desc").reverse, true);
  });

  it("reads and writes Shopify's own sort_by values", () => {
    assert.deepEqual(
      sortOptions("featured").map(({ value }) => value),
      [
        "collection-default",
        "best-selling",
        "created-descending",
        "price-ascending",
        "price-descending",
        "title-ascending",
      ],
    );
    assert.equal(parseProductSort("price-descending"), "price-desc");
    /* Orders the menu leaves out still work from a Shopify URL. */
    assert.deepEqual(
      collectionSortArguments(parseProductSort("title-descending")),
      { sortKey: "TITLE", reverse: true },
    );
    assert.ok(
      sortOptions("oldest").some(({ value }) => value === "created-ascending"),
    );
  });

  it("falls back to the merchant's own order for an unknown sort", () => {
    assert.equal(parseProductSort("sideways"), "featured");
    assert.equal(
      collectionSortArguments(parseProductSort(null)).sortKey,
      "COLLECTION_DEFAULT",
    );
  });
});
