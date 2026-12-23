import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "vite-plus/test";

import { NextRequest } from "next/server";

import { findShopifyRedirect } from "../src/lib/routes/shopify-routes.ts";
import { proxy } from "../src/proxy.ts";

const ORIGIN = "https://forward.example";
const SAVED_ENV = { ...process.env };
const REAL_FETCH = globalThis.fetch;

function request(
  path: string,
  headers: Record<string, string> = {},
  init: { method?: string; body?: string } = {},
): NextRequest {
  return new NextRequest(`${ORIGIN}${path}`, {
    ...init,
    headers: { "x-forwarded-for": "203.0.113.7", ...headers },
  });
}

/** Answers the cart operations a discount link makes, and records them. */
function stubCart(existingCodes: string[] | null) {
  const calls: { operation: string; variables: Record<string, unknown> }[] = [];
  const cart = {
    id: "gid://shopify/Cart/abc?key=secret",
    discountCodes: (existingCodes ?? []).map((code) => ({
      code,
      applicable: true,
    })),
  };
  globalThis.fetch = async (_input, init) => {
    const { query, variables } = JSON.parse(String(init?.body));
    const operation = /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? "";
    calls.push({ operation, variables });
    const payload = { cart, userErrors: [], warnings: [] };
    return Response.json({
      data: {
        cart: existingCodes === null ? null : cart,
        cartCreate: payload,
        cartDiscountCodesUpdate: payload,
      },
    });
  };
  return calls;
}

describe("Shopify routes in the proxy", () => {
  beforeEach(() => {
    process.env.PUBLIC_STORE_DOMAIN = "forward-test.myshopify.com";
    process.env.PRIVATE_STOREFRONT_API_TOKEN = "test-private-token";
  });

  afterEach(() => {
    process.env = { ...SAVED_ENV };
    globalThis.fetch = REAL_FETCH;
  });

  it("answers Hydrogen's routes under /api before Next routes them", async () => {
    /* Hydrogen's Storefront API proxy refuses JSONP without a network call. */
    const response = await proxy(
      request("/api/2026-10/graphql.json?callback=steal"),
    );

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: "JSONP requests are not supported",
    });
  });

  it("redirects a Liquid ?variant= link to its option params", async () => {
    globalThis.fetch = async () =>
      Response.json({
        data: {
          node: {
            selectedOptions: [
              { name: "Color", value: "Claystone" },
              { name: "Size", value: "M" },
            ],
            product: { handle: "weatherline-shell" },
          },
        },
      });

    const response = await proxy(
      request("/de-de/products/weatherline-shell?variant=42&ref=mail"),
    );

    assert.equal(response.status, 302);
    assert.equal(
      response.headers.get("location"),
      `${ORIGIN}/de-de/products/weatherline-shell?ref=mail&Color=Claystone&Size=M`,
    );
  });

  it("passes route handlers and files through unlocalized", async () => {
    for (const path of [
      "/api/cart",
      "/robots.txt",
      "/agents.md",
      "/llms.txt",
      "/icon.svg",
    ]) {
      const response = await proxy(request(path));

      assert.equal(response.headers.get("x-middleware-next"), "1", path);
      assert.equal(response.headers.get("x-middleware-rewrite"), null, path);
    }
  });

  it("creates a cart for a discount link, with a cookie scripts cannot read", async () => {
    const calls = stubCart(null);

    const response = await proxy(
      request("/de-de/discount/SAVE10?redirect=/shop&utm_source=mail"),
    );

    assert.equal(response.status, 303);
    assert.equal(
      response.headers.get("location"),
      `${ORIGIN}/de-de/shop?utm_source=mail`,
    );
    const [cookie = "", ...others] = response.headers.getSetCookie();
    assert.deepEqual(others, []);
    assert.match(cookie, /^cart=abc/);
    assert.match(cookie, /HttpOnly/);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    const create = calls.at(-1);
    assert.deepEqual(create?.variables.input, { discountCodes: ["SAVE10"] });
    assert.equal(create?.variables.country, "DE");
  });

  it("adds a discount link's code to the codes the cart already has", async () => {
    const calls = stubCart(["WELCOME"]);

    const response = await proxy(
      request("/discount/SAVE10", { cookie: "cart=abc%3Fkey%3Dsecret" }),
    );

    assert.equal(response.headers.get("location"), `${ORIGIN}/`);
    assert.deepEqual(calls.at(-1)?.variables.discountCodes, [
      "WELCOME",
      "SAVE10",
    ]);
  });

  it("leaves the cart alone when a discount link is only prefetched", async () => {
    const calls = stubCart(null);

    const response = await proxy(
      request("/discount/SAVE10", { "sec-purpose": "prefetch" }),
    );

    assert.equal(response.status, 503);
    assert.deepEqual(calls, []);
  });

  it("forwards only the app proxy prefixes the store turned on", async () => {
    const seen: Request[] = [];
    globalThis.fetch = async (input, init) => {
      seen.push(new Request(input, init));
      return new Response("<h1>Reviews</h1>", {
        headers: {
          "cache-control": "public, max-age=600",
          "content-type": "text/html",
        },
      });
    };

    const off = await proxy(request("/apps/reviews"));
    assert.ok(off.headers.get("x-middleware-rewrite"));

    process.env.APP_PROXY_PREFIXES = "/apps, nonsense";
    const other = await proxy(request("/tools/reviews"));
    assert.ok(other.headers.get("x-middleware-rewrite"));
    assert.equal(seen.length, 0);

    const response = await proxy(
      request(
        "/de-de/apps/reviews?page=2",
        {
          cookie: "cart=secret; theme=dark; forward_customer_account=sealed",
          "x-vercel-oidc-token": "secret",
        },
        { method: "POST", body: "rating=5" },
      ),
    );

    assert.equal(await response.text(), "<h1>Reviews</h1>");
    assert.match(
      response.headers.get("cache-control") ?? "",
      /private|no-store/,
    );
    const [upstream] = seen;
    assert.ok(upstream);
    assert.equal(
      upstream.url,
      "https://forward-test.myshopify.com/de/apps/reviews?page=2&_fd=0",
    );
    assert.equal(upstream.method, "POST");
    assert.equal(await upstream.text(), "rating=5");
    assert.equal(upstream.headers.get("cookie"), "theme=dark");
    assert.equal(upstream.headers.get("x-vercel-oidc-token"), null);
  });

  it("redirects a catalog URL written with Forward's old params", async () => {
    const response = await proxy(request("/de-de/shop/packs?sort=name&ref=x"));

    assert.equal(response.status, 308);
    assert.equal(
      response.headers.get("location"),
      `${ORIGIN}/de-de/shop/packs?sort_by=title-ascending&ref=x`,
    );
  });

  it("hands not-found the URL the shopper asked for", async () => {
    const response = await proxy(request("/admin?x=1"));

    assert.equal(
      new URL(response.headers.get("x-middleware-rewrite") ?? "").pathname,
      "/live/en-us/admin",
    );
    assert.equal(
      response.headers.get("x-middleware-request-x-storefront-url"),
      `${ORIGIN}/admin?x=1`,
    );
  });

  it("renders a Studio request in studio mode", async () => {
    const response = await proxy(
      request("/de-de/shop?weaverseProjectId=p&isDesignMode=true"),
    );

    assert.equal(
      new URL(response.headers.get("x-middleware-rewrite") ?? "").pathname,
      "/studio/de-de/shop",
    );
  });
});

describe("Shopify redirects after a 404", () => {
  const ENV = {
    PUBLIC_STORE_DOMAIN: "forward-test.myshopify.com",
    PRIVATE_STOREFRONT_API_TOKEN: "test-private-token",
  };

  it("sends /admin to the store's admin and Shopify paths to Forward's", async () => {
    assert.deepEqual(await findShopifyRedirect(`${ORIGIN}/admin`, ENV), {
      location: "https://forward-test.myshopify.com/admin",
      permanent: true,
    });
    assert.deepEqual(await findShopifyRedirect(`${ORIGIN}/products`, ENV), {
      location: "/categories",
      permanent: true,
    });
  });
});
