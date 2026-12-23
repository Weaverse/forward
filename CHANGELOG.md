# Changelog

## 2026.12.23

- [breaking] Catalog URLs use Shopify's own filter and sort params, such as `filter.v.price.gte=10` and `sort_by=price-ascending`. Old catalog URLs redirect to the new form in every market, but storefronts with their own code that reads or writes `sort`, `price-min`, `price-max` or JSON `filter.*` params need to move it to the new params (#195)
- [feature] Shopify discount links work: `/discount/<code>` applies the code to the shopper's cart, or to a new one, then redirects. The cart page lists the codes that apply (#195)
- [feature] App proxy URLs (`/apps`, `/a`, `/community`, `/tools`) can be forwarded to the store with the new `APP_PROXY_PREFIXES` variable. It is off by default, and the cart and customer session cookies are never forwarded (#195)
- [feature] The search page uses Shopify's product search in the page's market, with the store's total count and pagination. Ranking and matching are now Shopify's, so results can differ from before (#195)
- [feature] Collection, all-products and search pages send Shopify's standard collection view, collection update and search update events (#195)
- [fix] An invalid page cursor in the URL shows the first page instead of an error (#195)
- [fix] Links with a query or fragment in Shopify articles, pages and policies work, and no longer hide the whole page (#195)
- [fix] Emptying a cart that has a discount code no longer announces the code as rejected to screen readers (#195)
- Product, collection, blog, article, page and policy links are built in one place, `src/lib/routes/route-templates.ts` (#195)

## 2026.12.22

- [feature] Sections with nothing selected show Weaverse's placeholder art: heroes, slides and editorial images keep their image slot, and the product strip, product tiles and collection index show placeholder cards instead of an empty row (#183)
- [feature] New sections start from placeholder images and link only to pages every store has, such as `/shop` and `/journal`. The repair links in the product details and "Repair and journal" sections are empty by default and hidden until you set them (#183)
- [fix] Predictive search lists journal articles in every market (#187)
- [fix] Predictive search returns results in the Japan market. Shopify's predictive search does not support Japanese, so markets in an unsupported language use the full search query in their own market (#182)
- [fix] The footer and the account overview no longer link to pages of the demo store: the hardcoded "Field guide" links and the "Repair desk" card are gone, and every footer link column comes from the store's `footer` menu (#185)
- [fix] Next.js 16.5.3 includes the security fixes of 16.5.2: Server Action redirects, link prefetching, the proxy, image optimization and HEAD requests to streaming route handlers
- [fix] Signing in and out under `next dev` updates the cart's customer, as production builds do
- Upgrade `@shopify/hydrogen` to 2026.10.5, `@weaverse/hydrogen` to 6.9.0, Next.js to 16.5.3 and Vite+ to 1.11.1, with other minor dependencies

## 2026.12.8

- [breaking] Forward runs on Next.js Cache Components. Page routes move from `src/app/[locale]/` to `src/app/[mode]/[locale]/`, and the route options `revalidate`, `dynamic`, `fetchCache` and `runtime` no longer build: storefronts with their own routes need to move them and drop those options. A missing page now answers 200 with `noindex` instead of 404, and Shopify URL redirects happen in the browser instead of as a 301/308. Redirects made in the proxy, such as `/collections/all` to `/shop`, keep their status (#180)
- [feature] Published Weaverse pages and theme settings are cached and shared between visitors, and the home page is prerendered for every market. Changes published in Studio go live without a rebuild, after the cached copy refreshes (every minute, on the next visit). Weaverse Studio still renders each request (#180)
- [feature] The store's agent instructions are served at `/agents.md` and `/llms.txt`, and every page advertises the store's UCP profile with `<link rel="ucp">` (#178)
- [fix] Switching markets loads the full page, so Shopify's scripts, analytics and the cart use the new market's country, currency and path (#171)
- [fix] Cart and predictive search requests carry the market's path prefix through Hydrogen's `LocaleProvider`, for example `/de-de/api/cart` (#171)
- [fix] Account pages keep their own `Link` response header with Hydrogen 2026.10.4 (#171)
- [fix] Weaverse receives its public environment from the SDK's `loadThemeSettings()` outside design mode too (#166)
- [fix] Override `cross-spawn` to 7.1.2 for its Windows command injection advisories, and update `nanoid`, `source-map-js` and `ws`
- Upgrade `@shopify/hydrogen` to 2026.10.4, `@weaverse/hydrogen` to 6.8.0, Next.js to 16.5.1, Vite+ to 1.9.0 and Bun to 1.4.5 (#171, #177)

## 2026.11.29

- [breaking] Forward lists every product the store publishes: the catalog, `/shop`, collection pages, search, the sitemap and related products no longer require the `forward` tag, and product pages render untagged products. Stores that used the tag to hide products from the storefront need to unpublish them from the sales channel instead (#158)
- [feature] Predictive search on the search page through Hydrogen's handler at `/api/predictive-search`, per market: suggestions, products, collections, pages and journal articles in an accessible combobox. The form still works without JavaScript (#159)
- [feature] JSON-LD and OpenGraph: a `Product` with one offer per variant and a breadcrumb on product pages, a breadcrumb on collection pages, a `WebSite` search action and the shop's `Organization` on the home page, with absolute, market-localized URLs (#153, #155)
- [feature] Shopify analytics: `page_viewed`, `product_viewed`, `collection_viewed`, `search_viewed`, `cart_viewed` and cart add/remove events go through the `ShopifyScripts` bus, which handles consent. The browser sees the cart id without its secret key, and the server ignores any cart id the browser sends (#155, #157)
- [feature] The hero slideshow has a play/pause control, and slide images load one slide ahead instead of all at once (#150)
- [fix] `ShopifyScripts` renders Shopify's browser scripts (analytics bus, Customer Privacy, Standard Actions), and `window.Shopify.actions.openCart()` opens the market's cart page (#147)
- [fix] Hydrogen's Shopify routes run on every request, `/products/<handle>?variant=<id>` redirects to the matching options, and a path that would 404 follows the store's Shopify URL redirects. Canonical and hreflang links are absolute (#146)
- [fix] The catalog is read 50 products at a time with no 10-product limit, product pages read their product by handle, and product, collection, article, blog, page and policy routes render new or renamed handles without a rebuild (#148)
- [fix] Plain merchant products map and render: no Color option, `Default Title` variants, no editorial metafields or media map, images without alt text, and products without images (shown with a placeholder). Images from any shop's Shopify CDN folder are accepted (#154, #158)
- [fix] Sold-out option values stay selectable (struck through, "sold out" for screen readers), and only combinations that don't exist are disabled (#151)
- [fix] `robots.txt` blocks cart, account and search pages in every market, sorted and multi-facet `/shop` URLs and Hydrogen's handler paths, and gives AdsBot its own rules (#149)
- [fix] Signing in attaches the customer to the cart and signing out detaches them, through Hydrogen's cart and customer account handlers (#161)
- [fix] Customer Account API rate limits (HTTP 429): queries are retried once when `Retry-After` is 2 seconds or less; address changes are never re-sent and show "Too many requests, please try again in N seconds." (#160)
- [fix] The sitemap fails instead of dropping Weaverse custom pages when they cannot be read, so crawlers keep the last good sitemap. Upgrade `@weaverse/hydrogen` to 6.6.0 (#145)
- [fix] Colorway swatches load 24px renditions instead of full product images, and the first hero image is fetched at high priority (#162)
- [fix] Product and collection models keep Shopify's GIDs, and Shopify route templates use `defineShopifyRouteTemplates` (#152, #156)
- [docs] A Deploy to Vercel button in the README (#164)

## 2026.11.23

- [feature] Account pages closer to Shopify's own order view: order rows with a thumbnail, item count, payment and fulfillment badges; order pages with each line's image, variant, SKU and price, shipments with tracking links, billing address and a link to Shopify's order status page; spaced address cards with a confirmation before deleting; sign-out set apart as a bordered button (#134)
- [feature] A progress bar at the top of the page shows that a clicked link is loading (#134)
- [feature] Weaverse custom pages for the default market are listed in `sitemap.xml` (#140)
- [fix] When Weaverse is unreachable or refuses a request, pages answer with the error page and a 5xx instead of a 404, so crawlers and caches don't treat them as gone. An unconfigured project or a route with no page still answers 404 (#140)
- [fix] Each Weaverse page loads once per request, Studio can compose an empty page from its fallback placeholder, and Data Connectors such as `{{current.product.title}}` resolve (#137)
- [fix] Order item counts come from line quantities; the live Customer Account API has no `lineItemsSummary`
- [fix] Rejected Customer Account requests log their error codes, locations and paths in full
- [fix] The Customer Account client ID error names both the Headless and the Hydrogen channel (#139)
- Upgrade `@weaverse/hydrogen` to 6.5.1, and Vite+ to 1.7.0 with other dev dependencies
- [docs] Document Hydrogen channel env sync alongside the Headless setup in the README and `.env.example` (#138)

## 2026.11.13

- [feature] Switch versioning from semver to date-based (`YYYY.M.D`), like Pilot and the other Weaverse themes. The previous release was `1.0.0`
- [feature] Opt-in Content Security Policy set by `CSP_MODE`: `report-only` (default) reports violations without blocking, `enforce` blocks, `off` sends no header. Weaverse Studio's sources are added in design mode, and the optional `PUBLIC_CHECKOUT_DOMAIN` allows Shopify videos served from the store's own domain (#127)
- [fix] Signing out returns the shopper to the home page of the market they were browsing (`/de-de` instead of `/`). Every sign-out lands on `/account/signed-out`, which redirects on the server. Register `https://<your-domain>/account/signed-out` as a Logout URI in the Customer Account API settings; until then, sign-out still works but returns to `/` (#132)
- [fix] The cart keeps the market of the page it is used from: prefetching another market no longer switches it, and switching market reloads the cart totals in the new currency (#129, #130)
- [fix] `sitemap.xml` and `robots.txt` advertise the configured site origin (`PUBLIC_SITE_URL`, or the Vercel production domain) instead of `forward.example` (#124)
- [breaking] Weaverse APIs come from `@weaverse/hydrogen/next` (now 6.3.1) instead of `@weaverse/next`. Markets are defined with `defineShopifyI18n`, theme copy resolves through `createTranslate`, and Weaverse page SEO maps through `getWeaverseNextSeoMetadata`. Forks that import from `@weaverse/next` can run `npx @weaverse/cli@latest migrate v6` (#117, #124, #126)
- [breaking] Lint, format and tests run on Vite+ (`vp check`, `vp test`) instead of Biome and `bun test` (#119, #121)
- Upgrade to `@shopify/hydrogen` 2026.10.3 and Next 16.4.6, and update other dependencies to their latest minor and patch versions (#109, #122)
- [docs] Rewrite the README for theme users (#106)

---

> Versioning switched from semver to date-based (YYYY.M.D) on 2026.11.13.
> The release before it was `1.0.0`; see its GitHub release.
