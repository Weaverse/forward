/**
 * Route contract for the Forward storefront.
 *
 * This module is the single owner of the route topology defined in
 * `.weaverse/specs/2026-08-05--fresh-next-theme-foundation/README.md`
 * (Shared Contract 0.6-draft). Build validation (`bun run check:routes`),
 * production smoke (`bun run smoke:routes`), unit tests, and shell UI all
 * read from here instead of duplicating path strings.
 */

export type RouteCategory =
  | "storefront"
  | "commerce"
  | "editorial"
  | "content"
  | "account"
  | "resource";

export interface RouteSmoke {
  /** Concrete path hit against a production server. */
  path: string;
  /** Expected HTTP status from `next start`. */
  expectedStatus: number;
  /** Optional media type prefix expected from the response. */
  expectedContentType?: string;
  /**
   * The page is composed in Weaverse, so what it renders is whatever the
   * merchant authored; an empty template renders empty. Only theme-rendered
   * routes are held to a fixed page shape.
   */
  composed?: true;
  /**
   * The route renders its not-found page. With Cache Components the shell has
   * streamed by then, so the status is 200 and the page carries
   * `<meta name="robots" content="noindex">`. Its content renders in the
   * browser (React recovers the page's Suspense boundary there), so the
   * server HTML holds no heading; the browser suite checks it.
   */
  notFound?: true;
}

/** A not-found page streamed after the shell: 200, `noindex`. */
const STREAMED_NOT_FOUND = {
  expectedStatus: 200,
  expectedContentType: "text/html",
  notFound: true,
} as const;

export interface RouteContractEntry {
  /** App Router pattern, e.g. `/shop/[collectionHandle]`. */
  pattern: string;
  label: string;
  category: RouteCategory;
  smoke: RouteSmoke;
}

export interface RedirectContractEntry {
  /** `next.config.ts` source pattern (`:param` syntax). */
  source: string;
  /** Redirect destination pattern (`:param` syntax). */
  destination: string;
  permanent: true;
  smoke: {
    path: string;
    expectedLocation: string;
  };
}

/**
 * Route-smoke fixture handles only. Approved in the foundation spec; they are
 * NOT resolved production handles and must never leak into live data clients.
 */
export const SMOKE_FIXTURES = {
  productHandles: [
    "weatherline-shell",
    "ridge-30-field-pack",
    "talus-trail-shoe",
  ],
  collectionHandle: "outerwear",
  articleHandle: "layering-for-moving-weather",
  blogHandle: "field-notes",
  pageHandle: "about-forward",
  policyHandle: "shipping-policy",
  orderId: "1001",
} as const;

const PRIMARY_PRODUCT_FIXTURE = SMOKE_FIXTURES.productHandles[0];

export const CANONICAL_ROUTES: readonly RouteContractEntry[] = [
  {
    pattern: "/",
    label: "Home",
    category: "storefront",
    smoke: { path: "/", expectedStatus: 200, composed: true },
  },
  {
    pattern: "/shop",
    label: "Shop",
    category: "commerce",
    smoke: { path: "/shop", expectedStatus: 200, composed: true },
  },
  {
    pattern: "/categories",
    label: "Collection list",
    category: "commerce",
    smoke: { path: "/categories", expectedStatus: 200, composed: true },
  },
  {
    pattern: "/shop/[collectionHandle]",
    label: "Collection",
    category: "commerce",
    smoke: {
      path: `/shop/${SMOKE_FIXTURES.collectionHandle}`,
      expectedStatus: 200,
      composed: true,
    },
  },
  {
    pattern: "/products/[productHandle]",
    label: "Product",
    category: "commerce",
    smoke: {
      path: `/products/${PRIMARY_PRODUCT_FIXTURE}`,
      expectedStatus: 200,
      composed: true,
    },
  },
  {
    pattern: "/search",
    label: "Search",
    category: "commerce",
    smoke: { path: "/search", expectedStatus: 200 },
  },
  {
    pattern: "/cart",
    label: "Cart",
    category: "commerce",
    smoke: { path: "/cart", expectedStatus: 200 },
  },
  /*
   * Weaverse custom pages are all rendered by one internal route. Merchants
   * create them at paths this repository cannot know ahead of time, so there
   * is no route file per page. The entries below pin the pathnames the
   * storefront ships with, which is what the smoke run actually exercises.
   */
  {
    pattern: "/[...slug]",
    label: "Journal custom page",
    category: "editorial",
    smoke: { path: "/journal", expectedStatus: 200, composed: true },
  },
  {
    pattern: "/[...slug]",
    label: "About Forward custom page",
    category: "content",
    smoke: { path: "/about", expectedStatus: 200, composed: true },
  },
  {
    pattern: "/[...slug]",
    label: "Materials custom page",
    category: "content",
    smoke: { path: "/materials", expectedStatus: 200, composed: true },
  },
  {
    pattern: "/[...slug]",
    label: "Field testing custom page",
    category: "content",
    smoke: { path: "/field-testing", expectedStatus: 200, composed: true },
  },
  {
    pattern: "/archive/[blogHandle]",
    label: "Blog",
    category: "editorial",
    smoke: {
      path: `/archive/${SMOKE_FIXTURES.blogHandle}`,
      expectedStatus: 200,
      composed: true,
    },
  },
  {
    pattern: "/journal/[articleHandle]",
    label: "Journal article",
    category: "editorial",
    smoke: {
      path: `/journal/${SMOKE_FIXTURES.articleHandle}`,
      expectedStatus: 200,
      composed: true,
    },
  },
  {
    pattern: "/pages/[pageHandle]",
    label: "Store page",
    category: "content",
    smoke: {
      path: `/pages/${SMOKE_FIXTURES.pageHandle}`,
      expectedStatus: 200,
      composed: true,
    },
  },
  {
    pattern: "/policies/[policyHandle]",
    label: "Policy",
    category: "content",
    smoke: {
      path: `/policies/${SMOKE_FIXTURES.policyHandle}`,
      expectedStatus: 200,
    },
  },
  /*
   * Account routes are authenticated Customer Account surfaces. Their smoke
   * expectation is the disabled-configuration contract, which is the only
   * state reachable without account credentials: one generic 404 with no
   * account affordance. Signed-in behavior is covered by hosted QA.
   */
  {
    pattern: "/account",
    label: "Account overview",
    category: "account",
    smoke: {
      path: "/account",
      expectedStatus: 404,
      expectedContentType: "text/html",
    },
  },
  {
    pattern: "/account/orders",
    label: "Order history",
    category: "account",
    smoke: {
      path: "/account/orders",
      expectedStatus: 404,
      expectedContentType: "text/html",
    },
  },
  {
    pattern: "/account/orders/[orderId]",
    label: "Order detail",
    category: "account",
    smoke: {
      path: `/account/orders/${SMOKE_FIXTURES.orderId}`,
      expectedStatus: 404,
      expectedContentType: "text/html",
    },
  },
  {
    pattern: "/account/addresses",
    label: "Addresses",
    category: "account",
    smoke: {
      path: "/account/addresses",
      expectedStatus: 404,
      expectedContentType: "text/html",
    },
  },
] as const;

/**
 * Theme-owned custom compositions. These are Forward's own routes, not Shopify
 * regular pages (`/pages/*`) or articles (`/journal/*`), so shell navigation
 * surfaces them under their own heading instead of mixing them into the
 * Shopify-owned menu columns.
 */
export const THEME_CUSTOM_PAGE_LINKS = [
  { href: "/about", label: "Inside Forward" },
  { href: "/materials", label: "Material library" },
  { href: "/field-testing", label: "Field testing" },
] as const;

/**
 * Customer Account protocol paths.
 *
 * `proxy.ts` owns these before App Router routing whenever the account tuple
 * is configured, so no `page.tsx`/`route.ts` may exist at any of them. Without
 * that configuration they answer the same generic 404 as any unknown path,
 * which is what the smoke gate asserts.
 */
export const ACCOUNT_PROTOCOL_PATHS = [
  "/account/login",
  "/account/authorize",
  "/account/refresh",
  "/account/logout",
] as const;

export const ACCOUNT_PROTOCOL_SMOKES: readonly RouteSmoke[] =
  ACCOUNT_PROTOCOL_PATHS.map((path) => ({
    path,
    expectedStatus: 404,
    expectedContentType: "text/html",
  }));

export const RESOURCE_ROUTES: readonly RouteContractEntry[] = [
  {
    pattern: "/robots.txt",
    label: "Robots",
    category: "resource",
    smoke: {
      path: "/robots.txt",
      expectedStatus: 200,
      expectedContentType: "text/plain",
    },
  },
  {
    pattern: "/sitemap.xml",
    label: "Sitemap",
    category: "resource",
    smoke: {
      path: "/sitemap.xml",
      expectedStatus: 200,
      expectedContentType: "application/xml",
    },
  },
  {
    pattern: "/agents.md",
    label: "Agent instructions",
    category: "resource",
    smoke: {
      path: "/agents.md",
      expectedStatus: 200,
      expectedContentType: "text/markdown",
    },
  },
  {
    pattern: "/llms.txt",
    label: "LLM instructions",
    category: "resource",
    smoke: {
      path: "/llms.txt",
      expectedStatus: 200,
      expectedContentType: "text/markdown",
    },
  },
] as const;

export const ROUTE_CONTRACT: readonly RouteContractEntry[] = [
  ...CANONICAL_ROUTES,
  ...RESOURCE_ROUTES,
] as const;

/** A path that must exercise the root `not-found.tsx`, never a dynamic route. */
/**
 * The proxy's market routing, exercised over HTTP: a non-default locale is
 * served under its prefix, an unknown prefix is an ordinary missing page, and
 * naming the default locale redirects to the unprefixed URL.
 */
export const LOCALE_SMOKES: {
  pages: readonly RouteSmoke[];
  redirects: readonly { path: string; expectedLocation: string }[];
} = {
  pages: [
    { path: "/de-de/shop", expectedStatus: 200, composed: true },
    {
      path: `/ja-jp/products/${PRIMARY_PRODUCT_FIXTURE}`,
      expectedStatus: 200,
      composed: true,
    },
    { path: "/fr-fr/cart", expectedStatus: 200 },
    { path: "/xx-yy/shop", ...STREAMED_NOT_FOUND },
  ],
  redirects: [
    { path: "/en-us", expectedLocation: "/" },
    {
      path: "/en-us/shop?utm_source=route-smoke",
      expectedLocation: "/shop?utm_source=route-smoke",
    },
  ],
};

export const NOT_FOUND_SMOKE: RouteSmoke = {
  path: "/__forward-route-smoke-missing__",
  ...STREAMED_NOT_FOUND,
};

/** Dynamic fixture routes must reject unknown handles rather than invent data. */
export const DYNAMIC_NOT_FOUND_SMOKES: readonly RouteSmoke[] = [
  "/shop/__forward-missing__",
  "/products/__forward-missing__",
  "/journal/__forward-missing__",
  "/archive/__forward-missing__",
  "/pages/__forward-missing__",
  "/policies/__forward-missing__",
  "/account/orders/__forward-missing__",
].map((path) =>
  /* Without the account tuple the proxy answers every account path with a
   * real 404 before any page renders. */
  path.startsWith("/account/")
    ? { path, expectedStatus: 404, expectedContentType: "text/html" }
    : { path, ...STREAMED_NOT_FOUND },
);

/**
 * Shopify-compatibility redirects. Order matters: the literal
 * `/collections/all` case must precede the parameterised collection rule.
 */
export const REDIRECT_CONTRACT: readonly RedirectContractEntry[] = [
  {
    /* The collection list lives at `/categories`: a Forward category is a
     * product's `productType`, so only the URL says it. */
    source: "/collections",
    destination: "/categories",
    permanent: true,
    smoke: { path: "/collections", expectedLocation: "/categories" },
  },
  {
    source: "/collections/all",
    destination: "/shop",
    permanent: true,
    smoke: {
      path: "/collections/all?utm_source=route-smoke",
      expectedLocation: "/shop?utm_source=route-smoke",
    },
  },
  {
    source: "/collections/:collectionHandle",
    destination: "/shop/:collectionHandle",
    permanent: true,
    smoke: {
      path: `/collections/${SMOKE_FIXTURES.collectionHandle}`,
      expectedLocation: `/shop/${SMOKE_FIXTURES.collectionHandle}`,
    },
  },
  {
    source: "/blogs/:blogHandle",
    destination: "/archive/:blogHandle",
    permanent: true,
    smoke: {
      path: `/blogs/${SMOKE_FIXTURES.blogHandle}`,
      expectedLocation: `/archive/${SMOKE_FIXTURES.blogHandle}`,
    },
  },
  {
    /* Articles keep their own handle; the blog drops out of the path. */
    source: "/blogs/:blogHandle/:articleHandle",
    destination: "/journal/:articleHandle",
    permanent: true,
    smoke: {
      path: `/blogs/${SMOKE_FIXTURES.blogHandle}/${SMOKE_FIXTURES.articleHandle}`,
      expectedLocation: `/journal/${SMOKE_FIXTURES.articleHandle}`,
    },
  },
] as const;

/** Status code `next start` answers for `permanent: true` redirects. */
export const PERMANENT_REDIRECT_STATUS = 308;

/**
 * Normalizes an App Router build-manifest key (e.g. `/shop/[collectionHandle]/page`,
 * `/(marketing)/journal/page`, `/account/logout/route`, `/robots.txt/route`)
 * to its public route pattern. Returns `null` for entries that are not
 * addressable pages/handlers (default routes, parallel-route slots).
 */
export function normalizeAppRoutePattern(manifestKey: string): string | null {
  const segments = manifestKey.split("/").filter(Boolean);
  const leaf = segments.at(-1);
  if (leaf !== "page" && leaf !== "route") {
    return null;
  }
  const pathSegments = segments
    .slice(0, -1)
    .filter((segment) => !(segment.startsWith("(") && segment.endsWith(")")))
    .filter((segment) => !segment.startsWith("@"));
  if (pathSegments.some((segment) => segment === "_not-found")) {
    return null;
  }
  /* Rendered routes live under `app/[mode]/[locale]/`; the proxy serves them
   * at the mode- and locale-free path the contract names, so neither segment
   * is part of it. */
  if (pathSegments[0] === "[mode]" && pathSegments[1] === "[locale]") {
    pathSegments.splice(0, 2);
  }
  return `/${pathSegments.join("/")}`;
}

/**
 * Returns the required route patterns that are absent from the actual build
 * output. Empty array means the build satisfies the contract.
 */
export function findMissingRoutePatterns(
  actualPatterns: Iterable<string>,
): string[] {
  const actual = new Set(actualPatterns);
  return ROUTE_CONTRACT.map((entry) => entry.pattern).filter(
    (pattern) => !actual.has(pattern),
  );
}
