/**
 * Shopify app proxy URLs (`/apps/*`, `/a/*`, `/community/*`, `/tools/*`),
 * forwarded to the store so installed apps' pages work on this storefront.
 *
 * Off unless `APP_PROXY_PREFIXES` names a prefix. Proxied pages run on the
 * storefront's own origin, so a store lists only prefixes its trusted apps use.
 */

import { createAppProxyServerHandlers } from "@shopify/hydrogen";

import { CUSTOMER_ACCOUNT_COOKIE_NAME } from "@/lib/account/session-cookie";

type AppProxyOptions = NonNullable<
  Parameters<typeof createAppProxyServerHandlers>[0]
>;
type AppProxyPrefix = NonNullable<AppProxyOptions["prefixes"]>[number];

const APP_PROXY_PREFIXES: readonly AppProxyPrefix[] = [
  "apps",
  "a",
  "community",
  "tools",
];

/** Cookies that identify the cart and the customer; no app may read them. */
const PRIVATE_COOKIES = new Set(["cart", CUSTOMER_ACCOUNT_COOKIE_NAME]);

let cachedSource: string | undefined;
let cachedPrefixes: readonly AppProxyPrefix[] = [];

/**
 * The prefixes to forward, from a comma-separated list such as `apps,a`. An
 * unknown name is reported and skipped: a typo must not take the store down.
 */
export function readAppProxyPrefixes(
  value = process.env.APP_PROXY_PREFIXES ?? "",
): readonly AppProxyPrefix[] {
  if (value === cachedSource) {
    return cachedPrefixes;
  }
  const names = value
    .split(",")
    .map((name) => name.trim().replace(/^\/+|\/+$/g, ""))
    .filter(Boolean);
  const unknown = names.filter(
    (name) => !APP_PROXY_PREFIXES.includes(name as AppProxyPrefix),
  );
  if (unknown.length > 0) {
    console.error(
      `[app-proxy] APP_PROXY_PREFIXES ignores ${unknown.join(", ")}. Use any of: ${APP_PROXY_PREFIXES.join(", ")}.`,
    );
  }
  cachedSource = value;
  cachedPrefixes = APP_PROXY_PREFIXES.filter((name) => names.includes(name));
  return cachedPrefixes;
}

/** Whether a locale-free path belongs to a forwarded prefix. */
export function isAppProxyPath(path: string): boolean {
  return readAppProxyPrefixes().some(
    (prefix) => path === `/${prefix}` || path.startsWith(`/${prefix}/`),
  );
}

/** Private responses: an app page can show the signed-in customer's data. */
export function appProxyHandlers() {
  return createAppProxyServerHandlers({
    prefixes: [...readAppProxyPrefixes()],
    personalized: true,
  });
}

/**
 * The request as an app may see it. Hydrogen forwards the request's cookies,
 * and Forward's own hold the cart key and the customer session.
 */
export function withoutPrivateHeaders(request: Request): Request {
  const headers = new Headers(request.headers);
  /* Vercel's own headers can carry the deployment's identity token. */
  for (const name of [...headers.keys()]) {
    if (name.startsWith("x-vercel-")) {
      headers.delete(name);
    }
  }
  const cookies = (headers.get("cookie") ?? "")
    .split(";")
    .map((cookie) => cookie.trim())
    .filter(
      (cookie) =>
        cookie !== "" && !PRIVATE_COOKIES.has(cookie.split("=", 1)[0] ?? ""),
    );
  if (cookies.length > 0) {
    headers.set("cookie", cookies.join("; "));
  } else {
    headers.delete("cookie");
  }
  return new Request(request, { headers });
}
