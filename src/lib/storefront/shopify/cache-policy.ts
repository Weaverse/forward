/** Shared catalog cache policy for Next-aware and process-local reuse. */

/** One-hour freshness window for shared, request-independent catalog reads. */
export const CATALOG_REVALIDATE_SECONDS = 3600;

/** Stable cache namespace; the non-secret store domain is added by the client. */
export const CATALOG_CACHE_KEY = "forward-shopify-catalog-v3";

/** All-products page reads; the key also carries the request variables. */
export const ALL_PRODUCTS_CACHE_KEY = "forward-shopify-all-products-v2";

/** Per-collection page reads; the key also carries the request variables. */
export const COLLECTION_CACHE_KEY = "forward-shopify-collection-v2";

/** Product search reads; the key also carries the term and cursor. */
export const SEARCH_CACHE_KEY = "forward-shopify-search-v1";

/** By-handle product reads; the key also carries the handle. */
export const PRODUCT_CACHE_KEY = "forward-shopify-product-v2";

/** Navigation/collection reads share the catalog freshness window. */
export const NAVIGATION_CACHE_KEY = "forward-shopify-navigation-v2";

/** Content reads share the catalog freshness window. */
export const CONTENT_CACHE_KEY = "forward-shopify-content-v1";
