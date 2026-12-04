import { serveAgentsMd } from "@weaverse/hydrogen/next/server";

import { DEFAULT_LOCALE, localeI18n } from "@/lib/i18n/locales";
import { siteBaseUrl } from "@/lib/routes/site";
import { createStorefrontReadClient } from "@/lib/storefront/shopify/client";
import { readShopifyCatalogConfig } from "@/lib/storefront/shopify/env";

/**
 * The store's agent instructions (`/agents.md`, `/llms.txt`): Shopify's file
 * for the store, with its links pointing at this storefront, in the default
 * market. The SDK sets the response's own cache headers.
 */
export function agentsMdResponse(request: Request): Promise<Response> {
  return serveAgentsMd({
    request,
    storefront: createStorefrontReadClient(
      readShopifyCatalogConfig(process.env),
      localeI18n(DEFAULT_LOCALE),
    ),
    origin: siteBaseUrl(),
  });
}
