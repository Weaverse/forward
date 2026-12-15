import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "vite-plus/test";

import { NextRequest } from "next/server";

import { predictiveSearchGroups } from "../src/lib/storefront/predictive-search.ts";
import { supportsPredictiveSearch } from "../src/lib/storefront/shopify/predictive-search-market.ts";
import { proxy } from "../src/proxy.ts";

const ORIGIN = "https://forward.example";
const SAVED_ENV = { ...process.env };
const REAL_FETCH = globalThis.fetch;
const IMAGE = "https://cdn.shopify.com/s/files/1/0001/shell.jpg";

const ITEMS = {
  queries: [
    {
      __typename: "SearchQuerySuggestion",
      text: "shell jacket",
      styledText: "",
      trackingParameters: "_pos=1",
    },
  ],
  products: [
    {
      __typename: "Product",
      id: "gid://shopify/Product/1",
      title: "Weatherline Shell",
      handle: "weatherline-shell",
      trackingParameters: "_pos=1&_psq=shell",
      selectedOrFirstAvailableVariant: {
        id: "gid://shopify/ProductVariant/1",
        image: { url: IMAGE, altText: null, width: 1200, height: 1500 },
        price: { amount: "248.0", currencyCode: "EUR" },
      },
    },
    {
      __typename: "Product",
      id: "gid://shopify/Product/2",
      title: "Off-CDN image",
      handle: "off-cdn",
      trackingParameters: null,
      selectedOrFirstAvailableVariant: {
        id: "gid://shopify/ProductVariant/2",
        image: {
          url: "https://evil.example/s/files/x.jpg",
          altText: null,
          width: 1,
          height: 1,
        },
        price: { amount: "10", currencyCode: "EUR" },
      },
    },
  ],
  collections: [],
  pages: [
    {
      __typename: "Page",
      id: "gid://shopify/Page/1",
      title: "Repairs",
      handle: "repairs",
      trackingParameters: null,
    },
  ],
  articles: [
    {
      __typename: "Article",
      id: "gid://shopify/Article/1",
      title: "Shell care",
      handle: "shell-care",
      blog: { handle: "news" },
      image: null,
      trackingParameters: null,
    },
  ],
};

describe("predictive search", () => {
  beforeEach(() => {
    process.env.PUBLIC_STORE_DOMAIN = "forward-test.myshopify.com";
    process.env.PRIVATE_STOREFRONT_API_TOKEN = "test-private-token";
  });

  afterEach(() => {
    process.env = { ...SAVED_ENV };
    globalThis.fetch = REAL_FETCH;
  });

  it("answers under the locale prefix in that market", async () => {
    let variables: Record<string, unknown> = {};
    globalThis.fetch = async (_input, init) => {
      variables = JSON.parse(String(init?.body)).variables;
      return Response.json({ data: { predictiveSearch: ITEMS } });
    };

    const response = await proxy(
      new NextRequest(`${ORIGIN}/de-de/api/predictive-search?q=%20shell%20`, {
        headers: { "x-forwarded-for": "203.0.113.7" },
      }),
    );

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.term, "shell");
    assert.equal(body.total, 5);
    assert.equal(variables.term, "shell");
    assert.equal(variables.country, "DE");
    assert.equal(variables.language, "DE");
    assert.equal(variables.limit, 4);
  });

  it("searches a Japanese market through the default market and re-reads results in it", async () => {
    const calls: { query: string; variables: Record<string, unknown> }[] = [];
    globalThis.fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body));
      calls.push(body);
      if (calls.length === 1) {
        return Response.json({ data: { predictiveSearch: ITEMS } });
      }
      return Response.json({
        data: {
          nodes: [
            {
              __typename: "Product",
              id: "gid://shopify/Product/1",
              title: "ウェザーラインシェル",
              handle: "weatherline-shell",
              availableForSale: true,
              selectedOrFirstAvailableVariant: {
                id: "gid://shopify/ProductVariant/1",
                image: { url: IMAGE, altText: null, width: 1200, height: 1500 },
                price: { amount: "38000.0", currencyCode: "JPY" },
              },
            },
            {
              __typename: "Product",
              id: "gid://shopify/Product/2",
              title: "Off-CDN image",
              handle: "off-cdn",
              availableForSale: false,
              selectedOrFirstAvailableVariant: null,
            },
            {
              __typename: "Page",
              id: "gid://shopify/Page/1",
              title: "修理",
              handle: "repairs",
            },
            null,
          ],
        },
      });
    };

    const response = await proxy(
      new NextRequest(`${ORIGIN}/ja-jp/api/predictive-search?q=shell`, {
        headers: { "x-forwarded-for": "203.0.113.7" },
      }),
    );

    assert.equal(response.status, 200);
    const [search, market] = calls;
    assert.equal(search?.variables.country, "US");
    assert.equal(search?.variables.language, "EN");
    assert.equal(search?.variables.unavailableProducts, "LAST");
    assert.equal(market?.variables.country, "JP");
    assert.equal(market?.variables.language, "JA");
    assert.deepEqual(market?.variables.ids, [
      "gid://shopify/Product/1",
      "gid://shopify/Product/2",
      "gid://shopify/Page/1",
      "gid://shopify/Article/1",
    ]);

    const body = await response.json();
    /* The unsold product and the article the market lacks are dropped. */
    assert.equal(body.total, 3);
    assert.deepEqual(
      body.items.products.map((product: { title: string }) => product.title),
      ["ウェザーラインシェル"],
    );
    assert.equal(
      body.items.products[0].selectedOrFirstAvailableVariant.price.currencyCode,
      "JPY",
    );
    assert.equal(
      body.items.products[0].trackingParameters,
      "_pos=1&_psq=shell",
    );
    assert.equal(body.items.pages[0].title, "修理");
    assert.deepEqual(body.items.articles, []);
    assert.equal(body.items.queries[0].text, "shell jacket");
  });

  it("knows which market languages Shopify's predictive search matches in", () => {
    for (const language of ["EN", "DE", "FR", "pt_br"]) {
      assert.equal(supportsPredictiveSearch(language), true, language);
    }
    for (const language of ["JA", "ZH_CN", "KO"]) {
      assert.equal(supportsPredictiveSearch(language), false, language);
    }
  });

  it("maps results to Forward paths and keeps only allowlisted images", () => {
    const groups = predictiveSearchGroups(ITEMS as never);

    assert.deepEqual(
      groups.map((group) => group.kind),
      ["query", "product", "page", "article"],
    );
    const [query, products, page, article] = groups;
    assert.equal(query?.options[0]?.href, "/search?q=shell+jacket&_pos=1");
    assert.deepEqual(products?.options[0], {
      kind: "product",
      title: "Weatherline Shell",
      href: "/products/weatherline-shell?_pos=1&_psq=shell",
      image: IMAGE,
      price: { amount: 248, currencyCode: "EUR" },
    });
    assert.equal(products?.options[1]?.image, null);
    assert.equal(page?.options[0]?.href, "/pages/repairs");
    assert.equal(article?.options[0]?.href, "/journal/shell-care");
  });
});
