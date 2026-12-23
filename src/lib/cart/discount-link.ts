/**
 * Shopify discount links: `/discount/SAVE10?redirect=/shop` applies the code
 * to the shopper's cart, or to a new one, and sends them on.
 *
 * Hydrogen answers these once it is given cart handlers. They are registered
 * for these paths only: on any other request they would also answer
 * `/api/cart`, whose route handler keeps the cart key out of the browser.
 */

import { handleShopifyRoutes } from "@shopify/hydrogen";

import { getCustomerAccountRuntime } from "@/lib/account/customer-account";
import { createCustomerAccountSessionManager } from "@/lib/account/session-manager";
import { ROUTE_TEMPLATES } from "@/lib/routes/route-templates";
import { createShopifyRouteContext } from "@/lib/routes/shopify-routes";

import { runtimeEnvironment, shopifyCartHandlers } from "./shopify-cart";
import { hardenCartResponseHeaders } from "./shopify-cart-server";

/** Whether a locale-free path is a discount link. */
export function isDiscountLinkPath(path: string): boolean {
  return /^\/discount\/[^/]+\/?$/i.test(path);
}

/** Hydrogen's answer to a discount link, or `null` without a Shopify store. */
export async function discountLinkResponse(
  request: Request,
): Promise<Response | null> {
  const context = createShopifyRouteContext(request);
  if (context === null) {
    return null;
  }
  const options = { request, ...context, routeTemplates: ROUTE_TEMPLATES };
  const account = getCustomerAccountRuntime();
  const response = await (account === null
    ? handleShopifyRoutes({ ...options, handlers: [shopifyCartHandlers] })
    : handleShopifyRoutes({
        ...options,
        handlers: [account.cartHandlers],
        sessionManager: await createCustomerAccountSessionManager({
          config: account.config,
          cookieHeader: request.headers.get("cookie"),
        }),
      }));
  if (response === null) {
    return null;
  }
  /* Hydrogen's `cart` cookie is readable by scripts; Forward's never is. */
  return new Response(response.body, {
    status: response.status,
    headers: hardenCartResponseHeaders(
      response.headers,
      runtimeEnvironment(process.env.NODE_ENV),
    ),
  });
}
