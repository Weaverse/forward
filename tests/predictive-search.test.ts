import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "vite-plus/test";

import { NextRequest } from "next/server";

import { predictiveSearchGroups } from "../src/lib/storefront/predictive-search.ts";
import {
  pageTitleQuery,
  supportsPredictiveSearch,
  titleMatches,
} from "../src/lib/storefront/shopify/predictive-search-market.ts";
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
    /* Without explicit types the Storefront API leaves articles out. */
    assert.deepEqual(variables.types, [
      "PRODUCT",
      "COLLECTION",
      "PAGE",
      "ARTICLE",
      "QUERY",
    ]);
  });

  it("searches a Japanese market with the full search query in that market", async () => {
    const calls: { query: string; variables: Record<string, unknown> }[] = [];
    globalThis.fetch = async (_input, init) => {
      calls.push(JSON.parse(String(init?.body)));
      return Response.json(
        {
          data: {
            products: {
              nodes: [
                {
                  __typename: "Product",
                  id: "gid://shopify/Product/1",
                  title: "ウェザーラインシェル",
                  handle: "weatherline-shell",
                  trackingParameters: "_pos=1&_ss=r",
                  selectedOrFirstAvailableVariant: {
                    id: "gid://shopify/ProductVariant/1",
                    image: {
                      url: IMAGE,
                      altText: null,
                      width: 1200,
                      height: 1500,
                    },
                    price: { amount: "38000.0", currencyCode: "JPY" },
                  },
                },
                /* A search hit of another kind never lands in a group. */
                {},
              ],
            },
            collections: {
              nodes: [
                {
                  __typename: "Collection",
                  id: "gid://shopify/Collection/1",
                  title: "アウター",
                  handle: "outerwear",
                  trackingParameters: null,
                  image: null,
                },
              ],
            },
            pages: { nodes: [] },
            articles: {
              nodes: [
                {
                  __typename: "Article",
                  id: "gid://shopify/Article/1",
                  /* Half-width katakana: the title filter folds it to シェル. */
                  title: "ｼｪﾙの手入れ",
                  handle: "shell-care",
                  trackingParameters: null,
                  blog: { handle: "news" },
                  image: null,
                },
                /* Matched on its body only: predictive search would not list it. */
                {
                  __typename: "Article",
                  id: "gid://shopify/Article/2",
                  title: "三十リットルの荷造り",
                  handle: "packing-thirty-liters",
                  trackingParameters: null,
                  blog: { handle: "news" },
                  image: null,
                },
              ],
            },
          },
        },
        {
          headers: {
            "x-request-id": "jp-search-1",
            "server-timing": "processing;dur=12",
          },
        },
      );
    };

    const response = await proxy(
      new NextRequest(
        `${ORIGIN}/ja-jp/api/predictive-search?q=%E3%82%B7%E3%82%A7%E3%83%AB`,
        {
          headers: { "x-forwarded-for": "203.0.113.7" },
        },
      ),
    );

    assert.equal(response.status, 200);
    /* Storefront headers pass through as Hydrogen's handler passes them. */
    assert.equal(response.headers.get("x-request-id"), "jp-search-1");
    assert.equal(response.headers.get("server-timing"), null);
    /* One request, in the Japanese market: Shopify scopes it to what Japan
     * publishes, so nothing from another market can reach the results. */
    assert.equal(calls.length, 1);
    const [call] = calls;
    assert.match(call?.query ?? "", /search\(/);
    assert.doesNotMatch(call?.query ?? "", /predictiveSearch/);
    assert.equal(call?.variables.country, "JP");
    assert.equal(call?.variables.language, "JA");
    assert.equal(call?.variables.term, "シェル");
    assert.equal(call?.variables.limit, 4);
    assert.equal(call?.variables.pageQuery, "title:シェル*");
    assert.equal(call?.variables.articleCandidates, 50);
    assert.equal(call?.variables.unavailableProducts, "HIDE");

    const body = await response.json();
    assert.equal(body.term, "シェル");
    assert.equal(body.total, 3);
    assert.deepEqual(
      body.items.products.map((product: { title: string }) => product.title),
      ["ウェザーラインシェル"],
    );
    assert.equal(
      body.items.products[0].selectedOrFirstAvailableVariant.price.currencyCode,
      "JPY",
    );
    assert.equal(body.items.collections[0].handle, "outerwear");
    assert.deepEqual(body.items.pages, []);
    assert.deepEqual(
      body.items.articles.map((article: { handle: string }) => article.handle),
      ["shell-care"],
    );
    assert.deepEqual(body.items.queries, []);

    const groups = predictiveSearchGroups(body.items);
    assert.deepEqual(
      groups.map((group) => group.kind),
      ["product", "collection", "article"],
    );
  });

  it("honours the requested types and answers a blank term without a request", async () => {
    const calls: { variables: Record<string, unknown> }[] = [];
    globalThis.fetch = async (_input, init) => {
      calls.push(JSON.parse(String(init?.body)));
      return Response.json({ data: { products: { nodes: [] } } });
    };

    const blank = await proxy(
      new NextRequest(`${ORIGIN}/ja-jp/api/predictive-search?q=%20`, {
        headers: { "x-forwarded-for": "203.0.113.7" },
      }),
    );
    assert.equal(blank.status, 200);
    assert.equal((await blank.json()).total, 0);
    assert.equal(calls.length, 0);

    const productsOnly = await proxy(
      new NextRequest(
        `${ORIGIN}/ja-jp/api/predictive-search?q=shell&types=PRODUCT,QUERY&limit=20&unavailableProducts=LAST`,
        { headers: { "x-forwarded-for": "203.0.113.7" } },
      ),
    );
    assert.equal(productsOnly.status, 200);
    const [call] = calls;
    assert.equal(call?.variables.withProducts, true);
    assert.equal(call?.variables.withCollections, false);
    assert.equal(call?.variables.withPages, false);
    assert.equal(call?.variables.withArticles, false);
    assert.equal(call?.variables.limit, 10);
    assert.equal(call?.variables.unavailableProducts, "LAST");

    const invalid = await proxy(
      new NextRequest(
        `${ORIGIN}/ja-jp/api/predictive-search?q=shell&types=BLOG`,
        {
          headers: { "x-forwarded-for": "203.0.113.7" },
        },
      ),
    );
    assert.equal(invalid.status, 400);
  });

  it("filters pages by title words, the last one as a prefix", () => {
    assert.equal(pageTitleQuery("field rep"), "title:field* title:rep*");
    assert.equal(pageTitleQuery("Fit & Siz"), "title:fit* title:siz*");
    assert.equal(pageTitleQuery("field-rep"), "title:field* title:rep*");
    assert.equal(pageTitleQuery("ＳＨＥＬＬ"), "title:shell*");
    assert.equal(pageTitleQuery(' ": () '), "");
  });

  it("matches Latin words at a word start and Japanese anywhere in a title", () => {
    const titles = [
      "Packing Thirty Liters for a Long Day",
      "Reading the Trail Underfoot",
      "How We Test a Shell Before Calling It Weatherproof",
      "ウェザーラインシェルの手入れ",
    ].map((title) => ({ title }));
    function match(term: string) {
      return titleMatches(titles, term, 10).map((result) => result.title);
    }

    assert.deepEqual(match("fo"), ["Packing Thirty Liters for a Long Day"]);
    assert.deepEqual(match("test she"), [
      "How We Test a Shell Before Calling It Weatherproof",
    ]);
    assert.deepEqual(match("シェル"), ["ウェザーラインシェルの手入れ"]);
    assert.deepEqual(match("ｼｪﾙ"), ["ウェザーラインシェルの手入れ"]);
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
