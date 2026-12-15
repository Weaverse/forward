import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { IMAGES_PLACEHOLDERS } from "@weaverse/hydrogen/next";
import { describe, it } from "vite-plus/test";

import { SECTION_SCHEMAS } from "../src/lib/weaverse/section-schemas.ts";

const SECTION_TYPES = SECTION_SCHEMAS.map((schema) => schema.type);

const CLIENT_REGISTRY = "src/lib/weaverse/components.ts";
const SERVER_REGISTRY = "src/lib/weaverse/server-components.ts";

async function read(file: string): Promise<string> {
  return await readFile(file, "utf8");
}

/** Schema module paths named by a registry file, in import order. */
function schemaImports(source: string): string[] {
  return [
    ...source.matchAll(/from "@\/((?:sections|components)\/[\w-]+\/[\w-]+)"/g),
  ].map((match) => match[1] as string);
}

describe("Weaverse registry split", () => {
  it("keeps the client registry free of server-only modules", async () => {
    const source = await read(CLIENT_REGISTRY);

    assert.equal(
      /^import "server-only";/m.test(source),
      false,
      "the client registry must not import server-only code",
    );
    assert.match(
      source,
      /^"use client";/,
      "the renderer is a Client Component, so its registry must be one too",
    );
  });

  it("keeps the server registry off the client component modules", async () => {
    const source = await read(SERVER_REGISTRY);

    assert.match(source, /import "server-only";/);
    assert.equal(
      source.includes('from "./components"'),
      false,
      "importing the client registry would drag every section into the server graph",
    );
    for (const module of schemaImports(source)) {
      assert.ok(
        module.endsWith("/schema") || module.endsWith("/loader"),
        `${module} must be a schema or loader module, never a component module`,
      );
    }
  });

  it("registers every schema in the client registry", async () => {
    /* The server registry is derived from SECTION_SCHEMAS and cannot drift.
     * The client registry still names its component modules one by one — a
     * static import is what puts them in the bundle — so it is the only side
     * that can fall behind. Read as source: the module is a Client Component
     * and importing it here would pull the whole component graph into a node
     * test. */
    const client = await read(CLIENT_REGISTRY);
    const clientEntries = [...client.matchAll(/entry\((\w+)\)/g)].length;

    assert.equal(
      clientEntries,
      SECTION_TYPES.length,
      "a component in the schema list is missing from the client registry",
    );
  });

  it("declares no empty settings group", () => {
    /* `createSchema` only warns on stderr for this, so a group left empty by
     * an edit ships a schema Builder rejects while every gate stays green.
     * Three sections reached that state during the container rework. */
    const empty = SECTION_SCHEMAS.flatMap((schema) =>
      (schema.settings ?? [])
        .filter((group) => (group.inputs ?? []).length === 0)
        .map((group) => `${schema.type} -> ${group.group}`),
    );

    assert.deepEqual(empty, []);
  });

  it("advertises no layout control a section cannot honour", async () => {
    /* Declaring `layoutInputs` puts width, spacing and padding in Studio, but
     * only `Section` reads them — everything else drops them in
     * `elementAttributes`. Six sections have shipped that way across two
     * rounds of this rework, each time invisible to every other gate because
     * the storefront still looks right. */
    const broken: string[] = [];
    for (const schema of SECTION_SCHEMAS) {
      const dir = `src/sections/${schema.type}`;
      const [component, source] = await Promise.all([
        read(`${dir}/index.tsx`).catch(() => null),
        read(`${dir}/schema.ts`).catch(() => null),
      ]);
      if (component === null || source === null) continue;
      if (
        source.includes("layoutInputs") &&
        !component.includes('from "@/components/section"')
      ) {
        broken.push(schema.type);
      }
    }

    assert.deepEqual(broken, []);
  });

  it("declares no duplicate component types", () => {
    assert.equal(
      new Set(SECTION_TYPES).size,
      SECTION_TYPES.length,
      "two components share one type; Builder would render the wrong one",
    );
  });
});

describe("section presets carry placeholder content only", () => {
  /* A section added in Studio starts from its preset, and a new project seeds
   * from presets too, so an image there ships to every store. Only Weaverse's
   * own placeholder art may appear: no theme file, no store's CDN, no stock
   * photo. */
  const PLACEHOLDERS = new Set<string>(Object.values(IMAGES_PLACEHOLDERS));
  const IMAGE_FILE = /\.(avif|gif|jpe?g|png|svg|webp)(\?|#|$)/i;
  const REMOTE = /^(https?:)?\/\//i;

  /** Every image-like string in a preset tree, with the path it sits at. */
  function imageStrings(value: unknown, at: string): [string, string][] {
    if (typeof value === "string") {
      return IMAGE_FILE.test(value) || REMOTE.test(value) ? [[at, value]] : [];
    }
    if (Array.isArray(value)) {
      return value.flatMap((entry, index) =>
        imageStrings(entry, `${at}[${index}]`),
      );
    }
    if (value !== null && typeof value === "object") {
      return Object.entries(value).flatMap(([key, entry]) =>
        imageStrings(entry, `${at}.${key}`),
      );
    }
    return [];
  }

  it("uses only IMAGES_PLACEHOLDERS for images in presets and defaults", () => {
    const offending = SECTION_SCHEMAS.flatMap((schema) => {
      const defaults = (schema.settings ?? []).flatMap((group) =>
        (group.inputs ?? []).map(
          (input) => [input.name, input.defaultValue] as const,
        ),
      );
      return [
        ...imageStrings(schema.presets, `${schema.type}.presets`),
        ...defaults.flatMap(([name, value]) =>
          imageStrings(value, `${schema.type}.${name ?? "?"}.defaultValue`),
        ),
      ]
        .filter(([, url]) => !PLACEHOLDERS.has(url))
        .map(([at, url]) => `${at} = ${url}`);
    });

    assert.deepEqual(offending, []);
  });

  /** Every `{ url }` object in a preset tree: Builder's image shape. */
  function imageObjects(value: unknown): Record<string, unknown>[] {
    if (Array.isArray(value)) {
      return value.flatMap(imageObjects);
    }
    if (value !== null && typeof value === "object") {
      const entries = Object.values(value).flatMap(imageObjects);
      return "url" in value
        ? [value as Record<string, unknown>, ...entries]
        : entries;
    }
    return [];
  }

  it("gives every preset image a size the theme can render", () => {
    /* `weaverseImage` drops an image without intrinsic dimensions, so a
     * preset image without them would silently render nothing. */
    const unsized = SECTION_SCHEMAS.flatMap((schema) =>
      imageObjects(schema.presets)
        .filter(
          (image) =>
            typeof image.width !== "number" || typeof image.height !== "number",
        )
        .map((image) => `${schema.type}: ${String(image.url)}`),
    );

    assert.deepEqual(unsized, []);
  });
});

describe("Studio outline labels", () => {
  function labelOf(type: string, data: Record<string, unknown>) {
    const schema = SECTION_SCHEMAS.find((entry) => entry.type === type);
    assert.ok(schema?.label, `${type} declares no label`);
    return schema.label(data);
  }

  it("names an instance by its own text", () => {
    assert.equal(labelOf("heading", { content: "Summer sale" }), "Summer sale");
    assert.equal(labelOf("button", { label: "Shop now" }), "Shop now");
    assert.equal(
      labelOf("repair-and-journal", { repairHeading: "Keep moving." }),
      "Keep moving.",
    );
    assert.equal(labelOf("hero-slide", { fieldTag: "N 49°13′" }), "N 49°13′");
  });

  it("flattens multi-line text onto one outline row", () => {
    assert.equal(
      labelOf("page-origin", { heading: "A short catalog,\nbuilt slowly." }),
      "A short catalog, built slowly.",
    );
  });

  it("reads the loader's product, so a resource picker change renames it", () => {
    const loaderData = { product: { title: "Ridge Shell" } };
    assert.equal(labelOf("product-spotlight", { loaderData }), "Ridge Shell");
    assert.equal(labelOf("product-case-study", { loaderData }), "Ridge Shell");
  });

  it("returns no label, rather than throwing, for an empty instance", () => {
    /* Studio falls back to the title on an empty label; a throw is also a
     * fallback, but it would mask a real defect in a callback. */
    for (const schema of SECTION_SCHEMAS) {
      assert.equal(schema.label?.({}) ?? undefined, undefined, schema.type);
    }
    assert.equal(labelOf("product-spotlight", { loaderData: null }), undefined);
  });
});

describe("section loaders", () => {
  it("never lets a loader reach Shopify outside the storefront seam", async () => {
    const roots = ["src/sections", "src/components"];
    const loaders: string[] = [];

    for (const root of roots) {
      for (const item of await readdir(root, { withFileTypes: true })) {
        if (!item.isDirectory()) continue;
        const file = path.join(root, item.name, "loader.ts");
        try {
          loaders.push(await read(file));
        } catch {
          /* Most sections have no loader; that is the common case. */
        }
      }
    }

    assert.ok(loaders.length > 0, "expected at least one section loader");
    for (const source of loaders) {
      assert.equal(
        /storefront\/shopify|gql\(|graphql/i.test(source),
        false,
        "a loader must resolve through the storefront data source, not Shopify directly",
      );
    }
  });
});

describe("Studio integration surface", () => {
  /* Every one of these is a file or export the Studio bridge needs and the
   * storefront never touches, so nothing storefront-facing notices it going
   * missing. They are asserted here rather than added to the route contract
   * because that contract tracks no API routes at all — `/api/cart` is absent
   * too — and widening it would change the `20 + 4` counts other suites pin. */

  it("mounts the per-item revalidation route", async () => {
    const source = await read("src/app/api/weaverse/revalidate/route.ts");

    assert.match(
      source,
      /createWeaverseNextRevalidateHandler/,
      "without this route a Studio edit shows stale loader data until a full reload",
    );
    assert.match(source, /export const \{ POST \}/);
  });

  it("mounts the Studio bridge script in the document body", async () => {
    const layout = await read("src/app/[mode]/[locale]/layout.tsx");

    assert.match(layout, /<WeaverseNextStudioConnect \/>/);
    const bodyIndex = layout.indexOf("<body");
    const connectIndex = layout.indexOf("<WeaverseNextStudioConnect />");
    assert.ok(
      bodyIndex !== -1 && connectIndex > bodyIndex,
      "WeaverseNextStudioConnect is a Client Component and must render inside <body>",
    );
  });

  it("forwards the render mode, searchParams and pathname from the custom-page route", async () => {
    /* Design mode is detected from the query Studio puts on the iframe URL,
     * the proxy's mode segment decides whether that query is read, and
     * CUSTOM pages resolve by path, so all three are load-bearing. */
    const source = await read("src/app/[mode]/[locale]/[...slug]/page.tsx");

    assert.match(
      source,
      /mode: await routeRenderMode\(props\.params\)/,
      "without the mode a Studio request renders the cached published page",
    );
    assert.match(
      source,
      /searchParams: props\.searchParams/,
      "without searchParams the route silently renders published mode",
    );
    assert.match(source, /pathname,/);
  });
});
