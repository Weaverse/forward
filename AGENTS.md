# Repository guidance

## Project

Forward is a fresh Next.js App Router storefront theme using
`@shopify/hydrogen@preview`, powered by Weaverse.

Weaverse maintainers must also read `.weaverse/AGENTS.md` (internal; absent
from scaffolded copies).

## Architecture constraints

- The catalog is the store's. No theme-side table decides which products are
  approved, what category or activities they have, or which facets exist:
  `category` is `productType`, `activities` are the product's tags, colorway
  ids derive from the published Color values, related products are the store's
  other items of the same type, and facets come from the Storefront API's own
  filter connection. A facet value's `input` is opaque Shopify JSON that
  round-trips through the URL untouched, so a filter a merchant enables in
  Search & Discovery works with no code change. Sort options are Shopify sort
  keys. Never reintroduce an approved-handle allowlist or a presentation
  profile table — both made the theme unable to run on another store.
- Routes compose named sections from `src/sections/`; they do not inline
  section markup. A section is pure presentation: every piece of content and
  data arrives as props, and the page owns the `storefront` reads. Sections
  never import the data source, and a section reused by more than one route
  takes its variations as props rather than forking into a near-copy.
- Functional, stateful, and security-owned surfaces are not sections and stay
  theme-owned: Cart and `/account/**`. Header and Footer are theme-owned
  components configured through theme settings, never Weaverse global sections.
- Catalog browsing is composed. A collection is
  the `main-collection` tree — `mc--toolbar` and `mc--content`, with
  `mc--filters` and `mc--product-grid` under content — and `/shop` is the
  `ALL_PRODUCTS` page type with the `all-products` tree (`ap--header`,
  `ap--toolbar`, `ap--product-grid`). Both browse shells render through the
  shared `Section`, full width by default so the toolbar stays full-bleed; the
  `/shop` heading and lede sit in `ap--header` on the page measure. Query
  state stays theme-owned: the route validates the facet params, the sort and the cursor, reads one page through
  `getCollectionPage`/`getProductsPage`, and hands the result down as `browse`.
  A section never parses a param or decides what a filter means, so reordering
  the tree cannot change which products a URL selects.
- The collection list is the Weaverse
  `COLLECTION_LIST` page at `/categories` (`main-collection-list` with
  `cl--header` and `cl--grid`, collections from the route). Only the URL says
  "categories": a Forward category is still a product's `productType`, so code,
  schema and Studio call it the collection list. `/collections` redirects and
  maps there; `/collections/all` and `/collections/:handle` keep `/shop`.
- A Shopify blog is the Weaverse `BLOG` page at
  `/archive/:blog` (`main-blog`, blog from the route); an article keeps
  `/journal/:article` by its own handle, the newest winning a cross-blog
  collision; `/journal` is the Weaverse `CUSTOM` page `journal`, composed from
  `all-articles`, which reads every article in its own loader. Both shells
  hand their articles to the shared `af--header`, `af--lead` and `af--grid`
  children through `ArticleFeedContext`. Shopify's
  `/blogs/*` paths redirect and map to these by pattern, never by a blog
  handle the theme assumes.
- The PDP buy block is the composable
  `main-product` section, split into `mp--media`, `mp--info` and one `mp--*`
  child per element. The section shell alone owns the `colorway`/`size` query
  state and shares the resolved selection through `MainProductContext`; all
  cart logic stays inside the shared `AddToCartForm`.
- `product-spotlight` may embed the shared
  `AddToCartForm` (`src/components/add-to-cart-form.tsx`) with a selection held
  in component state. It never reads or writes the PDP's `colorway`/`size`
  query state, and all cart logic stays inside the shared form.
- A Weaverse component is the default export of its file and exports its
  `schema` from that same file, so settings and markup cannot drift apart and
  the registry cannot pair them up wrongly. This is the one place beyond Next's
  route files where a default export is correct: the SDK reads `default` off
  the module. Sections that are *not* Weaverse components keep named exports.
  The registry in `src/lib/weaverse/components.ts` is the only list the SDK
  sees; a component absent from it cannot be composed.
- A Weaverse project always ships its default templates. A page renders
  exactly as authored — an empty template renders empty — and no route or
  section substitutes a default composition for what the page omits. A route
  with no Weaverse page answers `notFound()`.
- Theme settings live one group per file under `src/lib/weaverse/settings/`,
  each declared `as const satisfies WeaverseNextThemeSchemaGroup`.
  `settings/types.ts` derives `ThemeSettings` from those declarations, so
  renaming an input breaks its consumers at compile time instead of silently
  reading `undefined`.
- Shared editorial elements — `Heading`, `Subheading`, `Paragraph`, `Button` —
  are registered Weaverse components that render through the existing
  presentation recipes, so copy authored in Studio and copy authored in a
  route render identically.
- `src/app/globals.css` is the only target global stylesheet: Tailwind import,
  one semantic `@theme` token set, and minimal document-level base rules only.
  Components/routes own presentation through utilities; use `cn()` for
  conditions and `cva` for reusable variants. Do not add global component
  selectors to hide a partial migration.
- Replace shopper-visible source-regex assertions with rendered DOM,
  interaction, or browser behavior coverage before migrating their styles.
  JSDOM does not prove layout, overflow, responsive visibility, focus geometry,
  or reduced motion; keep those contracts in the permanent browser suite.

## Markets

- The locale list is the `LOCALES` const in `src/lib/i18n/locales.ts`; a
  market is added there and nowhere else.
- Rendered routes live under `src/app/[mode]/[locale]/`. Neither the mode nor
  the default locale appears in a URL: `src/proxy.ts` 308-redirects `/en-us/*`
  to the unprefixed path, and rewrites every page to `/live/<locale>/*`, or to
  `/studio/<locale>/*` when the request carries Weaverse Studio's query
  (`src/lib/weaverse/render-mode.ts`). Route handlers, `robots` and `sitemap`
  stay outside the segments.
- Before markets, `src/proxy.ts` runs Hydrogen's `handleShopifyRoutes` on
  every request but Next's build output (`/.well-known/ucp`, `/checkout`,
  `/cart.js`, the Storefront API proxy, `?variant=` links). Never narrow its
  matcher or whitelist Hydrogen paths. A route that would 404 calls
  `shopifyRedirectOrNotFound()` instead of `notFound()`, so `/admin` and the
  store's URL redirects still redirect. `ROUTE_TEMPLATES` in
  `src/lib/routes/shopify-routes.ts` maps Shopify's paths to Forward's.
- Every read is scoped to the request's market through
  `getStorefront(locale)`; Weaverse loaders read it with `loaderLocale`.
  Prices carry their own currency and are never derived from the locale.
- `next/link` is imported only by `src/components/link.tsx`; everything else
  uses that `Link`, which prefixes the current market (Oxlint enforces this).
- Client code reads the path through `usePathname` from
  `src/lib/i18n/locale-context.tsx`, never `next/navigation`'s: during server
  rendering Next reports the proxy's `/en-us/*` rewrite target (Oxlint enforces
  this too).
- A market has three identities, never interchanged: the URL id (`de-de`),
  BCP-47 (`de-DE`, `localeTag`), and Shopify's enums (`{ language: "DE",
  country: "DE" }`). Weaverse's request `i18n.locale` is BCP-47; loaders map
  `language` + `country` back to the URL id (`loaderLocale`).
- The theme schema's `i18n` (markets, `staticContent`, `translation: true`) is
  derived from `LOCALES`, so Studio's market selector and Translation Manager
  see exactly the markets the storefront serves.
- Theme-owned copy lives in `src/translations/`: `en.json` is the source
  (`STATIC_CONTENT`, re-exported with `TranslationKey` from
  `src/lib/i18n/static-content.ts`), and `de.json` / `fr.json` / `ja.json`
  translate it. `themeContent(locale)` (`src/lib/i18n/theme-content.ts`,
  server-only by convention so browsers get one language) merges the market's
  language over English and passes it as `staticContent`; a Studio translation
  still wins. A new English key needs the same key in every bundle (a test
  checks keys and `{{placeholders}}`). Copy is never hardcoded in markup:
  client components use `useT()`, Server Components render text through
  `<T k>` (so Studio's live edits reach it) and use `getTranslator(locale)`
  only for attributes and metadata. Server
  components that DOM tests render take the page's `t` as a prop. Every path
  resolves through the SDK's `createTranslate` (typed by `createTranslator`
  on the server, the root provider's `t` in the browser), which never resolves
  inherited keys and keeps an empty translation; the SDK's `useTranslation` is restricted to
  `src/lib/i18n/t.tsx` (Oxlint). Merchant-authored settings and Shopify
  content are not theme copy.
- Money and dates format with the market (`formatMoney(money, locale)`,
  `formatDate(iso, locale)`); there is no default.
- Every indexable page sets `alternates: marketAlternates(path, locale)`: a
  self-canonical always, `hreflang` + `x-default` only for the
  market-invariant allowlist in `src/lib/i18n/alternates.ts`. Handle routes
  never get prefix-swapped `hreflang`, and the sitemap stays on the default
  market, because Shopify handles are per-market data.
- Account flows keep the market through a localized `return_to` on the single
  Customer Account handler; protocol paths themselves stay unprefixed.

## Storefront data boundary

- Routes and visual components consume storefront data only through
  `getStorefront(locale)` exported from `src/lib/storefront/data-source.ts`.
  Never import Shopify queries or raw Shopify shapes directly in pages or
  components.
- Forward always runs against a real Shopify store. There is no static mode:
  an absent, partial or malformed Shopify environment throws a sanitized
  configuration error, so a build or route without credentials fails closed.
  Nothing falls back to fixtures — products, collections, content and menus
  alike.
  Menus are the merchant's as arranged: a menu the store has not set up is
  empty, and a link to another origin or to a route the theme lacks is left
  out. Failing closed is
  about malformed data, not about unfamiliar data: a product the theme has not
  seen, a colour it does not recognise, a collection it did not expect and a
  facet it has no renderer for are all ordinary, and only a truncated page, a
  broken shape or a media map that does not cover its colours is an error.
- Server catalog reads use `PRIVATE_STOREFRONT_API_TOKEN` with the Hydrogen
  `private_no_buyer_context` client. The private token must never reach browser
  code, props, logs, errors, tests, fixtures, or Git. Environment access stays
  in `src/lib/storefront/shopify/env.ts`.
- Unknown dynamic handles resolve to `null` from the data source and routes
  must translate that into `notFound()` — never invent content.
- Fixtures live in `tests/fixtures/storefront/` and are test data only; no
  runtime module under `src/` imports them (a test enforces it).
- The cart is the server-owned Shopify Cart API with a validated checkout
  handoff. There is no browser-local cart.
- Theme-owned copy (announcement, footer tagline, fallback imagery) comes from
  Weaverse theme settings; an unset setting renders nothing.
- Run `bun run check:graphql` (`hydrogen gql check`) after adding or changing
  any `gql()` document; the editor plugin does not run during `tsc`.

## Tooling

- Package manager and script runner: **Bun**, pinned by `packageManager` in
  `package.json` (`bun.lock` is committed; there is no `package-lock.json`).
  Match that version.
- Lint, format and tests: **Vite+** (`vite-plus`, the `vp` CLI), configured in
  `vite.config.ts`: `vp lint` (Oxlint), `vp fmt` (Oxfmt, also sorts imports)
  and `vp test` (Vitest, `node` and `dom` projects; DOM tests load
  `tests/dom/preload.ts`). The file is tooling-only: Next.js does not read it,
  and `vp dev` / `vp build` are never used — `next dev` / `next build` are.
  Biome and ESLint have been removed.
- Framework: Next.js App Router with strict TypeScript. Bun is a tooling
  decision only; the application stays Node-compatible.
- Shopify runtime: the preview-tagged `@shopify/hydrogen` package bootstrapped
  with `npx @shopify/hydrogen@preview setup`. Follow the generated
  `.agents/skills/` guidance for Hydrogen wiring in this Next.js app.
- Use Server Components by default; add Client Components only for real interactivity.
- Keep route definitions and route-check fixtures centralized rather than duplicating path strings.
- The public Storefront token reaches the browser through Weaverse's
  `publicEnv`, because Studio needs it to resolve default resources; it has no
  other browser use.
- Install only an exact registry-verified `@weaverse/hydrogen` version, never a
  dist-tag or range, so every upgrade is a reviewed change. Keep the Shopify data
  seam and the Weaverse composition seam separate: no Shopify credential,
  private token, or raw API payload may reach a Studio payload. Analytics
  pageview transport and deduplication are owned by the SDK; the theme must
  not reimplement them.
- `@weaverse/hydrogen` is the only Weaverse dependency; it ships the Next.js
  adapter itself and pins its own `@weaverse/react` and `@weaverse/schema`.
  Import every Weaverse API from its Next.js entries: `@weaverse/hydrogen/next`
  (it re-exports `@weaverse/schema`) and, for server-only code,
  `@weaverse/hydrogen/next/server`. Never import from `@weaverse/next`,
  `@weaverse/schema`, `@weaverse/react`, `@weaverse/core` or
  `@weaverse/hydrogen/react-router`: `@weaverse/next` is deprecated and not
  installed, the next three resolve only because the installer hoists the SDK's
  own dependencies, and the last is the React Router adapter (Oxlint enforces
  this).
- To preview the account pages locally without signing in, follow
  `.guides/cookbooks/customer-account-local-mock.md`. The mock bypasses
  authentication: remove it before committing.

## Required verification

Before handing off a change, run:

```bash
bun install --frozen-lockfile
bun run typecheck
bun run lint
bun run format:check
bun run test
bun run check:graphql
bun run build
bun run check:theme
bun run check:routes
bun run smoke:routes
bun run check
```

(`bun run check` composes typecheck → lint → format:check → test →
check:graphql → build → check:theme → check:routes; `smoke:routes` needs the
production build and is run separately.) `build`, and therefore `check`,
requires the Shopify environment.

Further credential-dependent gates:

- `bun run verify:live` requires the complete live Shopify configuration and
  runs the live build/route/read-only gates for both account-disabled and
  account-enabled states.
- `bun run verify:shopify` is the opt-in live read-only catalog verification.
  It asserts rules that hold for any store, never a fixed catalog.
- `bun run test:browser` aggregates `test:browser:live-account-disabled` and
  `test:browser:live-account-enabled` against fresh production builds. It fails when a required credential matrix
  cannot be established rather than skipping it.

Inspect the final git diff and keep generated/build output untracked.

## Safety

- Never commit secrets or `.env` files.
- Do not deploy, force-push, merge, or modify GitHub issues/PRs unless explicitly requested.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
