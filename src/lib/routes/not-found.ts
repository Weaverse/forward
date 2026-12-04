import { headers } from "next/headers";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { connection } from "next/server";

import { findShopifyRedirect, STOREFRONT_URL_HEADER } from "./shopify-routes";

/**
 * `notFound()`, unless Shopify would send the URL elsewhere: `/admin` to the
 * store's admin, Shopify's default resource paths to Forward's, and the
 * store's own URL redirects.
 *
 * Routes call this where they would call `notFound()`, so ordinary pages never
 * pay for the lookup. With Cache Components the route's shell has already
 * streamed with a 200 by then, so the redirect happens in the browser and a
 * miss renders the `noindex` not-found page.
 */
export async function shopifyRedirectOrNotFound(): Promise<never> {
  /* The lookup is request-time: Hydrogen's client reads the clock and
   * `crypto.randomUUID()`, which a prerender rejects. */
  await connection();
  const url = (await headers()).get(STOREFRONT_URL_HEADER);
  const target = url === null ? null : await findShopifyRedirect(url);
  if (target === null) notFound();
  if (target.permanent) permanentRedirect(target.location);
  redirect(target.location);
}
