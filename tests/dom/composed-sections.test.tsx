import assert from "node:assert/strict";
import { IMAGES_PLACEHOLDERS } from "@weaverse/hydrogen/next";
import { describe, it } from "vite-plus/test";
import { BrowseProvider } from "@/lib/storefront/browse-react";
import { resolveProductSelection } from "@/lib/storefront/product-state";
import type { Product } from "@/lib/storefront/types";
import { WEAVERSE_COMPONENTS } from "@/lib/weaverse/components";
import {
  type StorefrontDataContext,
  StorefrontDataProvider,
} from "@/lib/weaverse/data-context";
import { ArticleFeedContext } from "@/sections/article-feed/context";
import EditorialHero from "@/sections/editorial-hero";
import {
  MainProductContext,
  type MainProductState,
} from "@/sections/main-product/context";
import { elementAttributes } from "@/sections/weaverse-element";
import { COLLECTION_FIXTURES } from "../fixtures/storefront/collections";
import { FILTER_FIXTURES } from "../fixtures/storefront/filters";
import { JOURNAL_FIXTURES } from "../fixtures/storefront/journal";
import { PAGE_FIXTURES } from "../fixtures/storefront/pages";
import { PRODUCT_FIXTURES } from "../fixtures/storefront/products";
import { renderWithCart } from "./harness";

/**
 * Every component a merchant can place in Studio, taken from the registry
 * itself rather than a hand-kept list — a section registered without coverage
 * here would otherwise ship unverified.
 */
const COMPOSED = WEAVERSE_COMPONENTS.map(
  (component) =>
    [component.schema.type, component.default] as [
      string,
      (props: Record<string, unknown>) => React.ReactNode,
    ],
);

/**
 * The storefront data a resource-backed template gets from its route.
 *
 * Resource-backed sections render nothing without it, so the identity
 * assertions below need a populated context to have a root element to check.
 * Fixtures are read directly rather than through the `storefront` data source,
 * which refuses to load in a document environment.
 */
const ROUTE_CONTEXT: StorefrontDataContext = {
  article: JOURNAL_FIXTURES[0],
  blog: {
    handle: "field-notes",
    title: "Field Notes",
    articles: JOURNAL_FIXTURES,
  },
  collection: COLLECTION_FIXTURES[0],
  collections: COLLECTION_FIXTURES,
  collectionProducts: PRODUCT_FIXTURES,
  /* The route resolves filters, order and paging before any section renders,
   * so the `mc--*` and `ap--*` elements only ever see a result. */
  browse: {
    filters: FILTER_FIXTURES,
    sort: "featured",
    pageInfo: {
      hasNextPage: false,
      hasPreviousPage: false,
      startCursor: null,
      endCursor: null,
    },
  },
  page: PAGE_FIXTURES[0],
  product: PRODUCT_FIXTURES[0],
  products: PRODUCT_FIXTURES,
};

const MAIN_PRODUCT = ROUTE_CONTEXT.product as Product;
const MAIN_PRODUCT_STATE: MainProductState = {
  product: MAIN_PRODUCT,
  selection: resolveProductSelection(MAIN_PRODUCT, undefined),
  currentParams: new URLSearchParams(),
  galleryPosition: "right",
};

describe("composed sections tolerate merchant-cleared settings", () => {
  for (const [type, Component] of COMPOSED) {
    it(`renders ${type} with no settings and no route data`, () => {
      /* Both halves are ordinary states: a merchant can clear any field, and
       * can drop a product section onto a page that has no product. */
      assert.doesNotThrow(() => renderWithCart(<Component />));
    });
  }
});

describe("image inputs survive Builder's own shape", () => {
  /* Builder stores `{ url, altText }`; the theme renders `{ src, alt }`. The
   * two look compatible and are not, which is how the first composed render
   * crashed on `image.src` being undefined. */
  const BUILDER_IMAGE = {
    url: "https://cdn.example/hero.jpg",
    altText: "Field hero",
    width: 1600,
    height: 900,
  };

  it("renders a Builder image in the editorial hero", () => {
    const { container } = renderWithCart(
      <EditorialHero image={BUILDER_IMAGE}>
        <p>Copy</p>
      </EditorialHero>,
    );

    const image = container.querySelector("img");
    assert.notEqual(image, null);
    assert.equal(image?.getAttribute("alt"), "Field hero");
  });

  it("renders placeholder art rather than crashing when it has no dimensions", () => {
    /* An unusable image is an unpicked one: the slot keeps Weaverse's
     * placeholder, and the copy still renders beside it. */
    const { container } = renderWithCart(
      <EditorialHero image={{ url: "https://cdn.example/hero.jpg" }}>
        <p>Copy</p>
      </EditorialHero>,
    );

    assert.equal(
      container.querySelector("img")?.getAttribute("src"),
      IMAGES_PLACEHOLDERS.banner_1,
    );
    assert.ok(container.textContent?.includes("Copy"));
  });
});

describe("unselected content renders placeholders only", () => {
  const PLACEHOLDERS = new Set<string>(Object.values(IMAGES_PLACEHOLDERS));

  /* Sections whose image or resource pickers are unset show Weaverse's
   * placeholder art in place of the image. Route-bound sections (product,
   * collection, page, article templates) render the route's data and are
   * not listed. */
  const WITH_PLACEHOLDER = new Set([
    "home-hero",
    "hero-slide",
    "featured-products",
    "collection-index",
    "product-spotlight",
    "material-standard",
    "kit-callout",
    "system-manifest",
    "page-origin",
    "editorial-hero",
    "editorial-overlay-hero",
    "product-strip",
    "product-tiles",
    "product-case-study",
  ]);

  for (const [type, Component] of COMPOSED) {
    it(`renders no image but placeholder art for an unset ${type}`, () => {
      const { container } = renderWithCart(<Component />);
      const sources = [...container.querySelectorAll("img")].map(
        (image) => image.getAttribute("src") ?? "",
      );

      assert.deepEqual(
        sources.filter((src) => !PLACEHOLDERS.has(src)),
        [],
        `${type} rendered an image that is not Weaverse placeholder art`,
      );
      if (WITH_PLACEHOLDER.has(type)) {
        assert.ok(sources.length > 0, `${type} rendered no placeholder`);
      }
    });
  }
});

describe("element attributes", () => {
  /* `aria-labelledby` on a section is its accessible name. The filter used to
   * drop it, which removed the name silently — the storefront looked right and
   * only a browser assertion noticed. */
  it("forwards aria attributes as well as the Weaverse identity", () => {
    assert.deepEqual(
      elementAttributes({
        "aria-labelledby": "title",
        "data-wv-id": "item-1",
        "data-wv-type": "featured-products",
        heading: "not a DOM attribute",
      }),
      {
        "aria-labelledby": "title",
        "data-wv-id": "item-1",
        "data-wv-type": "featured-products",
      },
    );
  });
});

describe("composed components are addressable by Studio", () => {
  /* Studio finds an item by the data-wv-* attributes the runtime passes as
   * props. A component that renders correctly but drops them is invisible in
   * Studio: no outline entry, nothing to select or reorder. The storefront
   * looks fine, so only this assertion catches it. */
  for (const [type, Component] of COMPOSED) {
    it(`forwards the runtime identity attributes on ${type}`, () => {
      const element = <Component data-wv-id="item-1" data-wv-type={type} />;
      const { container } = renderWithCart(
        <BrowseProvider
          data={{ id: null, handle: "all", productsCount: 0, dataSearch: "" }}
        >
          {" "}
          <StorefrontDataProvider value={ROUTE_CONTEXT}>
            {/* An `mp--*` child only renders inside its `main-product` shell,
             * which provides the resolved selection. */}
            {type.startsWith("mp--") ? (
              <MainProductContext value={MAIN_PRODUCT_STATE}>
                {element}
              </MainProductContext>
            ) : type.startsWith("af--") ? (
              /* An `af--*` child renders the articles its shell provides; the
               * title is a blog page's, which an unset header heading uses. */
              <ArticleFeedContext
                value={{ articles: JOURNAL_FIXTURES, title: "Field Notes" }}
              >
                {element}
              </ArticleFeedContext>
            ) : (
              element
            )}
          </StorefrontDataProvider>
        </BrowseProvider>,
      );

      const root = container.firstElementChild;
      assert.notEqual(root, null, `${type} rendered nothing`);
      assert.equal(
        root?.getAttribute("data-wv-id"),
        "item-1",
        `${type} dropped data-wv-id, so Studio cannot select it`,
      );
      assert.equal(root?.getAttribute("data-wv-type"), type);
    });
  }
});
