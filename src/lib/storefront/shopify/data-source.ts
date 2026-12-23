/**
 * The Shopify-backed storefront data source.
 *
 * Products, collections, menus, pages, articles and policies are all read
 * from the store. Every read fails closed: nothing falls back to fixtures.
 */

import type { StorefrontDataSource } from "../data-source";
import { catalogSortArguments, collectionSortArguments } from "../sort";
import type {
  Collection,
  CollectionProductsPage,
  CollectionProductsQuery,
  JournalArticle,
  JournalBlog,
  Policy,
  Product,
  ProductSearchPage,
  ShopIdentity,
  SiteNavigation,
  StorePage,
} from "../types";
import { CATALOG_REVALIDATE_SECONDS } from "./cache-policy";
import type {
  AllProductsQueryExecutor,
  CatalogQueryExecutor,
  CollectionQueryExecutor,
  CollectionQueryVariables,
  NavigationQueryExecutor,
  ProductQueryExecutor,
  SearchQueryExecutor,
} from "./client";
import { COLLECTION_PAGE_SIZE } from "./collection-query";
import type { ContentQueryExecutor } from "./content-client";
import type { MappedContentResult } from "./content-mapper";
import { InvalidCursorError, ShopifyCatalogError } from "./errors";
import {
  assembleCatalog,
  type CatalogPage,
  mapAllProductsResult,
  mapCatalogPage,
  mapCollectionProductsResult,
  mapProductResult,
  mapSearchResult,
} from "./mapper";
import {
  mapCollectionsResult,
  mapFooterMenuResult,
  mapMainMenuResult,
} from "./navigation-mapper";

export { CATALOG_REVALIDATE_SECONDS } from "./cache-policy";

const MILLISECONDS_PER_SECOND = 1000;

export interface ShopifyCatalogDataSourceOptions {
  execute: CatalogQueryExecutor;
  executeProduct: ProductQueryExecutor;
  executeCollection: CollectionQueryExecutor;
  executeAllProducts: AllProductsQueryExecutor;
  executeSearch: SearchQueryExecutor;
  executeContent: ContentQueryExecutor;
  executeNavigation: NavigationQueryExecutor;
  /** Configured store origin used to reject cross-store menu URLs. */
  storeDomain: string;
  /** Selected Shopify primary-menu handle. */
  mainMenuHandle: string;
  /**
   * Standalone verifier/test fallback only. Production routes leave this false
   * so every read reaches the Next Data Cache and registers its dependency.
   */
  useProcessCache?: boolean;
  /** Catalog reuse window; defaults to `CATALOG_REVALIDATE_SECONDS`. */
  ttlMs?: number;
  /** Injectable clock so cache behavior is deterministically testable. */
  now?: () => number;
}

interface CatalogCacheEntry {
  products: readonly Product[];
  loadedAt: number;
}

interface ContentCacheEntry {
  result: MappedContentResult;
  loadedAt: number;
}

export class ShopifyCatalogDataSource implements StorefrontDataSource {
  readonly #execute: CatalogQueryExecutor;
  readonly #executeProduct: ProductQueryExecutor;
  readonly #executeCollection: CollectionQueryExecutor;
  readonly #executeAllProducts: AllProductsQueryExecutor;
  readonly #executeSearch: SearchQueryExecutor;
  readonly #executeContent: ContentQueryExecutor;
  readonly #executeNavigation: NavigationQueryExecutor;
  readonly #storeDomain: string;
  readonly #mainMenuHandle: string;
  readonly #useProcessCache: boolean;
  readonly #ttlMs: number;
  readonly #now: () => number;

  #cached: CatalogCacheEntry | null = null;
  #inFlight: Promise<readonly Product[]> | null = null;
  #contentCached: ContentCacheEntry | null = null;
  #contentInFlight: Promise<MappedContentResult> | null = null;

  constructor(options: ShopifyCatalogDataSourceOptions) {
    this.#execute = options.execute;
    this.#executeProduct = options.executeProduct;
    this.#executeCollection = options.executeCollection;
    this.#executeAllProducts = options.executeAllProducts;
    this.#executeSearch = options.executeSearch;
    this.#executeContent = options.executeContent;
    this.#executeNavigation = options.executeNavigation;
    this.#storeDomain = options.storeDomain;
    this.#mainMenuHandle = options.mainMenuHandle;
    this.#useProcessCache = options.useProcessCache ?? true;
    this.#ttlMs =
      options.ttlMs ?? CATALOG_REVALIDATE_SECONDS * MILLISECONDS_PER_SECOND;
    this.#now = options.now ?? Date.now;
  }

  /* ponytail: reads every page in sequence; a catalog of thousands of products
   * would want a handles-only read for the sitemap instead. */
  async #readCatalog(): Promise<readonly Product[]> {
    const pages: CatalogPage[] = [];
    let after: string | null = null;
    do {
      const page = mapCatalogPage(await this.#execute(after));
      pages.push(page);
      after = page.endCursor;
    } while (after !== null);
    return assembleCatalog(pages);
  }

  async #loadCatalog(): Promise<readonly Product[]> {
    if (!this.#useProcessCache) {
      return this.#readCatalog();
    }
    const cached = this.#cached;
    if (cached !== null && this.#now() - cached.loadedAt < this.#ttlMs) {
      return cached.products;
    }
    if (this.#inFlight !== null) {
      return this.#inFlight;
    }

    const request = this.#readCatalog()
      .then((products) => {
        this.#cached = { products, loadedAt: this.#now() };
        return products;
      })
      .finally(() => {
        this.#inFlight = null;
      });

    this.#inFlight = request;
    return request;
  }

  async #loadCollections(): Promise<readonly Collection[]> {
    return mapCollectionsResult(await this.#executeNavigation());
  }

  async #loadContent(): Promise<MappedContentResult> {
    if (!this.#useProcessCache) {
      return this.#executeContent();
    }
    const cached = this.#contentCached;
    if (cached !== null && this.#now() - cached.loadedAt < this.#ttlMs) {
      return cached.result;
    }
    if (this.#contentInFlight !== null) {
      return this.#contentInFlight;
    }

    const request = this.#executeContent()
      .then((result) => {
        this.#contentCached = { result, loadedAt: this.#now() };
        return result;
      })
      .finally(() => {
        this.#contentInFlight = null;
      });

    this.#contentInFlight = request;
    return request;
  }

  /* ---- Shopify-owned catalog reads ------------------------------------- */

  async listProducts(): Promise<readonly Product[]> {
    return this.#loadCatalog();
  }

  /** One product, read by its handle: a product page never waits on the catalog. */
  async getProduct(handle: string): Promise<Product | null> {
    if (handle.trim().length === 0) {
      return null;
    }
    return mapProductResult(await this.#executeProduct(handle));
  }

  async searchProducts(
    term: string,
    cursor: Pick<CollectionProductsQuery, "after" | "before"> = {},
  ): Promise<ProductSearchPage> {
    const trimmed = term.trim();
    if (trimmed === "") {
      return {
        products: [],
        totalCount: 0,
        pageInfo: {
          hasNextPage: false,
          hasPreviousPage: false,
          startCursor: null,
          endCursor: null,
        },
      };
    }
    return mapSearchResult(
      await readPage(cursor, (paging) =>
        this.#executeSearch({ term: trimmed, ...paging }),
      ),
    );
  }

  async listCollections(): Promise<readonly Collection[]> {
    return this.#loadCollections();
  }

  async getCollection(handle: string): Promise<Collection | null> {
    return (
      (await this.#loadCollections()).find(
        (collection) => collection.handle === handle,
      ) ?? null
    );
  }

  async getCollectionProducts(
    handle: string,
  ): Promise<readonly Product[] | null> {
    const collection = await this.getCollection(handle);
    if (collection === null) {
      return null;
    }
    const catalog = await this.#loadCatalog();
    return collection.productHandles.map((productHandle) => {
      const product = catalog.find((entry) => entry.handle === productHandle);
      if (product === undefined) {
        throw new ShopifyCatalogError(
          `Collection "${handle}" references product "${productHandle}", which the live catalog did not return.`,
        );
      }
      return product;
    });
  }

  /**
   * One page of a collection, read live.
   *
   * The shopper's filters, order and cursor become query variables, so the
   * store does the narrowing and returns the facets it offers for the result.
   * Nothing here decides what a filter means.
   */
  async getCollectionPage(
    handle: string,
    query: CollectionProductsQuery = {},
  ): Promise<CollectionProductsPage | null> {
    const { sortKey, reverse } = collectionSortArguments(
      query.sort ?? "featured",
    );
    return mapCollectionProductsResult(
      await readPage(query, (paging) =>
        this.#executeCollection({
          handle,
          filters: query.filters ?? [],
          sortKey,
          reverse,
          ...paging,
        }),
      ),
    );
  }

  async getProductsPage(
    query: CollectionProductsQuery = {},
  ): Promise<CollectionProductsPage> {
    const { sortKey, reverse } = catalogSortArguments(query.sort ?? "featured");
    return mapAllProductsResult(
      await readPage(query, (paging) =>
        this.#executeAllProducts({ sortKey, reverse, ...paging }),
      ),
    );
  }

  /** The store's own menus: the primary menu and the footer columns. */
  async getNavigation(): Promise<SiteNavigation> {
    const result = await this.#executeNavigation();
    return {
      primary: mapMainMenuResult(
        result,
        this.#storeDomain,
        this.#mainMenuHandle,
      ),
      footerColumns: mapFooterMenuResult(result, this.#storeDomain),
    };
  }

  /** Read with the menus, which every page already loads. */
  async getShop(): Promise<ShopIdentity> {
    const { data } = await this.#executeNavigation();
    const shop = (
      data as { shop?: { id?: unknown; name?: unknown } } | undefined
    )?.shop;
    const id = shop?.id;
    if (typeof id !== "string" || !id.startsWith("gid://shopify/Shop/")) {
      throw new ShopifyCatalogError(
        "Storefront API navigation response did not contain the shop id.",
      );
    }
    if (typeof shop?.name !== "string" || shop.name.trim() === "") {
      throw new ShopifyCatalogError(
        "Storefront API navigation response did not contain the shop name.",
      );
    }
    return { id, myshopifyDomain: this.#storeDomain, name: shop.name };
  }

  /* ---- Shopify-owned content reads ------------------------------------- */

  async listArticles(): Promise<readonly JournalArticle[]> {
    return (await this.#loadContent()).articles;
  }

  async getArticle(handle: string): Promise<JournalArticle | null> {
    const { articles } = await this.#loadContent();
    return articles.find((article) => article.handle === handle) ?? null;
  }

  /** Every blog with its articles; a blog with none has an empty list. */
  async listBlogs(): Promise<readonly JournalBlog[]> {
    const { blogs, articles } = await this.#loadContent();
    return blogs.map((blog) => ({
      ...blog,
      articles: articles.filter(
        (article) => article.blog.handle === blog.handle,
      ),
    }));
  }

  async getBlog(handle: string): Promise<JournalBlog | null> {
    return (
      (await this.listBlogs()).find((blog) => blog.handle === handle) ?? null
    );
  }

  async listPages(): Promise<readonly StorePage[]> {
    return (await this.#loadContent()).pages;
  }

  async getPage(handle: string): Promise<StorePage | null> {
    const { pages } = await this.#loadContent();
    return pages.find((page) => page.handle === handle) ?? null;
  }

  async listPolicies(): Promise<readonly Policy[]> {
    return (await this.#loadContent()).policies;
  }

  async getPolicy(handle: string): Promise<Policy | null> {
    const { policies } = await this.#loadContent();
    return policies.find((policy) => policy.handle === handle) ?? null;
  }
}
/**
 * Reads the page a cursor points at. The cursor comes from the URL, so one
 * Shopify does not recognize reads the first page instead of failing.
 */
async function readPage<Result>(
  { after, before, pageBy = COLLECTION_PAGE_SIZE }: CollectionProductsQuery,
  read: (
    paging: Partial<
      Pick<
        CollectionQueryVariables,
        "first" | "last" | "startCursor" | "endCursor"
      >
    >,
  ) => Promise<Result>,
): Promise<Result> {
  try {
    /* A start cursor reads backwards, which Shopify expresses as `last`. */
    return await read(
      before === undefined
        ? { first: pageBy, endCursor: after }
        : { last: pageBy, startCursor: before },
    );
  } catch (error) {
    if (error instanceof InvalidCursorError) {
      return read({ first: pageBy });
    }
    throw error;
  }
}
