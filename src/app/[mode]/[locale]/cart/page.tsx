import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";

import { CartViewed } from "@/lib/analytics";
import { readShopifyCart, type ShopifyCartData } from "@/lib/cart/shopify-cart";
import {
  CartAnalytics,
  ShopifyCartProvider,
} from "@/lib/cart/shopify-cart-react";
import { DEFAULT_LOCALE, parseLocale } from "@/lib/i18n/locales";
import { translatedMetadata } from "@/lib/i18n/translator";
import { ShopifyCartView } from "./shopify-cart-view";

/* Personal to the shopper's session, so it renders per request, and the
 * route opts out of instant-navigation validation. */
export const instant = false;

export function generateMetadata({
  params,
}: {
  params: Promise<{ mode: string; locale: string }>;
}): Promise<Metadata> {
  return translatedMetadata(params, {
    title: "cart.metaTitle",
    description: "cart.metaDescription",
    robots: { index: false, follow: false },
  });
}

export default async function CartPage({
  params,
}: {
  params: Promise<{ mode: string; locale: string }>;
}) {
  /* Request-time, never prerendered: Hydrogen's cart client reads the clock
   * and `crypto.randomUUID()`, which a prerender rejects. */
  await connection();
  const requestHeaders = await headers();
  /* The route's market: the cookie still holds the previous page's. */
  const locale = parseLocale((await params).locale) ?? DEFAULT_LOCALE;
  const data: ShopifyCartData = await readShopifyCart(
    new Request("https://forward.local/api/cart", {
      headers: requestHeaders,
    }),
    locale,
  );
  return (
    <ShopifyCartProvider initialData={data}>
      <CartAnalytics />
      <CartViewed />
      <ShopifyCartView />
    </ShopifyCartProvider>
  );
}
