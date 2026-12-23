import assert from "node:assert/strict";
import { describe, it } from "vite-plus/test";

import {
  legacyBrowseRedirect,
  parseFilterParams,
  toggleValueHref,
  toSearchParams,
} from "../src/lib/storefront/filter-params.ts";

const PATH = "/shop/outerwear";

function toggle(query: string, input: unknown): string {
  return toggleValueHref(PATH, new URLSearchParams(query), {
    id: "value",
    label: "Value",
    count: 1,
    input: JSON.stringify(input),
  });
}

function migrated(query: string, path = PATH): string | null {
  return (
    legacyBrowseRedirect(path, new URLSearchParams(query))?.toString() ?? null
  );
}

describe("browse URL", () => {
  it("round-trips every kind of facet Shopify offers", () => {
    for (const filter of [
      { available: false },
      { productType: "Outerwear" },
      { productVendor: "Forward & Co" },
      { tag: "alpine" },
      { category: { id: "gid://shopify/TaxonomyCategory/aa-1" } },
      { variantOption: { name: "Shoe size", value: "9.5" } },
      { productMetafield: { namespace: "custom", key: "fit", value: "slim" } },
      { variantMetafield: { namespace: "custom", key: "fill", value: "800" } },
      /* The Storefront API's shape: it rejects one without a namespace. */
      {
        taxonomyMetafield: {
          namespace: "shopify",
          key: "color-pattern",
          value: "gid://shopify/TaxonomyValue/1",
        },
      },
    ]) {
      const href = toggle("", filter);
      const params = new URL(href, "https://forward.example").searchParams;
      assert.deepEqual(parseFilterParams(params), [filter]);
      assert.equal(toggle(params.toString(), filter), PATH);
    }
  });

  it("writes a category metafield as Shopify does, and migrates its old URL", () => {
    const filter = {
      taxonomyMetafield: { namespace: "shopify", key: "fabric", value: "wool" },
    };
    assert.equal(toggle("", filter), `${PATH}?filter.v.t.shopify.fabric=wool`);
    assert.equal(
      migrated(
        `filter.v.t.shopify.fabric=${encodeURIComponent(JSON.stringify(filter))}`,
      ),
      "filter.v.t.shopify.fabric=wool",
    );
  });

  it("removes a facet whose param Shopify spelled another way", () => {
    assert.equal(
      toggle("filter.v.option.Shoe+size=9&sort_by=price-ascending", {
        variantOption: { name: "Shoe size", value: "9" },
      }),
      `${PATH}?sort_by=price-ascending`,
    );
  });

  it("adds values up, except availability, and returns to the first page", () => {
    assert.equal(
      toggle("filter.p.vendor=A&after=z", { productVendor: "B" }),
      `${PATH}?filter.p.vendor=A&filter.p.vendor=B`,
    );
    assert.equal(
      toggle("filter.v.availability=1", { available: false }),
      `${PATH}?filter.v.availability=0`,
    );
  });

  it("keeps repeated params and reads a reversed price range", () => {
    const params = toSearchParams({ "filter.p.vendor": ["A", "B"] });
    assert.equal(parseFilterParams(params).length, 2);
    assert.deepEqual(
      parseFilterParams(
        new URLSearchParams("filter.v.price.gte=50&filter.v.price.lte=10"),
      ),
      [{ price: { min: 10, max: 50 } }],
    );
  });

  it("rewrites URLs from before Forward used Shopify's params", () => {
    const available = encodeURIComponent('{"available":true}');
    assert.equal(
      migrated(
        `utm_source=mail&filter.v.availability=${available}&price-min=10&sort=price-desc`,
      ),
      "utm_source=mail&filter.v.availability=1&filter.v.price.gte=10&sort_by=price-descending",
    );
    /* The new form is final, so a redirect can never loop. */
    assert.equal(
      migrated("filter.v.availability=1&sort_by=price-ascending"),
      null,
    );
    assert.equal(migrated("sort=sideways"), null);
    assert.equal(migrated("sort=name", "/journal"), null);
  });
});
