# Plan

## Dependencies

- `@weaverse/hydrogen` 6.6.1 → 6.7.0 (adds `serveAgentsMd` to
  `@weaverse/hydrogen/next/server`). `@shopify/hydrogen` stays 2026.10.4, the
  latest 2026.10.x.

## Agent instructions

- `agentsMdResponse(request)` (`src/lib/routes/agents-md.ts`):
  `serveAgentsMd({ request, storefront, origin: siteBaseUrl() })`, with
  `createStorefrontReadClient(readShopifyCatalogConfig(process.env),
  localeI18n(DEFAULT_LOCALE))` as the storefront. Without Shopify
  configuration it throws, like every other route (fail closed).
- `src/app/agents.md/route.ts` and `src/app/llms.txt/route.ts` export `GET`
  and `dynamic = "force-dynamic"`; the SDK sets `content-type:
  text/markdown` and its own `cache-control`.
- The proxy needs no change: `handleShopifyRoutes` passes these paths
  through, and paths with an extension are never localized.
- Both paths join `RESOURCE_ROUTES`, so `check:routes` and `smoke:routes`
  cover them.

## UCP discovery

- `/.well-known/ucp` is already served by `handleShopifyRoutes` (#146).
- `src/app/[locale]/layout.tsx` renders `<link rel="ucp"
  href="/.well-known/ucp" />` first in `<head>`. Remove it when the Hydrogen
  release with Shopify/hydrogen#4154 lands, or the tag renders twice.

## Files touched

- `package.json`, `bun.lock`
- `src/lib/routes/agents-md.ts` (new)
- `src/app/agents.md/route.ts`, `src/app/llms.txt/route.ts` (new)
- `src/app/[locale]/layout.tsx`
- `src/lib/routes/route-contract.ts`
