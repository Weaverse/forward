/**
 * Hydrogen Storefront client wiring for the server-owned catalog adapter.
 *
 * The catalog is identical for every visitor, so this uses a request-independent
 * `private_no_buyer_context` client with a static request context, and every
 * read is shared through the Next Data Cache for the catalog window.
 *
 * The data source consumes a plain `CatalogQueryExecutor` function so unit
 * tests can inject mocked GraphQL response objects instead of reaching into
 * Hydrogen client internals.
 */

import {
  createShopifyRequestContext,
  createStorefrontClient,
} from "@shopify/hydrogen";
import type {
  ProductCollectionSortKeys,
  ProductFilter,
  ProductSortKeys,
} from "@shopify/hydrogen/storefront-api-types";
import { unstable_cache } from "next/cache";
import {
  DEFAULT_LOCALE,
  type LocaleI18n,
  localeI18n,
} from "../../i18n/locales";
import { SHOPIFY_I18N } from "../../i18n/shopify-i18n";
import {
  ALL_PRODUCTS_CACHE_KEY,
  CATALOG_CACHE_KEY,
  CATALOG_REVALIDATE_SECONDS,
  COLLECTION_CACHE_KEY,
  NAVIGATION_CACHE_KEY,
  PRODUCT_CACHE_KEY,
  SEARCH_CACHE_KEY,
} from "./cache-policy";
import {
  ALL_PRODUCTS_QUERY,
  COLLECTION_PRODUCTS_QUERY,
  SEARCH_PRODUCTS_QUERY,
} from "./collection-query";
import type { ShopifyCatalogConfig } from "./env";
import {
  InvalidCursorError,
  ShopifyCatalogError,
  safeErrorLabel,
} from "./errors";
import {
  mapAllProductsResult,
  mapCatalogPage,
  mapCollectionProductsResult,
  mapProductResult,
  mapSearchResult,
  RELATED_PRODUCT_CANDIDATES,
} from "./mapper";
import {
  FOOTER_MENU_HANDLE,
  NAVIGATION_COLLECTION_LIMIT,
  NAVIGATION_COLLECTION_PRODUCT_LIMIT,
  NAVIGATION_QUERY,
} from "./navigation-query";
import {
  CATALOG_MEDIA_LIMIT,
  CATALOG_PRODUCT_LIMIT,
  CATALOG_QUERY,
  CATALOG_VARIANT_LIMIT,
  PRODUCT_QUERY,
  RELATED_PRODUCTS_QUERY,
} from "./queries";

/**
 * The shape the mapper validates: `data` is deliberately `unknown` because the
 * adapter re-validates every field it depends on at runtime.
 */
export interface CatalogQueryResult {
  data?: unknown;
  errors?: unknown;
}

/** Reads one page of the whole catalog, from `after` or from the start. */
export type CatalogQueryExecutor = (
  after?: string | null,
) => Promise<CatalogQueryResult>;

/** Reads one product by handle, with its related candidates. */
export type ProductQueryExecutor = (
  handle: string,
) => Promise<CatalogQueryResult>;

/** What a route asked Shopify for: facets, order, and a cursor. */
export interface CollectionQueryVariables {
  handle: string;
  /** Shopify's own `ProductFilter` objects, round-tripped through the URL. */
  filters: readonly unknown[];
  sortKey: ProductCollectionSortKeys;
  reverse: boolean;
  first?: number;
  last?: number;
  startCursor?: string;
  endCursor?: string;
}

export type CollectionQueryExecutor = (
  variables: CollectionQueryVariables,
) => Promise<CatalogQueryResult>;

export type AllProductsQueryExecutor = (
  variables: Omit<
    CollectionQueryVariables,
    "handle" | "sortKey" | "filters"
  > & {
    sortKey: ProductSortKeys;
  },
) => Promise<CatalogQueryResult>;

/** A search term and the cursor of the page to read. */
export type SearchQueryVariables = Pick<
  CollectionQueryVariables,
  "first" | "last" | "startCursor" | "endCursor"
> & { term: string };

export type SearchQueryExecutor = (
  variables: SearchQueryVariables,
) => Promise<CatalogQueryResult>;

export interface NavigationQueryResult {
  data?: unknown;
  errors?: unknown;
}

export type NavigationQueryExecutor = () => Promise<NavigationQueryResult>;

/**
 * Carries a partial navigation response through `unstable_cache` as a rejected
 * execution, so transient GraphQL errors are never persisted. The public
 * executor recovers the envelope immediately for independently scoped field
 * mapping; the error message never contains raw Storefront data.
 */
class ShopifyNavigationPartialError extends ShopifyCatalogError {
  readonly result: NavigationQueryResult;

  constructor(result: NavigationQueryResult) {
    super("Storefront API navigation response contained partial errors.");
    this.name = "ShopifyNavigationPartialError";
    this.result = result;
  }
}

async function recoverPartialNavigationResult(
  execute: () => Promise<NavigationQueryResult>,
): Promise<NavigationQueryResult> {
  try {
    return await execute();
  } catch (error) {
    if (error instanceof ShopifyNavigationPartialError) {
      return error.result;
    }
    throw error;
  }
}

export interface CatalogQueryExecutorOptions {
  /** Disable only the Next Data Cache wrapper for isolated transport tests. */
  useNextCache?: boolean;
  /**
   * The market every read of this executor runs in. Each market is its own
   * cache entry, so one locale never serves another's prices or copy.
   */
  i18n?: LocaleI18n;
}

const DEFAULT_I18N = localeI18n(DEFAULT_LOCALE);

/** The market an executor reads in, and the cache-key part that names it. */
export function executorMarket(options: CatalogQueryExecutorOptions): {
  i18n: LocaleI18n;
  key: string;
} {
  const i18n = options.i18n ?? DEFAULT_I18N;
  return { i18n, key: `${i18n.country}-${i18n.language}` };
}

function readGraphQLErrors(
  errors: unknown,
  operation: "catalog" | "navigation",
): readonly unknown[] {
  if (errors === undefined) {
    return [];
  }
  if (!Array.isArray(errors)) {
    throw new ShopifyCatalogError(
      `Storefront API ${operation} response contained a malformed errors container.`,
    );
  }
  return errors;
}

/** Shopify answers a cursor it did not issue with "Malformed cursor". */
function isCursorError(error: unknown): boolean {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" && /\bcursor\b/i.test(message);
}

export function createStorefrontReadClient(
  config: ShopifyCatalogConfig,
  i18n: LocaleI18n,
) {
  const requestContext = createShopifyRequestContext({
    request: { headers: new Headers() },
    i18n: SHOPIFY_I18N,
    locale: i18n,
  });

  return createStorefrontClient({
    type: "private_no_buyer_context",
    requestContext,
    config: {
      storeDomain: config.storeDomain,
      privateStorefrontToken: config.privateStorefrontToken,
    },
  });
}

/**
 * Builds the bounded catalog query executor.
 *
 * Transport exceptions are re-thrown as sanitized adapter errors carrying only
 * the originating error class name — never a URL, header, query text, or token.
 * Returned GraphQL `errors` are passed through untouched for the mapper to
 * reject, so partial data can never be mistaken for a successful read.
 */
export function createCatalogQueryExecutor(
  config: ShopifyCatalogConfig,
  options: CatalogQueryExecutorOptions = {},
): CatalogQueryExecutor {
  const market = executorMarket(options);
  const client = createStorefrontReadClient(config, market.i18n);

  const execute = async (after: string | null = null) => {
    try {
      const { data, errors } = await client.graphql(CATALOG_QUERY, {
        variables: {
          first: CATALOG_PRODUCT_LIMIT,
          after,
          variantFirst: CATALOG_VARIANT_LIMIT,
          mediaFirst: CATALOG_MEDIA_LIMIT,
        },
      });
      const graphQLErrors = readGraphQLErrors(errors, "catalog");
      // Reject failures inside the cached callback. `unstable_cache` does not
      // persist thrown executions, but it would cache a successful
      // `{data, errors}` return and turn a transient Storefront error into a
      // one-hour outage.
      if (graphQLErrors.length > 0) {
        throw new ShopifyCatalogError(
          `Storefront API catalog response contained ${graphQLErrors.length} error(s).`,
        );
      }
      if (data == null) {
        throw new ShopifyCatalogError(
          "Storefront API catalog response did not contain data.",
        );
      }
      const result = { data };
      // Validate the complete raw-to-normalized contract before this callback
      // can resolve into Next's persistent cache. A malformed-but-present data
      // payload must be a thrown execution, not a cached success.
      mapCatalogPage(result);
      return result;
    } catch (error) {
      if (error instanceof ShopifyCatalogError) {
        throw error;
      }
      throw new ShopifyCatalogError(
        `Storefront API catalog request failed (${safeErrorLabel(error)}).`,
      );
    }
  };

  if (options.useNextCache === false) {
    return execute;
  }

  /* `unstable_cache` keys each page by its cursor argument too. */
  return unstable_cache(
    execute,
    [CATALOG_CACHE_KEY, config.storeDomain, market.key],
    {
      revalidate: CATALOG_REVALIDATE_SECONDS,
    },
  );
}

/**
 * Shopify search syntax for the store's other catalog products of a type.
 * The type is store data, quoted and escaped, never shopper input.
 */
export function relatedProductsQuery(productType: string): string {
  const quoted = productType.replace(/["\\]/g, "\\$&");
  return `product_type:"${quoted}"`;
}

/**
 * Builds the by-handle product executor. The related candidates are read in
 * the same execution, so one cache entry holds everything a PDP needs.
 */
export function createProductQueryExecutor(
  config: ShopifyCatalogConfig,
  options: CatalogQueryExecutorOptions = {},
): ProductQueryExecutor {
  return createPagedExecutor(
    config,
    options,
    "product",
    PRODUCT_CACHE_KEY,
    async (client, handle: string) => {
      const product = await client.graphql(PRODUCT_QUERY, {
        variables: {
          handle,
          variantFirst: CATALOG_VARIANT_LIMIT,
          mediaFirst: CATALOG_MEDIA_LIMIT,
        },
      });
      const productType = product.data?.product?.productType;
      /* An untyped product has no "same type" to search for. */
      if (
        product.errors !== undefined ||
        typeof productType !== "string" ||
        productType === ""
      ) {
        return product;
      }
      const related = await client.graphql(RELATED_PRODUCTS_QUERY, {
        variables: {
          first: RELATED_PRODUCT_CANDIDATES,
          query: relatedProductsQuery(productType),
        },
      });
      return {
        data: { ...product.data, related: related.data?.products ?? null },
        errors: related.errors,
      };
    },
    mapProductResult,
  );
}

/** Builds the bounded main-menu and collection query executor. */
export function createNavigationQueryExecutor(
  config: ShopifyCatalogConfig,
  options: CatalogQueryExecutorOptions = {},
): NavigationQueryExecutor {
  const market = executorMarket(options);
  const client = createStorefrontReadClient(config, market.i18n);

  const execute = async () => {
    try {
      const { data, errors } = await client.graphql(NAVIGATION_QUERY, {
        variables: {
          menuHandle: config.mainMenuHandle,
          footerMenuHandle: FOOTER_MENU_HANDLE,
          collectionFirst: NAVIGATION_COLLECTION_LIMIT,
          collectionProductFirst: NAVIGATION_COLLECTION_PRODUCT_LIMIT,
        },
      });
      const graphQLErrors = readGraphQLErrors(errors, "navigation");
      if (data == null) {
        throw new ShopifyCatalogError(
          "Storefront API navigation response did not contain data.",
        );
      }
      if (graphQLErrors.length > 0) {
        throw new ShopifyNavigationPartialError({
          data,
          errors: graphQLErrors,
        });
      }
      const result = { data };
      return result;
    } catch (error) {
      if (error instanceof ShopifyCatalogError) {
        throw error;
      }
      throw new ShopifyCatalogError(
        `Storefront API navigation request failed (${safeErrorLabel(error)}).`,
      );
    }
  };

  if (options.useNextCache === false) {
    return () => recoverPartialNavigationResult(execute);
  }

  const cachedExecute = unstable_cache(
    execute,
    [
      NAVIGATION_CACHE_KEY,
      config.storeDomain,
      market.key,
      config.mainMenuHandle,
      FOOTER_MENU_HANDLE,
    ],
    { revalidate: CATALOG_REVALIDATE_SECONDS },
  );
  return () => recoverPartialNavigationResult(cachedExecute);
}

type StorefrontReadClient = ReturnType<typeof createStorefrontReadClient>;

/** The paging variables every paged read passes through unchanged. */
function pagingVariables(variables: {
  first?: number;
  last?: number;
  startCursor?: string;
  endCursor?: string;
}) {
  return {
    first: variables.first ?? null,
    last: variables.last ?? null,
    startCursor: variables.startCursor ?? null,
    endCursor: variables.endCursor ?? null,
    variantFirst: CATALOG_VARIANT_LIMIT,
    mediaFirst: CATALOG_MEDIA_LIMIT,
  };
}

/**
 * A read that pages through products on the shopper's own state.
 *
 * Unlike the catalog read, the response depends on that state, so the cache
 * key carries the variables; a page is still shared by every visitor who asked
 * for that exact page. As with the catalog read, the response is validated
 * before it can resolve into a persistent cache entry.
 */
function createPagedExecutor<Variables>(
  config: ShopifyCatalogConfig,
  options: CatalogQueryExecutorOptions,
  label: string,
  cacheKey: string,
  read: (
    client: StorefrontReadClient,
    variables: Variables,
  ) => Promise<{ data?: unknown; errors?: unknown }>,
  validate: (result: CatalogQueryResult) => unknown,
): (variables: Variables) => Promise<CatalogQueryResult> {
  const market = executorMarket(options);
  const client = createStorefrontReadClient(config, market.i18n);

  async function execute(variables: Variables): Promise<CatalogQueryResult> {
    try {
      const { data, errors } = await read(client, variables);
      const graphQLErrors = readGraphQLErrors(errors, "catalog");
      if (graphQLErrors.some(isCursorError)) {
        throw new InvalidCursorError(
          `Storefront API ${label} request had an invalid cursor.`,
        );
      }
      if (graphQLErrors.length > 0) {
        throw new ShopifyCatalogError(
          `Storefront API ${label} response contained ${graphQLErrors.length} error(s).`,
        );
      }
      if (data == null) {
        throw new ShopifyCatalogError(
          `Storefront API ${label} response did not contain data.`,
        );
      }
      const result = { data };
      validate(result);
      return result;
    } catch (error) {
      if (error instanceof ShopifyCatalogError) {
        throw error;
      }
      throw new ShopifyCatalogError(
        `Storefront API ${label} request failed (${safeErrorLabel(error)}).`,
      );
    }
  }

  if (options.useNextCache === false) {
    return execute;
  }
  return (variables) =>
    unstable_cache(
      () => execute(variables),
      [cacheKey, config.storeDomain, market.key, JSON.stringify(variables)],
      { revalidate: CATALOG_REVALIDATE_SECONDS },
    )();
}

/** Builds the per-collection page executor: facets, order and a cursor. */
export function createCollectionQueryExecutor(
  config: ShopifyCatalogConfig,
  options: CatalogQueryExecutorOptions = {},
): CollectionQueryExecutor {
  return createPagedExecutor(
    config,
    options,
    "collection",
    COLLECTION_CACHE_KEY,
    (client, variables: CollectionQueryVariables) =>
      client.graphql(COLLECTION_PRODUCTS_QUERY, {
        variables: {
          handle: variables.handle,
          /* Opaque by design: these came from Shopify's own `input` and go
           * back unchanged, so the theme never has to know a filter's
           * shape to support it. */
          filters: [...variables.filters] as ProductFilter[],
          sortKey: variables.sortKey,
          reverse: variables.reverse,
          ...pagingVariables(variables),
        },
      }),
    mapCollectionProductsResult,
  );
}

/** Builds the all-products page executor; the catalog read, but paged. */
export function createAllProductsQueryExecutor(
  config: ShopifyCatalogConfig,
  options: CatalogQueryExecutorOptions = {},
): AllProductsQueryExecutor {
  return createPagedExecutor(
    config,
    options,
    "products",
    ALL_PRODUCTS_CACHE_KEY,
    (client, variables: Parameters<AllProductsQueryExecutor>[0]) =>
      client.graphql(ALL_PRODUCTS_QUERY, {
        variables: {
          sortKey: variables.sortKey,
          reverse: variables.reverse,
          ...pagingVariables(variables),
        },
      }),
    mapAllProductsResult,
  );
}

/** Builds the product search executor. */
export function createSearchQueryExecutor(
  config: ShopifyCatalogConfig,
  options: CatalogQueryExecutorOptions = {},
): SearchQueryExecutor {
  return createPagedExecutor(
    config,
    options,
    "search",
    SEARCH_CACHE_KEY,
    (client, variables: SearchQueryVariables) =>
      client.graphql(SEARCH_PRODUCTS_QUERY, {
        variables: { term: variables.term, ...pagingVariables(variables) },
      }),
    mapSearchResult,
  );
}
