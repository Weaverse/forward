import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "vite-plus/test";

import {
  isShopifyProductImageUrl,
  PRODUCT_PLACEHOLDER_IMAGE,
} from "../src/lib/storefront/image-source.ts";
import {
  type CatalogQueryResult,
  createCatalogQueryExecutor,
  createSearchQueryExecutor,
  relatedProductsQuery,
} from "../src/lib/storefront/shopify/client.ts";
import {
  CATALOG_REVALIDATE_SECONDS,
  ShopifyCatalogDataSource,
} from "../src/lib/storefront/shopify/data-source.ts";
import {
  DEFAULT_MAIN_MENU_HANDLE,
  MAIN_MENU_HANDLE_ENV_KEY,
  PRIVATE_STOREFRONT_TOKEN_ENV_KEY,
  readShopifyCatalogConfig,
  STORE_DOMAIN_ENV_KEY,
} from "../src/lib/storefront/shopify/env.ts";
import {
  InvalidCursorError,
  ShopifyCatalogError,
  ShopifyConfigurationError,
  safeErrorLabel,
} from "../src/lib/storefront/shopify/errors.ts";
import {
  assembleCatalog,
  mapCatalogPage,
  mapProductResult,
} from "../src/lib/storefront/shopify/mapper.ts";
import {
  type CatalogResponse,
  catalogResponse,
  catalogResponseWith,
  imagelessProductNode,
  plainProductNode,
  productExecutorFor,
  syntheticMediaIds,
  UNREAD_EXECUTORS,
} from "./fixtures/shopify-catalog-response.ts";
import { navigationResponse } from "./fixtures/shopify-navigation-response.ts";

const SYNTHETIC_STORE_DOMAIN = "forward-test-shop.myshopify.com";
const SYNTHETIC_PRIVATE_TOKEN = "synthetic-private-storefront-value";

const COMPLETE_ENV = {
  [STORE_DOMAIN_ENV_KEY]: SYNTHETIC_STORE_DOMAIN,
  [PRIVATE_STOREFRONT_TOKEN_ENV_KEY]: SYNTHETIC_PRIVATE_TOKEN,
} as const;

/** One complete catalog page, mapped the way the data source assembles it. */
function mapCatalogResult(result: CatalogQueryResult) {
  return assembleCatalog([mapCatalogPage(result)]);
}

function shopifySource(
  response: CatalogResponse = catalogResponse(),
): ShopifyCatalogDataSource {
  return new ShopifyCatalogDataSource({
    ...UNREAD_EXECUTORS,
    execute: async () => response,
    executeProduct: productExecutorFor(response),
    executeNavigation: async () => navigationResponse(),
    storeDomain: SYNTHETIC_STORE_DOMAIN,
    mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
  });
}

function mapped(response: CatalogResponse = catalogResponse()) {
  return mapCatalogResult(response);
}

async function assertRejectsCatalog(
  response: CatalogResponse,
  messageIncludes?: string,
): Promise<void> {
  assert.throws(
    () => mapCatalogResult(response),
    (error: unknown) => {
      assert.ok(
        error instanceof ShopifyCatalogError,
        `expected ShopifyCatalogError, got ${String(error)}`,
      );
      if (messageIncludes !== undefined) {
        assert.ok(
          error.message.includes(messageIncludes),
          `expected message to include "${messageIncludes}", got "${error.message}"`,
        );
      }
      return true;
    },
  );
}

/* -------------------------------------------------------------------------- */
/* 1–3: mode selection                                                        */
/* -------------------------------------------------------------------------- */

describe("catalog mode selection", () => {
  it("refuses to run without a Shopify configuration", () => {
    for (const env of [
      {},
      { [MAIN_MENU_HANDLE_ENV_KEY]: "forward-main-menu" },
      { NODE_ENV: "test", PUBLIC_STOREFRONT_ID: "0" },
    ]) {
      assert.throws(
        () => readShopifyCatalogConfig(env),
        ShopifyConfigurationError,
      );
    }
  });

  it("selects Shopify mode for a complete configuration", () => {
    const config = readShopifyCatalogConfig(COMPLETE_ENV);
    assert.equal(config?.storeDomain, SYNTHETIC_STORE_DOMAIN);
    assert.equal(config?.mainMenuHandle, DEFAULT_MAIN_MENU_HANDLE);
  });

  it("accepts an explicit Shopify primary-menu handle override", () => {
    assert.equal(
      readShopifyCatalogConfig({
        ...COMPLETE_ENV,
        [MAIN_MENU_HANDLE_ENV_KEY]: "forward-main-menu",
      })?.mainMenuHandle,
      "forward-main-menu",
    );
  });

  it("rejects a malformed primary-menu handle without leaking its value", () => {
    const malformed = "Not A Shopify Handle";
    assert.throws(
      () =>
        readShopifyCatalogConfig({
          ...COMPLETE_ENV,
          [MAIN_MENU_HANDLE_ENV_KEY]: malformed,
        }),
      (error: unknown) => {
        assert.ok(error instanceof ShopifyConfigurationError);
        assert.ok(!error.message.includes(malformed));
        return true;
      },
    );
  });

  it("fails closed on partial configuration without leaking any value", () => {
    for (const partial of [
      { [STORE_DOMAIN_ENV_KEY]: SYNTHETIC_STORE_DOMAIN },
      { [PRIVATE_STOREFRONT_TOKEN_ENV_KEY]: SYNTHETIC_PRIVATE_TOKEN },
      {
        [STORE_DOMAIN_ENV_KEY]: SYNTHETIC_STORE_DOMAIN,
        [PRIVATE_STOREFRONT_TOKEN_ENV_KEY]: "   ",
      },
    ]) {
      assert.throws(
        () => readShopifyCatalogConfig(partial),
        (error: unknown) => {
          assert.ok(error instanceof ShopifyConfigurationError);
          assert.ok(!error.message.includes(SYNTHETIC_PRIVATE_TOKEN));
          assert.ok(!error.message.includes(SYNTHETIC_STORE_DOMAIN));
          return true;
        },
      );
    }
  });

  it("rejects a store domain that is not a myshopify.com host", () => {
    assert.throws(
      () =>
        readShopifyCatalogConfig({
          ...COMPLETE_ENV,
          [STORE_DOMAIN_ENV_KEY]: "shop.example.com",
        }),
      ShopifyConfigurationError,
    );
  });

  it("sanitizes arbitrary caught error names", () => {
    const error = new Error("synthetic secret-bearing message");
    error.name = "synthetic-secret-sentinel";
    assert.equal(safeErrorLabel(error), "Error");
    assert.equal(safeErrorLabel(new TypeError("private context")), "TypeError");
    assert.equal(safeErrorLabel("private context"), "UnknownError");
  });
});

describe("Hydrogen catalog client seam", () => {
  it("uses the private Storefront client with bounded variables", async () => {
    const originalFetch = globalThis.fetch;
    let requestUrl = "";
    let requestHeaders = new Headers();
    let requestBody: Record<string, unknown> = {};

    globalThis.fetch = async (input, init) => {
      requestUrl = input instanceof Request ? input.url : String(input);
      requestHeaders = new Headers(init?.headers);
      requestBody = JSON.parse(String(init?.body));
      return new Response(JSON.stringify(catalogResponse()), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    try {
      const execute = createCatalogQueryExecutor(
        {
          storeDomain: SYNTHETIC_STORE_DOMAIN,
          mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
          privateStorefrontToken: SYNTHETIC_PRIVATE_TOKEN,
        },
        { useNextCache: false },
      );
      const result = await execute();
      assert.equal(mapCatalogResult(result).length, 9);
      assert.equal(new URL(requestUrl).pathname, "/api/2026-10/graphql.json");
      assert.equal(
        requestHeaders.get("shopify-storefront-private-token"),
        SYNTHETIC_PRIVATE_TOKEN,
      );
      assert.equal(
        requestHeaders.has("x-shopify-storefront-access-token"),
        false,
      );
      assert.deepEqual(requestBody.variables, {
        after: null,
        country: "US",
        first: 50,
        language: "EN",
        mediaFirst: 50,
        variantFirst: 50,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("sanitizes arbitrary transport error names", async () => {
    const originalFetch = globalThis.fetch;
    const sentinel = "synthetic-secret-sentinel";
    globalThis.fetch = async () => {
      const error = new Error("synthetic secret-bearing transport message");
      error.name = sentinel;
      throw error;
    };

    try {
      const execute = createCatalogQueryExecutor(
        {
          storeDomain: SYNTHETIC_STORE_DOMAIN,
          mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
          privateStorefrontToken: SYNTHETIC_PRIVATE_TOKEN,
        },
        { useNextCache: false },
      );
      await assert.rejects(execute, (error: unknown) => {
        assert.ok(error instanceof ShopifyCatalogError);
        assert.equal(error.message.includes(sentinel), false);
        assert.equal(error.message.includes(SYNTHETIC_PRIVATE_TOKEN), false);
        return true;
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("tells a cursor Shopify rejects apart from other failures", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      Response.json({ data: null, errors: [{ message: "Malformed cursor" }] });
    try {
      const execute = createSearchQueryExecutor(
        {
          storeDomain: SYNTHETIC_STORE_DOMAIN,
          mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
          privateStorefrontToken: SYNTHETIC_PRIVATE_TOKEN,
        },
        { useNextCache: false },
      );
      await assert.rejects(
        () => execute({ term: "shell", first: 12, endCursor: "bad" }),
        InvalidCursorError,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("throws GraphQL error payloads so a later execution can retry", async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return Response.json(
        calls === 1
          ? { errors: [{ message: "synthetic transient error" }] }
          : { data: catalogResponse().data },
      );
    };

    try {
      const execute = createCatalogQueryExecutor(
        {
          storeDomain: SYNTHETIC_STORE_DOMAIN,
          mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
          privateStorefrontToken: SYNTHETIC_PRIVATE_TOKEN,
        },
        { useNextCache: false },
      );
      await assert.rejects(execute, ShopifyCatalogError);
      const recovered = await execute();
      assert.equal(calls, 2);
      assert.equal(mapCatalogResult(recovered).length, 9);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("fails closed on a malformed GraphQL errors container", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      Response.json({
        data: catalogResponse().data,
        errors: { message: "synthetic malformed errors container" },
      });

    try {
      const execute = createCatalogQueryExecutor(
        {
          storeDomain: SYNTHETIC_STORE_DOMAIN,
          mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
          privateStorefrontToken: SYNTHETIC_PRIVATE_TOKEN,
        },
        { useNextCache: false },
      );
      await assert.rejects(execute, ShopifyCatalogError);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("validates normalization before a response becomes cacheable", async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return Response.json({
        data:
          calls === 1
            ? {
                products: {
                  nodes: [{ handle: "broken" }],
                  pageInfo: { hasNextPage: false },
                },
              }
            : catalogResponse().data,
      });
    };

    try {
      const execute = createCatalogQueryExecutor(
        {
          storeDomain: SYNTHETIC_STORE_DOMAIN,
          mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
          privateStorefrontToken: SYNTHETIC_PRIVATE_TOKEN,
        },
        { useNextCache: false },
      );
      await assert.rejects(execute, ShopifyCatalogError);
      assert.equal(mapCatalogResult(await execute()).length, 9);
      assert.equal(calls, 2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

/* -------------------------------------------------------------------------- */
/* 4–7: the live-shaped fixture maps to the normalized contract               */
/* -------------------------------------------------------------------------- */

describe("catalog mapping", () => {
  it("maps the nine-product fixture to the normalized contract", () => {
    const products = mapped();
    assert.equal(products.length, 9);

    const shell = products[0];
    assert.ok(shell !== undefined);
    assert.equal(shell.handle, "weatherline-shell");
    assert.equal(shell.title, "Weatherline Shell");
    assert.deepEqual(shell.price, { amount: 248, currencyCode: "USD" });
    assert.equal(shell.category, "Outerwear");
    /* Tags verbatim, minus the seed marker and ops bookkeeping. */
    assert.deepEqual(
      [...shell.activities],
      [
        "alpine",
        "breathable",
        "field-system",
        "hiking",
        "layering",
        "outerwear",
        "shell-jacket",
        "technical-outdoor",
        "waterproof",
        "windproof",
      ],
    );
    /* Related products are the store's other items of the same type. */
    assert.deepEqual(
      [...shell.relatedHandles],
      ["traverse-grid-fleece", "drift-insulated-vest"],
    );
    assert.ok(shell.subtitle.length > 0);
    assert.ok(shell.description.includes("three-layer shell"));
    assert.ok(shell.description.includes("days on foot. The Weatherline"));

    // description paragraphs first, then forward.materials
    assert.equal(shell.detailParagraphs.length, 3);
    assert.equal(shell.detailParagraphs[0]?.endsWith("days on foot."), true);
    assert.equal(
      shell.detailParagraphs[1]?.startsWith("The Weatherline Shell"),
      true,
    );
    assert.ok(
      shell.detailParagraphs.at(-1)?.startsWith("Recycled nylon face fabric"),
    );

    assert.deepEqual(
      [...shell.care],
      [
        "Machine wash cold with technical cleaner. Close all zippers. Tumble dry low to reactivate the water-repellent finish.",
      ],
    );

    assert.deepEqual(
      shell.specs.map((row) => row.label),
      ["Waterproofing", "Fit", "Recommended use"],
    );
    assert.equal(
      shell.specs[2]?.value,
      "hiking, fastpacking, wet-weather travel",
    );
  });

  it("preserves care list-item boundaries", () => {
    const products = mapped(
      catalogResponseWith("weatherline-shell", (product) => {
        product.care.value = JSON.stringify({
          type: "root",
          children: [
            {
              type: "list",
              listType: "unordered",
              children: [
                {
                  type: "list-item",
                  children: [{ type: "text", value: "Wash cold" }],
                },
                {
                  type: "list-item",
                  children: [{ type: "text", value: "Air dry" }],
                },
              ],
            },
          ],
        });
      }),
    );
    assert.deepEqual(products[0]?.care, ["Wash cold", "Air dry"]);
  });

  it("humanizes field-spec keys with stable unit labels", () => {
    const products = mapped();
    const pack = products.find(
      (product) => product.handle === "ridge-30-field-pack",
    );
    const shoe = products.find(
      (product) => product.handle === "talus-trail-shoe",
    );
    assert.equal(pack?.specs[0]?.label, "Volume (L)");
    assert.equal(pack?.specs[0]?.value, "30");
    assert.equal(shoe?.specs[0]?.label, "Drop (mm)");
    assert.equal(shoe?.specs[0]?.value, "6");
  });

  it("formats one-level structured field specs without losing labels", () => {
    const response = catalogResponseWith("weatherline-shell", (product) => {
      const specs = JSON.parse(product.fieldSpecs.value);
      specs.pockets = { zippered_hand: 2, internal_drop: 1 };
      product.fieldSpecs.value = JSON.stringify(specs);
    });
    const shell = mapped(response).find(
      (product) => product.handle === "weatherline-shell",
    );
    assert.deepEqual(
      shell?.specs.find((row) => row.label === "Pockets"),
      {
        label: "Pockets",
        value: "Zippered hand: 2; Internal drop: 1",
      },
    );
  });

  it("removes Color from options and turns it into colorways", () => {
    for (const product of mapped()) {
      assert.ok(
        product.options.every((option) => option.name !== "Color"),
        `${product.handle} still exposes a Color option`,
      );
      assert.ok(product.colorways.length > 0);
      for (const colorway of product.colorways) {
        assert.ok(colorway.name.length > 0);
        /* Null whenever the store published no native swatch, which is the
         * common case; the selector then renders the colorway image. */
        if (colorway.swatchColor !== null) {
          assert.match(colorway.swatchColor, /^#[0-9a-f]{6}$/i);
        }
      }
    }
  });

  it("derives colorway ids from the Color values the store published", () => {
    const products = mapped();
    assert.deepEqual(
      products.map((product) => product.colorways.map((entry) => entry.id)),
      [
        ["charcoal-moss", "claystone-charcoal"],
        ["moss-charcoal", "claystone-bone"],
        ["charcoal-signal", "dune-moss"],
        ["charcoal-moss-tan", "dune-charcoal"],
        ["moss-charcoal", "claystone-dune"],
        ["charcoal-signal", "dune-moss"],
        ["charcoal-moss-gum", "limestone-clay-moss"],
        ["charcoal-gum", "limestone-moss"],
        ["charcoal-moss", "dune-claystone"],
      ],
    );
    assert.deepEqual(
      products[0]?.colorways.map((entry) => entry.name),
      ["Charcoal / Moss", "Claystone / Charcoal"],
    );
  });

  it("accepts a complete media map keyed by approved colorway ids", () => {
    const response = catalogResponseWith("traverse-grid-fleece", (product) => {
      const map = JSON.parse(product.colorwayMediaMap.value);
      product.colorwayMediaMap.value = JSON.stringify({
        "moss-charcoal": map["Moss / Charcoal"],
        "claystone-bone": map["Claystone / Bone"],
      });
    });
    const fleece = mapped(response).find(
      (product) => product.handle === "traverse-grid-fleece",
    );
    assert.deepEqual(
      fleece?.colorways.map(({ id, name }) => ({ id, name })),
      [
        { id: "moss-charcoal", name: "Moss / Charcoal" },
        { id: "claystone-bone", name: "Claystone / Bone" },
      ],
    );
  });

  it("preserves non-Color option order and exact live size labels", () => {
    const products = mapped();
    assert.deepEqual(products[0]?.options, [
      { name: "Size", values: ["XS", "S", "M", "L", "XL"] },
    ]);
    assert.deepEqual(products[1]?.options, [
      { name: "Size", values: ["XS", "S", "M", "L", "XL"] },
    ]);
    assert.deepEqual(products[2]?.options, products[1]?.options);
    assert.deepEqual(products[3]?.options, []);
    assert.deepEqual(products[4]?.options, []);
    assert.deepEqual(products[5]?.options, []);
    assert.deepEqual(products[6]?.options, [
      {
        name: "Size",
        values: ["US 7", "US 8", "US 9", "US 10", "US 11", "US 12", "US 13"],
      },
    ]);
    assert.deepEqual(products[7]?.options, products[6]?.options);
    assert.deepEqual(products[8]?.options, products[6]?.options);
  });

  it("resolves the four media roles from the metafield id order", () => {
    const shell = mapped()[0];
    const ids = syntheticMediaIds("weatherline-shell", "Charcoal / Moss");
    const images = shell?.colorways[0]?.images;
    assert.ok(images !== undefined);

    // Node order in the fixture is reversed; role order must follow the map.
    assert.ok(
      images.primary.src.endsWith("-weatherline-charcoal-primary.webp"),
    );
    assert.ok(
      images.alternate.src.endsWith("-weatherline-charcoal-alternate.webp"),
    );
    assert.ok(images.detail.src.endsWith("-weatherline-charcoal-detail.webp"));
    assert.ok(
      images.context.src.endsWith("-weatherline-charcoal-context.webp"),
    );
    assert.equal(ids.length, 4);

    for (const image of Object.values(images)) {
      assert.ok(isShopifyProductImageUrl(image.src));
      assert.ok(image.alt.trim().length > 0);
      assert.ok(Number.isInteger(image.width) && image.width > 0);
      assert.ok(Number.isInteger(image.height) && image.height > 0);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* 8–11: adversarial mapping boundaries                                       */
/* -------------------------------------------------------------------------- */

describe("catalog mapping failures", () => {
  it("keeps the Shopify product GID and rejects anything else", async () => {
    const shell = mapped().find(({ handle }) => handle === "weatherline-shell");
    assert.match(shell?.id ?? "", /^gid:\/\/shopify\/Product\/\d+$/);

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.id = "weatherline-shell";
      }),
      "Product GID",
    );
  });

  it("rejects a colorway map entry with the wrong number of media ids", async () => {
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        const map = JSON.parse(product.colorwayMediaMap.value);
        map["Charcoal / Moss"] = map["Charcoal / Moss"].slice(0, 3);
        product.colorwayMediaMap.value = JSON.stringify(map);
      }),
      "exactly 4 media ids",
    );

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        const map = JSON.parse(product.colorwayMediaMap.value);
        map["Charcoal / Moss"] = [
          ...map["Charcoal / Moss"],
          map["Claystone / Charcoal"][0],
        ];
        product.colorwayMediaMap.value = JSON.stringify(map);
      }),
      "exactly 4 media ids",
    );
  });

  it("rejects duplicate media ids across roles or colorways", async () => {
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        const map = JSON.parse(product.colorwayMediaMap.value);
        const ids = map["Charcoal / Moss"];
        map["Charcoal / Moss"] = [ids[0], ids[0], ids[2], ids[3]];
        product.colorwayMediaMap.value = JSON.stringify(map);
      }),
      "reuses media id",
    );

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        const map = JSON.parse(product.colorwayMediaMap.value);
        map["Claystone / Charcoal"] = map["Charcoal / Moss"];
        product.colorwayMediaMap.value = JSON.stringify(map);
      }),
      "reuses media id",
    );
  });

  it("rejects unknown media ids and ids that resolve to non-image media", async () => {
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        const map = JSON.parse(product.colorwayMediaMap.value);
        map["Charcoal / Moss"][2] = "gid://shopify/MediaImage/999999";
        product.colorwayMediaMap.value = JSON.stringify(map);
      }),
      "unknown or non-image media id",
    );

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        const video = product.media.nodes.find(
          (node: { __typename: string }) => node.__typename === "Video",
        );
        const map = JSON.parse(product.colorwayMediaMap.value);
        map["Charcoal / Moss"][1] = video.id;
        product.colorwayMediaMap.value = JSON.stringify(map);
      }),
      "unknown or non-image media id",
    );
  });

  it("rejects an unreferenced MediaImage node", async () => {
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        const source = product.media.nodes.find(
          (node: { __typename: string }) => node.__typename === "MediaImage",
        );
        const extra = structuredClone(source);
        extra.id = "gid://shopify/MediaImage/999998";
        extra.image.url =
          "https://cdn.shopify.com/s/files/1/0978/4757/4828/files/synthetic-extra.webp";
        product.media.nodes.push(extra);
      }),
      "unreferenced MediaImage",
    );
  });

  it("rejects incomplete, unknown, or mixed colorway-media key sets", async () => {
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        const map = JSON.parse(product.colorwayMediaMap.value);
        delete map["Claystone / Charcoal"];
        product.colorwayMediaMap.value = JSON.stringify(map);
      }),
      "must cover every Color value",
    );

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        const map = JSON.parse(product.colorwayMediaMap.value);
        map["Fictional / Colour"] = map["Charcoal / Moss"];
        product.colorwayMediaMap.value = JSON.stringify(map);
      }),
      "must cover every Color value",
    );

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        const map = JSON.parse(product.colorwayMediaMap.value);
        product.colorwayMediaMap.value = JSON.stringify({
          charcoal: map["Charcoal / Moss"],
          "Claystone / Charcoal": map["Claystone / Charcoal"],
        });
      }),
      "must cover every Color value",
    );
  });

  it("accepts any Color value the store publishes", async () => {
    /* There is no approved colour list any more: rename a colourway in
     * Shopify and it ships, as long as its media map keeps up. */
    const products = mapCatalogResult(
      catalogResponseWith("weatherline-shell", (product) => {
        product.options[0].optionValues[1].name = "Ember / Slate";
        const map = JSON.parse(product.colorwayMediaMap.value);
        map["Ember / Slate"] = map["Claystone / Charcoal"];
        delete map["Claystone / Charcoal"];
        product.colorwayMediaMap.value = JSON.stringify(map);
        for (const variant of product.variants.nodes) {
          if (variant.selectedOptions[0].value === "Claystone / Charcoal") {
            variant.selectedOptions[0].value = "Ember / Slate";
          }
        }
      }),
    );
    const shell = products.find(
      (product) => product.handle === "weatherline-shell",
    );
    assert.deepEqual(
      shell?.colorways.map((colorway) => [colorway.id, colorway.name]),
      [
        ["charcoal-moss", "Charcoal / Moss"],
        ["ember-slate", "Ember / Slate"],
      ],
    );
  });

  it("rejects a Color value the media map does not cover", async () => {
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.options[0].optionValues[1].name = "Ember / Slate";
        for (const variant of product.variants.nodes) {
          if (variant.selectedOptions[0].value === "Claystone / Charcoal") {
            variant.selectedOptions[0].value = "Ember / Slate";
          }
        }
      }),
      "must cover every Color value",
    );
  });

  it("rejects a repeated Color value on one product", async () => {
    await assertRejectsCatalog(
      catalogResponseWith("ridge-30-field-pack", (product) => {
        product.options[0].optionValues[1].name = "Charcoal / Moss / Tan";
        product.options[0].optionValues[0].name = "Charcoal / Moss / Tan";
      }),
      "duplicate values",
    );
  });

  it("resolves Color labels by own key only", () => {
    /* A store may legitimately name a colour "constructor". The media map is
     * a Map, so such a label must resolve to its own entry and never to a
     * prototype member. */
    for (const label of ["constructor", "toString", "__proto__"]) {
      const products = mapCatalogResult(
        catalogResponseWith("weatherline-shell", (product) => {
          product.options[0].optionValues[1].name = label;
          const map = JSON.parse(product.colorwayMediaMap.value);
          /* Plain assignment of "__proto__" hits the prototype setter and
           * never becomes an own key, so define it explicitly. */
          Object.defineProperty(map, label, {
            value: map["Claystone / Charcoal"],
            configurable: true,
            enumerable: true,
            writable: true,
          });
          delete map["Claystone / Charcoal"];
          product.colorwayMediaMap.value = JSON.stringify(map);
          for (const variant of product.variants.nodes) {
            if (variant.selectedOptions[0].value === "Claystone / Charcoal") {
              variant.selectedOptions[0].value = label;
            }
          }
        }),
      );
      const shell = products.find(
        (product) => product.handle === "weatherline-shell",
      );
      assert.equal(shell?.colorways[1]?.name, label);
      assert.ok((shell?.colorways[1]?.images.primary.src.length ?? 0) > 0);
    }
  });

  it("rejects empty, nested-list, or overly deep structured field specs", async () => {
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.fieldSpecs.value = JSON.stringify({ pockets: {} });
      }),
      "is an empty object",
    );
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.fieldSpecs.value = JSON.stringify({ layers: [["shell"]] });
      }),
      "is not a supported field-spec value",
    );
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.fieldSpecs.value = JSON.stringify({
          pockets: { hand: { zippered: 2 } },
        });
      }),
      "nested more than one object level",
    );
  });

  it("rejects invalid metafield JSON, rich text, and metafield types", async () => {
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.colorwayMediaMap.value = "{not json";
      }),
      "not valid JSON",
    );

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.fieldSpecs.value = "[]";
      }),
      "is not an object",
    );

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.care.value = JSON.stringify({
          type: "root",
          children: [{ type: "mystery-node", children: [] }],
        });
      }),
      "unsupported rich-text node type",
    );

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.care.value = JSON.stringify({ type: "paragraph" });
      }),
      "not a rich-text root node",
    );

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.materials.type = "single_line_text_field";
      }),
      'must be a "multi_line_text_field" metafield',
    );

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.highlights.value = "[]";
      }),
      "is empty",
    );
  });

  it("rejects media without dimensions or a usable URL", async () => {
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.media.nodes[0].image.width = 0;
      }),
      "not a positive integer",
    );

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.media.nodes[0].image.height = null;
      }),
      "not a positive integer",
    );

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.media.nodes[0].image.url = "https://images.example.com/a.webp";
      }),
      "not a Shopify CDN media URL",
    );

    for (const url of [
      "https://cdn.shopify.com:8443/s/files/1/0978/4757/4828/files/a.webp",
      "https://cdn.example.com/s/files/1/0978/4757/4828/files/a.webp",
      "https://shop.example.com/cdn/shop/files/a.webp",
      "https://cdn.shopify.com/other/files/a.webp",
      "https://user:password@cdn.shopify.com/s/files/1/0978/4757/4828/files/a.webp",
      // Resolves outside /s/files/; a `..` that stays inside it is another shop's file, which is allowed
      "https://cdn.shopify.com/s/files/%2e%2e/%2e%2e/foreign.webp",
      "https://cdn.shopify.com/s/files/1/0978/4757/4828/files/%252e%252e/foreign.webp",
    ]) {
      await assertRejectsCatalog(
        catalogResponseWith("weatherline-shell", (product) => {
          product.media.nodes[0].image.url = url;
        }),
        "not a Shopify CDN media URL",
      );
    }
  });

  it("allows any shop's Shopify CDN images", () => {
    for (const url of [
      "https://cdn.shopify.com/s/files/1/0978/4757/4828/collections/hero.webp?v=1",
      "https://cdn.shopify.com/s/files/1/0612/3456/7890/files/a.webp",
      "https://cdn.shopify.com/s/files/9/9999/9999/9999/collections/hero.webp",
    ]) {
      assert.ok(isShopifyProductImageUrl(url), url);
    }
  });

  it("rejects invalid money and a product priced in mixed currencies", async () => {
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.variants.nodes[1].price.currencyCode = "EUR";
        product.variants.nodes[1].compareAtPrice = null;
      }),
      "more than one currency",
    );
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.variants.nodes[0].price.currencyCode = "euro";
      }),
      "ISO 4217",
    );

    for (const amount of ["", "not-a-number", "-12.00", null]) {
      await assertRejectsCatalog(
        catalogResponseWith("weatherline-shell", (product) => {
          product.variants.nodes[0].price.amount = amount;
        }),
      );
    }
  });

  it("uses the minimum variant price", () => {
    const products = mapCatalogResult(
      catalogResponseWith("weatherline-shell", (product) => {
        product.variants.nodes[3].price.amount = "199.5";
      }),
    );
    assert.equal(products[0]?.price.amount, 199.5);
  });

  it("maps exact Shopify merchandise identities beneath each product", () => {
    const products = mapped();
    const weatherline = products[0];
    assert.equal(weatherline?.variants.length, 10);
    assert.deepEqual(weatherline?.variants[0], {
      id: "gid://shopify/ProductVariant/1000",
      colorwayId: "charcoal-moss",
      selectedOptions: [{ name: "Size", value: "XS" }],
      price: { amount: 248, currencyCode: "USD" },
      compareAtPrice: { amount: 248, currencyCode: "USD" },
      availableForSale: true,
    });
    assert.equal(
      new Set(weatherline?.variants.map((variant) => variant.id)).size,
      weatherline?.variants.length,
    );
  });

  it("takes whatever option matrix the store publishes", () => {
    /* Option values and variant order are the merchant's. A store that drops
     * a size, adds one, or reorders its colours must keep working. */
    const trimmed = mapCatalogResult(
      catalogResponseWith("weatherline-shell", (product) => {
        const size = product.options[1];
        assert.equal(size?.name, "Size");
        const dropped = size.optionValues.pop();
        product.variants.nodes = product.variants.nodes.filter(
          (variant: { selectedOptions: { value: string }[] }) =>
            variant.selectedOptions[1]?.value !== dropped.name,
        );
      }),
    );
    const shell = trimmed.find(
      (product) => product.handle === "weatherline-shell",
    );
    assert.deepEqual(shell?.options[0]?.values, ["XS", "S", "M", "L"]);
    assert.equal(shell?.variants.length, 8);

    const reordered = mapCatalogResult(
      catalogResponseWith("weatherline-shell", (product) => {
        product.options[0].optionValues.reverse();
        product.variants.nodes.reverse();
      }),
    );
    assert.deepEqual(
      reordered
        .find((product) => product.handle === "weatherline-shell")
        ?.colorways.map((colorway) => colorway.id),
      ["claystone-charcoal", "charcoal-moss"],
    );
  });

  it("still rejects a variant naming an option value the product lacks", async () => {
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.variants.nodes[0].selectedOptions[1].value = "XXL";
      }),
      "unknown Size value",
    );
  });

  it("rejects duplicate merchandise IDs", async () => {
    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.variants.nodes[1].id = product.variants.nodes[0].id;
      }),
      "duplicate merchandise",
    );
  });

  it("maps a plain Default Title product with no Forward metafields", () => {
    const response = catalogResponse();
    response.data.products.nodes.push(plainProductNode("plain-tote"));
    const product = mapped(response).find(
      (entry) => entry.handle === "plain-tote",
    );
    assert.ok(product !== undefined);
    assert.equal(product.hasColorOption, false);
    assert.deepEqual(product.options, []);
    assert.equal(product.colorways.length, 1);
    assert.equal(product.colorways[0]?.id, "default");
    assert.deepEqual(product.variants[0]?.selectedOptions, []);
    assert.equal(product.variants[0]?.colorwayId, "default");
    assert.equal(product.variants[0]?.id, "gid://shopify/ProductVariant/7000");
    assert.equal(product.subtitle, "");
    assert.equal(product.category, "");
    assert.deepEqual(product.specs, []);
    assert.deepEqual(product.care, []);
    assert.deepEqual(product.detailParagraphs, []);
    const images = product.colorways[0]?.images;
    assert.equal(images?.primary.alt, "Plain Tote");
    assert.match(images?.primary.src ?? "", /plain-tote-1/);
    assert.match(images?.alternate.src ?? "", /plain-tote-2/);
  });

  it("maps a Size-only product without a Color option", () => {
    const response = catalogResponse();
    response.data.products.nodes.push(
      plainProductNode("plain-tote", ["S", "M"]),
    );
    const product = mapped(response).find(
      (entry) => entry.handle === "plain-tote",
    );
    assert.ok(product !== undefined);
    assert.equal(product.hasColorOption, false);
    assert.deepEqual(product.options, [{ name: "Size", values: ["S", "M"] }]);
    assert.deepEqual(product.variants[1]?.selectedOptions, [
      { name: "Size", value: "M" },
    ]);
  });

  it("still rejects a plain product with a malformed variant id", async () => {
    const response = catalogResponse();
    const node = plainProductNode("plain-tote");
    response.data.products.nodes.push({
      ...node,
      variants: {
        ...node.variants,
        nodes: node.variants.nodes.map((variant) => ({
          ...variant,
          id: "gid://shopify/Product/7000",
        })),
      },
    });
    await assertRejectsCatalog(response, "not a Shopify ProductVariant GID");
  });

  it("maps an untagged product", () => {
    const product = mapped(
      catalogResponseWith("weatherline-shell", (entry) => {
        entry.tags = [];
      }),
    ).find((entry) => entry.handle === "weatherline-shell");
    assert.deepEqual(product?.activities, []);
  });

  it("maps a product with no images onto the placeholder", () => {
    const response = catalogResponse();
    response.data.products.nodes.push(imagelessProductNode("plain-tote"));
    const product = mapped(response).find(
      (entry) => entry.handle === "plain-tote",
    );
    const images = product?.colorways[0]?.images;
    assert.deepEqual(images?.primary, {
      ...PRODUCT_PLACEHOLDER_IMAGE,
      alt: "Plain Tote",
    });
    assert.deepEqual(images?.context, images?.primary);
  });

  it("ships whatever products the store returns", async () => {
    /* No approved-handle list: a product renamed or added in Shopify must
     * appear, and a store with fewer products is a smaller store, not a
     * failure. */
    const renamed = mapCatalogResult(
      catalogResponseWith("weatherline-shell", (product) => {
        product.handle = "surprise-product";
      }),
    );
    assert.ok(renamed.some((product) => product.handle === "surprise-product"));

    const withoutShoe = catalogResponse();
    withoutShoe.data.products.nodes = withoutShoe.data.products.nodes.filter(
      (node) => node.handle !== "talus-trail-shoe",
    );
    const remaining = mapCatalogResult(withoutShoe);
    assert.equal(remaining.length, 8);
    assert.ok(
      remaining.every((product) => product.handle !== "talus-trail-shoe"),
    );
  });

  it("still rejects a duplicate product handle", async () => {
    const duplicated = catalogResponse();
    const first = duplicated.data.products.nodes[0];
    assert.ok(first !== undefined);
    duplicated.data.products.nodes.push(structuredClone(first));
    await assertRejectsCatalog(duplicated, "duplicate product handle");
  });

  it("fails on GraphQL errors and on truncated bounded pages", async () => {
    assert.throws(
      () =>
        mapCatalogResult({
          data: catalogResponse().data,
          errors: [{ message: "field failed" }],
        }),
      ShopifyCatalogError,
    );

    /* A next page must say where it starts. */
    const truncatedCatalog = catalogResponse();
    truncatedCatalog.data.products.pageInfo.hasNextPage = true;
    await assertRejectsCatalog(truncatedCatalog, "endCursor");

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.variants.pageInfo.hasNextPage = true;
      }),
      "more variants",
    );

    await assertRejectsCatalog(
      catalogResponseWith("weatherline-shell", (product) => {
        product.media.pageInfo.hasNextPage = true;
      }),
      "more media",
    );
  });

  it("rejects a null data payload rather than serving nothing", () => {
    assert.throws(() => mapCatalogResult({ data: null }), ShopifyCatalogError);
    assert.throws(() => mapCatalogResult({}), ShopifyCatalogError);
  });
});

/* -------------------------------------------------------------------------- */
/* 12–15: data-source behavior                                                */
/* -------------------------------------------------------------------------- */

describe("ShopifyCatalogDataSource", () => {
  it("reads every page of a catalog larger than one page", async () => {
    const full = catalogResponse();
    const cursors: (string | null | undefined)[] = [];
    const source = new ShopifyCatalogDataSource({
      ...UNREAD_EXECUTORS,
      execute: async (after) => {
        cursors.push(after);
        const page = catalogResponse();
        const split = after === null ? [0, 4] : [4, undefined];
        page.data.products.nodes = full.data.products.nodes.slice(...split);
        page.data.products.pageInfo =
          after === null
            ? { hasNextPage: true, endCursor: "cursor-1" }
            : { hasNextPage: false, endCursor: null };
        return page;
      },
      executeNavigation: async () => navigationResponse(),
      storeDomain: SYNTHETIC_STORE_DOMAIN,
      mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
    });

    const products = await source.listProducts();
    assert.deepEqual(cursors, [null, "cursor-1"]);
    assert.deepEqual(
      products.map((product) => product.handle),
      full.data.products.nodes.map((node) => node.handle),
    );
    /* Related products span pages: the rule runs over the whole catalog. */
    assert.deepEqual(
      products.find((product) => product.handle === "weatherline-shell")
        ?.relatedHandles,
      mapCatalogResult(full).find(
        (product) => product.handle === "weatherline-shell",
      )?.relatedHandles,
    );
  });

  it("reads a product by handle without the catalog", async () => {
    const response = catalogResponse();
    const source = new ShopifyCatalogDataSource({
      ...UNREAD_EXECUTORS,
      execute: async () => {
        throw new Error("a product page must not read the whole catalog");
      },
      executeProduct: productExecutorFor(response),
      executeNavigation: async () => navigationResponse(),
      storeDomain: SYNTHETIC_STORE_DOMAIN,
      mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
    });

    const shell = await source.getProduct("weatherline-shell");
    assert.equal(shell?.handle, "weatherline-shell");
    assert.deepEqual(
      shell?.relatedHandles,
      mapCatalogResult(response).find(
        (product) => product.handle === "weatherline-shell",
      )?.relatedHandles,
    );
    assert.equal(await source.getProduct("does-not-exist"), null);
  });

  it("quotes a product type into Shopify search syntax", () => {
    assert.equal(
      relatedProductsQuery('Shell "Pro" \\ X'),
      'product_type:"Shell \\"Pro\\" \\\\ X"',
    );
  });

  it("reads an untagged product by handle, and a missing one as null", () => {
    const node = plainProductNode("plain-tote");
    assert.equal(
      mapProductResult({ data: { product: node } })?.handle,
      "plain-tote",
    );
    assert.equal(mapProductResult({ data: { product: null } }), null);
  });

  it("returns null for unknown product handles", async () => {
    const source = shopifySource();
    assert.equal(await source.getProduct("does-not-exist"), null);
    assert.equal(await source.getProduct(""), null);
    assert.notEqual(await source.getProduct("weatherline-shell"), null);
  });

  it("keeps the order the store returned", async () => {
    /* Ordering is the merchant's, expressed through the sort the route asked
     * for. The adapter no longer re-sorts into a theme-declared sequence. */
    const response = catalogResponse();
    const forward = (await shopifySource(response).listProducts()).map(
      (product) => product.handle,
    );
    const reversedResponse = catalogResponse();
    reversedResponse.data.products.nodes.reverse();
    const reversed = (await shopifySource(reversedResponse).listProducts()).map(
      (product) => product.handle,
    );

    assert.deepEqual(reversed, [...forward].reverse());
  });

  it("maps canonical Shopify collections with local presentation", async () => {
    const source = shopifySource();
    const collections = await source.listCollections();
    assert.deepEqual(
      collections.map((collection) => collection.handle),
      ["forward", "outerwear", "packs", "footwear"],
    );
    for (const collection of collections) {
      /* Live collections carry the store's own image; a store that set none
       * yields null and the hero renders without it. */
      if (collection.heroImage !== null) {
        assert.ok(collection.heroImage.src.length > 0);
      }
      const products = await source.getCollectionProducts(collection.handle);
      assert.deepEqual(
        products?.map((product) => product.handle),
        [...collection.productHandles],
      );
    }
    assert.equal(await source.getCollectionProducts("frontpage"), null);
    assert.equal((await source.getCollection("forward"))?.title, "Forward");
  });

  it("searches in Shopify, one page at a time, with the store's own count", async () => {
    const reads: unknown[] = [];
    const nodes = catalogResponse().data.products.nodes.slice(0, 2);
    const source = new ShopifyCatalogDataSource({
      ...UNREAD_EXECUTORS,
      execute: async () => {
        throw new Error("search must not read the whole catalog");
      },
      executeNavigation: async () => navigationResponse(),
      executeSearch: async (variables) => {
        reads.push(variables);
        return {
          data: {
            search: {
              totalCount: 31,
              pageInfo: {
                hasNextPage: true,
                hasPreviousPage: false,
                startCursor: "a",
                endCursor: "z",
              },
              nodes,
            },
          },
        };
      },
      storeDomain: SYNTHETIC_STORE_DOMAIN,
      mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
    });

    /* An empty term asks Shopify nothing. */
    assert.equal((await source.searchProducts("   ")).totalCount, 0);
    assert.deepEqual(reads, []);

    const page = await source.searchProducts(" shell ");
    assert.equal(page.totalCount, 31);
    assert.equal(page.products.length, 2);
    assert.equal(page.pageInfo.endCursor, "z");
    await source.searchProducts("shell", { before: "a" });
    assert.deepEqual(reads, [
      { term: "shell", first: 12, endCursor: undefined },
      { term: "shell", last: 12, startCursor: "a" },
    ]);
  });

  it("reads the first page when the URL's cursor is not Shopify's", async () => {
    const cursors: unknown[] = [];
    const source = new ShopifyCatalogDataSource({
      ...UNREAD_EXECUTORS,
      execute: async () => catalogResponse(),
      executeNavigation: async () => navigationResponse(),
      executeSearch: async ({ endCursor }) => {
        cursors.push(endCursor);
        if (endCursor !== undefined) {
          throw new InvalidCursorError("invalid cursor");
        }
        return {
          data: {
            search: {
              totalCount: 0,
              pageInfo: {
                hasNextPage: false,
                hasPreviousPage: false,
                startCursor: null,
                endCursor: null,
              },
              nodes: [],
            },
          },
        };
      },
      storeDomain: SYNTHETIC_STORE_DOMAIN,
      mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
    });
    await source.searchProducts("shell", { after: "bad" });
    assert.deepEqual(cursors, ["bad", undefined]);
  });

  it("reads content only from the store", async () => {
    const source = shopifySource();
    /* Content is always a live read: nothing falls back to fixtures. */
    await assert.rejects(() => source.listArticles());
    await assert.rejects(() => source.listPages());
    await assert.rejects(() => source.listPolicies());
  });

  it("fails closed instead of falling back to fixtures", async () => {
    const failing = new ShopifyCatalogDataSource({
      ...UNREAD_EXECUTORS,
      execute: async () => {
        throw new ShopifyCatalogError("Storefront API catalog request failed.");
      },
      executeProduct: async () => {
        throw new ShopifyCatalogError("Storefront API product request failed.");
      },
      executeNavigation: async () => navigationResponse(),
      storeDomain: SYNTHETIC_STORE_DOMAIN,
      mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
    });
    await assert.rejects(() => failing.listProducts(), ShopifyCatalogError);
    await assert.rejects(
      () => failing.getProduct("weatherline-shell"),
      ShopifyCatalogError,
    );
    await assert.rejects(
      () => failing.getCollectionProducts("outerwear"),
      ShopifyCatalogError,
    );
  });
});

/* -------------------------------------------------------------------------- */
/* Bounded catalog caching                                                    */
/* -------------------------------------------------------------------------- */

describe("catalog revalidation window", () => {
  it("reuses one catalog read inside the window and refetches after it", async () => {
    let calls = 0;
    let clock = 0;
    const source = new ShopifyCatalogDataSource({
      ...UNREAD_EXECUTORS,
      execute: async () => {
        calls += 1;
        return catalogResponse();
      },
      executeNavigation: async () => navigationResponse(),
      storeDomain: SYNTHETIC_STORE_DOMAIN,
      mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
      ttlMs: CATALOG_REVALIDATE_SECONDS * 1000,
      now: () => clock,
    });

    await source.listProducts();
    await source.listProducts();
    assert.equal(calls, 1);

    clock += CATALOG_REVALIDATE_SECONDS * 1000 - 1;
    await source.listProducts();
    assert.equal(calls, 1);

    clock += 1;
    await source.listProducts();
    assert.equal(calls, 2);
  });

  it("deduplicates concurrent catalog reads", async () => {
    let calls = 0;
    const source = new ShopifyCatalogDataSource({
      ...UNREAD_EXECUTORS,
      execute: async () => {
        calls += 1;
        return catalogResponse();
      },
      executeNavigation: async () => navigationResponse(),
      storeDomain: SYNTHETIC_STORE_DOMAIN,
      mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
    });
    await Promise.all([
      source.listProducts(),
      source.listProducts(),
      source.getCollectionProducts("outerwear"),
    ]);
    assert.equal(calls, 1);
  });

  it("lets the Next-cached executor own production reuse", async () => {
    let calls = 0;
    const source = new ShopifyCatalogDataSource({
      ...UNREAD_EXECUTORS,
      execute: async () => {
        calls += 1;
        return catalogResponse();
      },
      executeNavigation: async () => navigationResponse(),
      storeDomain: SYNTHETIC_STORE_DOMAIN,
      mainMenuHandle: DEFAULT_MAIN_MENU_HANDLE,
      useProcessCache: false,
    });
    await source.listProducts();
    await source.listProducts();
    assert.equal(calls, 2);
  });

  /* Under Cache Components a route has no revalidate window: catalog
   * freshness is the data layer's (`unstable_cache` on
   * `CATALOG_REVALIDATE_SECONDS`), and a route that blocks says so with
   * `instant = false`. */
  it("keeps catalog freshness in the data layer and blocking routes explicit", async () => {
    for (const route of [
      "src/app/[mode]/[locale]/page.tsx",
      "src/app/[mode]/[locale]/shop/[collectionHandle]/page.tsx",
      "src/app/[mode]/[locale]/products/[productHandle]/page.tsx",
      "src/app/[mode]/[locale]/cart/page.tsx",
      "src/app/[mode]/[locale]/account/orders/[orderId]/page.tsx",
    ]) {
      const source = await readFile(path.join(process.cwd(), route), "utf8");
      assert.doesNotMatch(
        source,
        /export const (revalidate|dynamic|fetchCache|runtime)\b/,
        route,
      );
    }
    for (const route of [
      "src/app/[mode]/[locale]/cart/page.tsx",
      "src/app/[mode]/[locale]/account/orders/[orderId]/page.tsx",
    ]) {
      const source = await readFile(path.join(process.cwd(), route), "utf8");
      assert.match(source, /export const instant = false;/, route);
    }
    assert.equal(CATALOG_REVALIDATE_SECONDS, 3600);
  });
});

/* -------------------------------------------------------------------------- */
/* Contract guards                                                            */
/* -------------------------------------------------------------------------- */

describe("store-driven presentation", () => {
  /* What the profiles table used to assert, restated as rules over live data:
   * nothing here may depend on a theme-side list of approved products. */

  it("derives a unique, slug-shaped colorway id per Color value", async () => {
    for (const product of await shopifySource().listProducts()) {
      const ids = product.colorways.map((colorway) => colorway.id);
      assert.ok(ids.length > 0, `${product.handle} has no colorway`);
      assert.equal(
        new Set(ids).size,
        ids.length,
        `${product.handle} maps two Color values to one id`,
      );
      for (const id of ids) {
        assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, product.handle);
      }
    }
  });

  it("carries the store's product type and tags verbatim", async () => {
    for (const product of await shopifySource().listProducts()) {
      assert.ok(product.category.length > 0, `${product.handle} has no type`);
      assert.ok(product.activities.length > 0, `${product.handle} has no tags`);
      /* Infrastructure tags are the store's bookkeeping, never shopper copy. */
      for (const tag of product.activities) {
        assert.doesNotMatch(tag, /:/, `${product.handle} leaks an ops tag`);
      }
    }
  });

  it("takes a swatch only when the store published one", async () => {
    for (const product of await shopifySource().listProducts()) {
      for (const colorway of product.colorways) {
        if (colorway.swatchColor !== null) {
          assert.match(colorway.swatchColor, /^#[0-9a-f]{6}$/i);
        }
      }
    }
  });

  it("relates a product only to same-type products, never itself", async () => {
    const products = await shopifySource().listProducts();
    const byHandle = new Map(products.map((entry) => [entry.handle, entry]));
    for (const product of products) {
      for (const handle of product.relatedHandles) {
        assert.notEqual(handle, product.handle, "related to itself");
        assert.equal(byHandle.get(handle)?.category, product.category);
      }
    }
  });
});

describe("data boundary", () => {
  async function collectSourceFiles(root: string): Promise<string[]> {
    const entries = await readdir(path.join(process.cwd(), root), {
      withFileTypes: true,
    });
    const files: string[] = [];
    for (const entry of entries) {
      const relative = path.join(root, entry.name);
      if (entry.isDirectory()) {
        files.push(...(await collectSourceFiles(relative)));
      } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
        files.push(relative);
      }
    }
    return files;
  }

  const IMPORT_SPECIFIER_PATTERN = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;

  it("keeps test fixtures out of every runtime module", async () => {
    const files = await collectSourceFiles("src");
    assert.ok(files.length > 0);
    for (const file of files) {
      const source = await readFile(path.join(process.cwd(), file), "utf8");
      for (const match of source.matchAll(IMPORT_SPECIFIER_PATTERN)) {
        const specifier = match[1] ?? "";
        assert.ok(
          !specifier.includes("fixtures") && !specifier.includes("tests/"),
          `${file} imports test fixtures`,
        );
      }
    }
  });

  it("keeps Shopify internals out of pages and components", async () => {
    const files = [
      ...(await collectSourceFiles("src/app")),
      ...(await collectSourceFiles("src/components")),
    ];
    assert.ok(files.length > 0);
    for (const file of files) {
      const source = await readFile(path.join(process.cwd(), file), "utf8");
      for (const match of source.matchAll(IMPORT_SPECIFIER_PATTERN)) {
        const specifier = match[1] ?? "";
        assert.ok(
          !specifier.includes("storefront/shopify"),
          `${file} imports Shopify adapter internals`,
        );
        assert.ok(
          !specifier.startsWith("@shopify/hydrogen"),
          `${file} imports Shopify runtime code`,
        );
      }
    }
  });
});
