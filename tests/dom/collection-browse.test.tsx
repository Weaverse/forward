import assert from "node:assert/strict";
import { fireEvent } from "@testing-library/react";
import { describe, it } from "vite-plus/test";
import { BrowseProvider } from "@/lib/storefront/browse-react";
import type { CollectionProductsPage } from "@/lib/storefront/types";
import {
  type StorefrontDataContext,
  StorefrontDataProvider,
} from "@/lib/weaverse/data-context";
import CollectionContent from "@/sections/main-collection/content";
import CollectionFilters from "@/sections/main-collection/filters";
import CollectionProductGrid from "@/sections/main-collection/product-grid";
import CollectionToolbar from "@/sections/main-collection/toolbar";
import { COLLECTION_FIXTURES } from "../fixtures/storefront/collections";
import { FILTER_FIXTURES } from "../fixtures/storefront/filters";
import { PRODUCT_FIXTURES } from "../fixtures/storefront/products";
import { renderWithCart as render, shell } from "./harness";
import { currentRoute, setRoute } from "./preload";

const COLLECTION = COLLECTION_FIXTURES[0];
const PATH = `/shop/${COLLECTION?.handle}`;
const NO_PAGES: CollectionProductsPage["pageInfo"] = {
  hasNextPage: false,
  hasPreviousPage: false,
  startCursor: null,
  endCursor: null,
};

/**
 * The context the route builds: a page the store already narrowed, ordered and
 * cut, plus the facets it offered. No section parses a param.
 */
function routeContext(
  products = PRODUCT_FIXTURES,
  pageInfo = NO_PAGES,
): StorefrontDataContext {
  return {
    collection: COLLECTION,
    collectionProducts: products,
    browse: {
      filters: FILTER_FIXTURES,
      sort: "featured",
      pageInfo,
    },
  };
}

function browse(query: string, context = routeContext()) {
  setRoute(PATH, query);
  return (
    <BrowseProvider
      data={{
        id: COLLECTION?.id ?? null,
        handle: COLLECTION?.handle ?? "",
        productsCount: context.collectionProducts?.length ?? 0,
        dataSearch: query,
      }}
    >
      <StorefrontDataProvider value={context}>
        <CollectionToolbar />
        <CollectionContent>
          <CollectionFilters />
          <CollectionProductGrid />
        </CollectionContent>
      </StorefrontDataProvider>
    </BrowseProvider>
  );
}

function renderBrowse(query: string, context = routeContext()) {
  return render(browse(query, context));
}

describe("collection browse", () => {
  it("renders the store's facets, not a theme-declared list", () => {
    const { container } = renderBrowse("");
    const headings = [...container.querySelectorAll("summary")].map(
      (node) => node.textContent,
    );
    /* Availability and Price are what this store exposes; nothing else is
     * invented by the theme. */
    assert.ok(headings.includes("Availability"));
    assert.ok(headings.includes("Price"));
    assert.equal(headings.includes("Activity"), false);
    assert.equal(headings.includes("Category"), false);
  });

  it("writes a facet's input as Shopify's own params", () => {
    const { container } = renderBrowse("");
    const inStock = [
      ...container.querySelectorAll<HTMLAnchorElement>("a[href*='filter.']"),
    ][0];
    assert.ok(inStock);
    const href = inStock.getAttribute("href") ?? "";
    assert.ok(href.startsWith(`${PATH}?`));
    const value = new URL(href, "http://localhost").searchParams.get(
      "filter.v.availability",
    );
    assert.equal(value, "1");
  });

  it("marks an applied facet and offers a link that removes it", () => {
    const applied = "filter.v.availability=1";
    const { container } = renderBrowse(applied);
    const current = container.querySelector("a[aria-current='true']");
    assert.notEqual(current, null);
    /* Clicking an applied value clears it rather than re-applying it. */
    assert.equal(
      current?.getAttribute("href")?.includes("filter.v.availability"),
      false,
    );
  });

  it("keeps unrelated params across a facet click and a re-sort", () => {
    const { container } = renderBrowse("utm_source=newsletter");
    for (const link of container.querySelectorAll("a[href*='filter.']")) {
      assert.match(link.getAttribute("href") ?? "", /utm_source=newsletter/);
    }
    const form = container.querySelector("form[method='get']");
    assert.equal(form?.getAttribute("action"), PATH);
    assert.equal(
      form?.querySelector("input[name='utm_source']")?.getAttribute("value"),
      "newsletter",
    );
    /* A new order invalidates the cursor, so it must not travel. */
    assert.equal(form?.querySelector("input[name='after']"), null);
  });

  it("offers a price range as two plain numbers", () => {
    const { container } = renderBrowse("");
    assert.notEqual(
      container.querySelector("input[name='filter.v.price.gte']"),
      null,
    );
    assert.notEqual(
      container.querySelector("input[name='filter.v.price.lte']"),
      null,
    );
  });

  it("pages with cursors rather than page numbers", () => {
    const { container } = renderBrowse("", {
      ...routeContext(),
      browse: {
        filters: [],
        sort: "featured",
        pageInfo: {
          hasNextPage: true,
          hasPreviousPage: false,
          startCursor: "a",
          endCursor: "z",
        },
      },
    });
    const next = container.querySelector(
      "nav[aria-label='Pagination'] a[rel='next']",
    );
    assert.match(next?.getAttribute("href") ?? "", /after=z/);
    assert.equal(
      container.querySelector("nav[aria-label='Pagination'] a[rel='prev']"),
      null,
    );
  });

  it("offers a way back when a filter matched nothing", () => {
    const applied = "filter.v.availability=0";
    const { container } = renderBrowse(applied, routeContext([]));
    assert.equal(container.querySelectorAll("article").length, 0);
    const reset = [...container.querySelectorAll<HTMLAnchorElement>("a")].find(
      (node) => node.textContent === "Clear filters",
    );
    assert.equal(reset?.getAttribute("href"), PATH);
  });

  it("takes a plain click on a facet through the collection store", () => {
    const { container } = renderBrowse("utm_source=newsletter");
    const link = container.querySelector<HTMLAnchorElement>(
      "a[href*='filter.v.availability=1']",
    );
    assert.ok(link);
    /* The browser keeps a modified click: it opens a new tab. */
    assert.equal(fireEvent.click(link, { metaKey: true }), true);
    assert.deepEqual(currentRoute().pushed, []);

    assert.equal(fireEvent.click(link), false);
    assert.deepEqual(currentRoute().pushed, [
      `${PATH}?utm_source=newsletter&filter.v.availability=1`,
    ]);
  });

  it("swaps in stock for out of stock, by click as by link", () => {
    const { container } = renderBrowse("filter.v.availability=1");
    const link = container.querySelector<HTMLAnchorElement>(
      "a[href*='filter.v.availability=0']",
    );
    assert.ok(link);
    fireEvent.click(link);
    assert.deepEqual(currentRoute().pushed, [link.getAttribute("href")]);
  });

  it("re-sorts through the store and keeps the applied facets", () => {
    const { container } = renderBrowse("filter.v.availability=1&after=z");
    const select = container.querySelector<HTMLSelectElement>(
      "select[name='sort_by']",
    );
    assert.ok(select?.form);
    fireEvent.change(select, { target: { value: "price-ascending" } });
    fireEvent.submit(select.form);
    assert.deepEqual(currentRoute().pushed, [
      `${PATH}?filter.v.availability=1&sort_by=price-ascending`,
    ]);
  });

  it("keeps a facet that is still loading when the order changes", () => {
    const { container } = renderBrowse("");
    const link = container.querySelector<HTMLAnchorElement>(
      "a[href*='filter.v.availability=1']",
    );
    const select = container.querySelector<HTMLSelectElement>(
      "select[name='sort_by']",
    );
    const price = container.querySelector<HTMLInputElement>(
      "input[name='filter.v.price.gte']",
    );
    assert.ok(link && select?.form && price?.form);
    fireEvent.click(link);
    fireEvent.change(select, { target: { value: "price-ascending" } });
    fireEvent.submit(select.form);
    fireEvent.change(price, { target: { value: "50" } });
    fireEvent.submit(price.form);
    assert.deepEqual(currentRoute().pushed, [
      `${PATH}?filter.v.availability=1`,
      `${PATH}?filter.v.availability=1&sort_by=price-ascending`,
      `${PATH}?filter.v.availability=1&filter.v.price.gte=50&sort_by=price-ascending`,
    ]);
  });

  it("adds a history entry for a facet picked again on another page", () => {
    function inStock(container: Element) {
      const link = container.querySelector<HTMLAnchorElement>(
        "a[href*='filter.v.availability=1']",
      );
      assert.ok(link);
      return link;
    }
    const { container, rerender } = renderBrowse("");
    fireEvent.click(inStock(container));
    /* The shopper pages on before the facet loads. */
    rerender(shell(browse("after=z")));
    fireEvent.click(inStock(container));
    assert.deepEqual(currentRoute().pushed, [
      `${PATH}?filter.v.availability=1`,
    ]);
    assert.deepEqual(currentRoute().replaced, []);
  });

  it("adds a history entry after rapid changes that end where they began", () => {
    const { container, rerender } = renderBrowse("");
    function sortBy(value: string) {
      const select = container.querySelector<HTMLSelectElement>(
        "select[name='sort_by']",
      );
      assert.ok(select?.form);
      fireEvent.change(select, { target: { value } });
      fireEvent.submit(select.form);
    }
    const low = "price-ascending";
    const high = "price-descending";
    sortBy(low);
    sortBy(high);
    sortBy(low);
    rerender(shell(browse(`sort_by=${low}`)));
    sortBy(high);
    rerender(shell(browse(`sort_by=${high}`)));
    /* Back, then the same choice again. */
    rerender(shell(browse(`sort_by=${low}`)));
    currentRoute().pushed.length = 0;
    sortBy(high);
    assert.deepEqual(currentRoute().pushed, [`${PATH}?sort_by=${high}`]);
    assert.deepEqual(currentRoute().replaced, []);
  });

  it("clears facets on click and keeps the order", () => {
    const { container } = renderBrowse(
      "filter.v.availability=1&sort_by=price-ascending",
    );
    const clear = [...container.querySelectorAll("a")].find(
      (node) => node.textContent === "Clear filters",
    );
    assert.ok(clear);
    assert.equal(clear.getAttribute("href"), `${PATH}?sort_by=price-ascending`);
    fireEvent.click(clear);
    assert.deepEqual(currentRoute().pushed, [
      `${PATH}?sort_by=price-ascending`,
    ]);
  });
});
