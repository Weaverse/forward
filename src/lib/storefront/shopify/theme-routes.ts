import {
  articlePath,
  blogPath,
  collectionPath,
} from "@/lib/routes/route-templates";
import { safeDecodeRouteSegment } from "@/lib/routes/segments";

/**
 * Shopify storefront paths and the theme routes that serve them.
 *
 * Menus and merchant-authored content both link with Shopify's own paths.
 * A blog maps to `/archive/<blog>`; an article keeps its own handle under
 * `/journal`, so its blog drops out of the path. A path with no route
 * here maps to `null`; the caller decides whether that is a dropped menu link
 * or a rejected content link.
 */
/** The handle a path names, decoded: the path helpers encode it again. */
function handleIn(match: RegExpMatchArray): string {
  return safeDecodeRouteSegment(match[1] ?? "");
}

const THEME_ROUTES: readonly [RegExp, (match: RegExpMatchArray) => string][] = [
  [/^\/$/, () => "/"],
  [/^\/collections$/, () => "/categories"],
  [/^\/collections\/all$/, () => "/shop"],
  [/^\/collections\/([^/]+)$/, (match) => collectionPath(handleIn(match))],
  [/^\/blogs\/([^/]+)$/, (match) => blogPath(handleIn(match))],
  [/^\/blogs\/[^/]+\/([^/]+)$/, (match) => articlePath(handleIn(match))],
  [
    /^\/(shop|categories|journal|archive|products|pages|policies)(\/[^/]+)?$/,
    (match) => match[0],
  ],
  [/^\/(search|account|cart)$/, (match) => match[0]],
];

/**
 * Shopify answers a market's reads with that market's subfolder on every path
 * (`/en-gb/collections/forward`). The theme `Link` prefixes the shopper's own
 * market, so a theme route never carries one.
 */
const MARKET_SUBFOLDER = /^\/[a-z]{2}(?:-[a-z]{2})?(?=\/|$)/;

export function toThemePath(href: string): string | null {
  /* A link in merchant content can carry a query or a fragment. */
  const suffix = /[?#].*$/s.exec(href)?.[0] ?? "";
  const path = href.slice(0, href.length - suffix.length);
  const route =
    matchThemeRoute(path) ??
    matchThemeRoute(path.replace(MARKET_SUBFOLDER, "") || "/");
  return route === null ? null : `${route}${suffix}`;
}

function matchThemeRoute(path: string): string | null {
  for (const [pattern, route] of THEME_ROUTES) {
    const match = path.match(pattern);
    if (match !== null) {
      return route(match);
    }
  }
  return null;
}
