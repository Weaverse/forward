/**
 * Server-only Weaverse composition seam.
 *
 * This sits *beside* the storefront data source, never through it. Shopify
 * data enters routes only via `storefront` from
 * `src/lib/storefront/data-source.ts`; Weaverse page and theme payloads enter
 * only here. A section receives both as ordinary props, so neither seam can
 * reach into the other.
 *
 * An unconfigured project or a route with no page yields `null`, and the
 * route answers 404 — except in Studio's design mode, where a missing page
 * loads as the SDK's empty fallback so the merchant can compose it. A page
 * load that fails upstream (Weaverse unreachable, a bad response, a refused
 * request) throws instead, so the route renders its error boundary with a 5xx
 * rather than telling crawlers the page is gone. A page that exists renders
 * exactly as authored — an empty template renders empty.
 *
 * Shoppers get published content through `"use cache"` (`live` mode), so live
 * routes prerender. Studio requests (`studio` mode, see `./render-mode`) read
 * the query and load at request time, never through that cache.
 */

import "server-only";

import type {
  PageType,
  WeaverseNextLoaderData,
  WeaverseNextRequestContext,
} from "@weaverse/hydrogen/next";
import type {
  WeaverseNextCustomPageEntry,
  WeaverseNextServerClient,
  WeaverseNextThemeSettingsResponse,
} from "@weaverse/hydrogen/next/server";
import { createWeaverseNextServerClient } from "@weaverse/hydrogen/next/server";
import { cacheLife } from "next/cache";
import { headers } from "next/headers";
import { cache } from "react";
import { DEFAULT_LOCALE, type LocaleId } from "@/lib/i18n/locales";
import { siteBaseUrl } from "@/lib/routes/site";
import { readWeaverseConfig } from "./env";
import type { RenderMode } from "./render-mode";
import {
  buildRequestContext,
  type SearchParams,
  toSearchParams,
} from "./request-info";
import { WEAVERSE_SERVER_COMPONENTS } from "./server-components";

export type { SearchParams } from "./request-info";

import { type ThemeSettings, themeSchema } from "./theme-schema";

export interface LoadWeaversePageOptions {
  type: PageType;
  handle?: string;
  /**
   * The route's own path.
   *
   * Required, and not optional by accident: Weaverse resolves `CUSTOM` pages
   * by pathname, and the SDK falls back to `"/"` when the request context has
   * neither `url` nor `pathname` — which silently resolves every custom route
   * to the home page.
   */
  pathname: string;
  /**
   * The route's render mode. `live` loads the published page through the
   * cache and never reads the query; `studio` reads it at request time.
   */
  mode: RenderMode;
  /** The route's query. Read only in `studio` mode. */
  searchParams?: Promise<SearchParams> | SearchParams;
  /** The request's market. Defaults to the store's default locale. */
  locale?: LocaleId;
}

/**
 * The one place the SDK server client is configured, or `null` when Weaverse
 * is not configured.
 *
 * The environment handed to the SDK is the explicit object built by
 * `readWeaverseConfig`, never `process.env` — see the note in `./env.ts` for
 * why that distinction is load-bearing.
 */
function createClient(
  requestContext: WeaverseNextRequestContext,
): WeaverseNextServerClient | null {
  const config = readWeaverseConfig(process.env);
  if (config === null) {
    return null;
  }
  return createWeaverseNextServerClient({
    components: WEAVERSE_SERVER_COMPONENTS,
    env: config.sdkEnv,
    projectId: config.projectId,
    themeSchema,
    ...(config.weaverseHost === undefined
      ? {}
      : { weaverseHost: config.weaverseHost }),
    requestContext,
    /* `loadPage` rejects with `WeaverseLoadError` on upstream failures
     * instead of resolving to `null`; an unknown project still resolves to
     * `null`. */
    throwPageLoadFailures: true,
  });
}

/** Builds a client for the current request's route identity. */
async function createServerClient(
  pathname: string,
  searchParams: SearchParams | string | undefined,
  page?: { type: PageType; handle?: string },
  locale: LocaleId = DEFAULT_LOCALE,
): Promise<WeaverseNextServerClient | null> {
  const headerList = await headers();
  return createClient(
    buildRequestContext({
      headers: new Headers(Object.fromEntries(headerList.entries())),
      page,
      pathname,
      searchParams,
      locale,
    }),
  );
}

/**
 * Loads one Weaverse page, or `null` when there is no page to render.
 *
 * `null` is an ordinary outcome, not an error: the project may be
 * unconfigured or the Builder may hold no page for this route. Routes answer
 * it with `notFound()`. An upstream failure rejects (see the module note).
 */
export async function loadWeaversePage({
  handle,
  locale = DEFAULT_LOCALE,
  mode,
  pathname,
  searchParams,
  type,
}: LoadWeaversePageOptions): Promise<WeaverseNextLoaderData | null> {
  if (mode === "live") {
    return loadPublishedPage(type, handle, pathname, locale);
  }
  /* `cache()` matches arguments by identity, so the query travels as its
   * serialized string: a route's page and `generateMetadata` then share one
   * Builder call per request. */
  return loadPageOnce(
    type,
    handle,
    pathname,
    toSearchParams(await searchParams).toString(),
    locale,
  );
}

/**
 * A published page, cached for every shopper of a market, so a live route
 * prerenders with its content.
 *
 * The request is not an input: the page is read for the storefront's public
 * origin, with no query and no visitor headers. A publish in Studio shows
 * within the `minutes` profile's revalidation window. A failed load throws
 * and is not cached; a missing page is cached as `null`, like any result.
 */
async function loadPublishedPage(
  type: PageType,
  handle: string | undefined,
  pathname: string,
  locale: LocaleId,
): Promise<WeaverseNextLoaderData | null> {
  "use cache";
  cacheLife("minutes");
  const client = createClient(
    buildRequestContext({
      headers: publishedRequestHeaders(),
      page: { handle, type },
      pathname,
      locale,
    }),
  );
  if (client === null) {
    return null;
  }
  return publishedPage(await client.loadPage({ handle, type }));
}

/**
 * The headers of a cached read: the public origin, so Weaverse attributes
 * the read to the storefront's own domain, and nothing about the visitor.
 */
function publishedRequestHeaders(): Headers {
  const origin = new URL(siteBaseUrl());
  return new Headers({
    host: origin.host,
    "x-forwarded-proto": origin.protocol.slice(0, -1),
  });
}

/** The page to render, or `null` when the route has none. */
function publishedPage(
  page: WeaverseNextLoaderData | null | undefined,
): WeaverseNextLoaderData | null {
  if (page === null || page === undefined) {
    return null;
  }
  /* The SDK answers with a placeholder page when a route has no real
   * composition yet. On the storefront that is "no page"; in Studio it is
   * the empty canvas the merchant composes into, so it renders there. */
  if (page.isFallback === true && page.configs?.isDesignMode !== true) {
    return null;
  }
  return page;
}

const loadPageOnce = cache(
  async (
    type: PageType,
    handle: string | undefined,
    pathname: string,
    search: string,
    locale: LocaleId,
  ): Promise<WeaverseNextLoaderData | null> => {
    const client = await createServerClient(
      pathname,
      search,
      { handle, type },
      locale,
    );
    if (client === null) {
      return null;
    }
    return publishedPage(await client.loadPage({ handle, type }));
  },
);

/**
 * Builds a client for the Studio revalidation handler, re-running the loader
 * with the live page's exact route identity.
 */
export async function revalidateServerClient(
  requestContext: WeaverseNextRequestContext,
): Promise<WeaverseNextServerClient | null> {
  return createClient(requestContext);
}

/**
 * The project's custom pages, for the sitemap; empty when Weaverse is not
 * configured. A failed read rejects (`WeaverseLoadError` from the SDK) so the
 * sitemap answers 5xx instead of a 200 that drops every custom page: crawlers
 * keep the last good sitemap and retry.
 */
export async function fetchWeaverseCustomPages(): Promise<
  WeaverseNextCustomPageEntry[]
> {
  return (await createClient({ pathname: "/" })?.fetchCustomPages()) ?? [];
}

/**
 * The merchant's theme settings, read through the type derived from their
 * schema, so a renamed input breaks its consumers at compile time. A setting
 * the merchant left unset is simply absent.
 */
export async function readThemeSettings(
  locale: LocaleId = DEFAULT_LOCALE,
): Promise<Partial<ThemeSettings>> {
  /* The SDK answers `theme`: the merchant's saved values over the schema
   * defaults. There is no `themeSettings` key on the response. */
  const response = await loadWeaverseThemeSettings(locale);
  return (response?.theme ?? {}) as Partial<ThemeSettings>;
}

/** The configured project id, or `null` when Weaverse is not configured. */
export function weaverseProjectId(): string | null {
  return readWeaverseConfig(process.env)?.projectId ?? null;
}

/**
 * The published theme settings of a market, or `null` when Weaverse is not
 * configured or the read fails.
 *
 * Studio never needs a request-time read here: its theme edits reach the page
 * through the Studio runtime in the browser, not through this load.
 */
export async function loadWeaverseThemeSettings(
  locale: LocaleId = DEFAULT_LOCALE,
): Promise<WeaverseNextThemeSettingsResponse | null> {
  try {
    return await loadPublishedThemeSettings(locale);
  } catch {
    return null;
  }
}

/**
 * Cached for every shopper of a market, so the root layout prerenders. A
 * failed read throws, so it is not cached and the next request retries.
 */
async function loadPublishedThemeSettings(
  locale: LocaleId,
): Promise<WeaverseNextThemeSettingsResponse | null> {
  "use cache";
  cacheLife("minutes");
  const client = createClient(
    buildRequestContext({
      headers: publishedRequestHeaders(),
      pathname: "/",
      locale,
    }),
  );
  if (client === null) {
    return null;
  }
  const response = await client.loadThemeSettings();
  /* The SDK answers a failed read with the schema defaults instead of
   * throwing. Thrown, it is not cached, so the next request retries. */
  if (response?._loadFailed === true) {
    throw new Error(response._error ?? "Weaverse theme settings failed");
  }
  return response ?? null;
}
