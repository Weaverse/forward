/**
 * Shopify-owned routing: the routes Hydrogen answers before Next routes a
 * request (`/.well-known/ucp`, `/checkout`, `/cart.js`, the Storefront API
 * proxy, `?variant=` product links…) and the redirects it answers after Next
 * found nothing (`/admin`, Shopify's default resource paths, the store's URL
 * redirects).
 */

import {
  createPredictiveSearchServerHandlers,
  createShopifyRequestContext,
  createShopifyRouteHandler,
  defineShopifyRouteTemplates,
  createStorefrontClient,
  handleShopifyRedirects,
} from "@shopify/hydrogen";
import type { ShopifyRouteHandlerContext } from "@shopify/hydrogen";

import { runtimeEnvironment } from "@/lib/cart/shopify-cart";
import { readTrustedBuyerIp } from "@/lib/cart/shopify-cart-server";
import type { LocaleI18n } from "@/lib/i18n/locales";
import { SHOPIFY_I18N } from "@/lib/i18n/shopify-i18n";
import {
  PREDICTIVE_SEARCH_PATH,
  PREDICTIVE_SEARCH_SETTINGS,
} from "@/lib/storefront/predictive-search";
import {
  type EnvSource,
  readShopifyCatalogConfig,
} from "@/lib/storefront/shopify/env";
import { ShopifyConfigurationError } from "@/lib/storefront/shopify/errors";
import {
  type MarketSearchOptions,
  parseMarketSearchRequest,
  searchInMarket,
  supportsPredictiveSearch,
} from "@/lib/storefront/shopify/predictive-search-market";

/**
 * Forward's paths for Shopify's standard routes, wherever they differ from
 * Shopify's own. Products, pages, policies, search and cart keep Shopify's
 * paths. An article lives at `/journal/:articleHandle`, which a template
 * cannot express (it must name the blog), so `/blogs/:blog/:article` keeps
 * its `next.config.ts` redirect.
 */
export const ROUTE_TEMPLATES = defineShopifyRouteTemplates({
  collection: "/shop/:collectionHandle",
  collectionList: "/categories",
  blog: "/archive/:blogHandle",
});

const HYDROGEN_PREDICTIVE_SEARCH = createPredictiveSearchServerHandlers({
  path: PREDICTIVE_SEARCH_PATH,
  limit: PREDICTIVE_SEARCH_SETTINGS.limit,
  types: [...PREDICTIVE_SEARCH_SETTINGS.types],
});

type PredictiveSearchContext = Omit<
  ShopifyRouteHandlerContext,
  "sessionManager"
>;

/**
 * Predictive search in a market whose language Shopify's predictive search
 * does not match in (Japanese): the full `search` query, in the request's own
 * market, so Shopify returns only what that market publishes, with its prices.
 * Errors answer in the shape of Hydrogen's handler.
 */
async function marketSearch({
  request,
  storefrontClient,
}: PredictiveSearchContext) {
  let options: MarketSearchOptions;
  try {
    options = parseMarketSearchRequest(request);
  } catch (error) {
    return predictiveSearchError(
      error instanceof Error
        ? error.message
        : "Invalid predictive search request",
    );
  }
  try {
    const { data, headers } = await searchInMarket(
      storefrontClient,
      options,
      request.signal,
    );
    return {
      type: "json" as const,
      data,
      headers: proxyResponseHeaders(headers),
    };
  } catch (error) {
    if (!request.signal.aborted) {
      console.error("[predictive-search] market search failed", error);
    }
    return predictiveSearchError("Predictive search request failed");
  }
}

/**
 * The upstream headers minus the ones that describe the upstream body, as
 * Hydrogen's `createProxyResponseHeaders` does (it is not exported).
 */
function proxyResponseHeaders(upstream: Headers): Headers {
  const headers = new Headers(upstream);
  headers.delete("content-encoding");
  headers.delete("content-length");
  headers.delete("server-timing");
  return headers;
}

function predictiveSearchError(message: string) {
  return {
    type: "error" as const,
    error: { code: "invalid_predictive_search_request", message },
  };
}

/**
 * `GET /api/predictive-search?q=…`, Hydrogen's handler with its built-in
 * query. The browser calls it under the page's locale prefix
 * (`/de-de/api/predictive-search`), so the request context matches that
 * market and the results carry its prices and translations; the unprefixed
 * path is the default market. A market in a language predictive search does
 * not support uses the full `search` query in that market instead.
 */
export const PREDICTIVE_SEARCH_HANDLERS = {
  get: createShopifyRouteHandler(
    PREDICTIVE_SEARCH_PATH,
    "GET",
    async function predictiveSearch(context: PredictiveSearchContext) {
      if (supportsPredictiveSearch(context.requestContext.locale.language)) {
        return HYDROGEN_PREDICTIVE_SEARCH.get(context);
      }
      return marketSearch(context);
    },
  ),
};

/**
 * Carries the URL the shopper asked for to `not-found`, which Next renders
 * under the proxy's rewritten path. The name is Hydrogen's.
 */
export const STOREFRONT_URL_HEADER = "x-storefront-url";

function trustedBuyerIp(headers: Headers, source: EnvSource): string | null {
  try {
    return readTrustedBuyerIp(headers, runtimeEnvironment(source.NODE_ENV));
  } catch {
    return null;
  }
}

/**
 * The request context and Storefront client `handleShopifyRoutes` runs with,
 * or `null` when Shopify is not configured: the proxy is not the
 * configuration gate, and the page the request reaches fails closed itself.
 *
 * A request with no trusted buyer IP gets a client without buyer context, so
 * one missing header degrades the Storefront API proxy instead of the page.
 * `locale` is the market the request context runs in, when the caller knows it.
 */
export function createShopifyRouteContext(
  request: Request,
  source: EnvSource = process.env,
  locale?: LocaleI18n,
) {
  let config: ReturnType<typeof readShopifyCatalogConfig>;
  try {
    config = readShopifyCatalogConfig(source);
  } catch (error) {
    if (error instanceof ShopifyConfigurationError) return null;
    throw error;
  }
  const clientConfig = {
    storeDomain: config.storeDomain,
    privateStorefrontToken: config.privateStorefrontToken,
  };
  const buyerIp = trustedBuyerIp(request.headers, source);
  if (buyerIp === null) {
    const requestContext = createShopifyRequestContext({
      request,
      i18n: SHOPIFY_I18N,
      locale,
    });
    const storefrontClient = createStorefrontClient({
      type: "private_no_buyer_context",
      requestContext,
      config: clientConfig,
    });
    return { requestContext, storefrontClient };
  }
  const requestContext = createShopifyRequestContext({
    request,
    i18n: SHOPIFY_I18N,
    locale,
    buyerIp,
  });
  const storefrontClient = createStorefrontClient({
    type: "private",
    requestContext,
    config: clientConfig,
  });
  return { requestContext, storefrontClient };
}

/**
 * Where Shopify would send a URL Forward has no page for, or `null`. A
 * permanent redirect stays permanent.
 */
export async function findShopifyRedirect(
  url: string,
  source: EnvSource = process.env,
): Promise<{ location: string; permanent: boolean } | null> {
  const request = new Request(url);
  const context = createShopifyRouteContext(request, source);
  if (context === null) return null;
  const response = await handleShopifyRedirects({
    request,
    storefrontClient: context.storefrontClient,
    routeTemplates: ROUTE_TEMPLATES,
  });
  const location = response?.headers.get("location");
  if (response == null || location == null) return null;
  return {
    location,
    permanent: response.status === 301 || response.status === 308,
  };
}
