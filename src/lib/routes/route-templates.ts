/**
 * Forward's paths for Shopify resources, and the helpers that build them.
 *
 * Every link to a product, collection, blog, page or policy comes from here,
 * so moving one is a change to `ROUTE_TEMPLATES` and its App Router folder.
 * Paths are locale-free: `Link` and `localizePath` add the market prefix. Safe
 * to import from client code.
 */

import {
  defineShopifyRouteTemplates,
  getStandardRoute,
} from "@shopify/hydrogen";

/**
 * Forward's paths for Shopify's standard routes, wherever they differ from
 * Shopify's own. Products, pages, policies, search and cart keep Shopify's
 * paths. An article lives at `/journal/:articleHandle`, which a template
 * cannot express (it must name the blog), so `/blogs/:blog/:article` keeps
 * its `next.config.ts` redirect and `articlePath` builds the link.
 */
export const ROUTE_TEMPLATES = defineShopifyRouteTemplates({
  collection: "/shop/:collectionHandle",
  collectionList: "/categories",
  blog: "/archive/:blogHandle",
});

export function productPath(productHandle: string): string {
  return getStandardRoute(ROUTE_TEMPLATES, "product", { productHandle });
}

export function collectionPath(collectionHandle: string): string {
  return getStandardRoute(ROUTE_TEMPLATES, "collection", { collectionHandle });
}

export function blogPath(blogHandle: string): string {
  return getStandardRoute(ROUTE_TEMPLATES, "blog", { blogHandle });
}

export function pagePath(pageHandle: string): string {
  return getStandardRoute(ROUTE_TEMPLATES, "page", { pageHandle });
}

export function policyPath(policyHandle: string): string {
  return getStandardRoute(ROUTE_TEMPLATES, "policy", { policyHandle });
}

export function articlePath(articleHandle: string): string {
  return `/journal/${encodeURIComponent(articleHandle)}`;
}
