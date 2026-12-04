/**
 * How a page renders: `live` for shoppers, `studio` for Weaverse Studio.
 *
 * The proxy picks the mode from the query and rewrites the request under it
 * (`/de-de/shop` → `/live/de-de/shop`), so the mode reaches routes as a param.
 * `live` is known at build time and its Weaverse reads are cached, so live
 * pages prerender. `studio` reads the query at request time and is never
 * cached, so a merchant always sees the current draft.
 *
 * Kept free of `server-only`: the proxy imports it.
 */
export const RENDER_MODES = ["live", "studio"] as const;

export type RenderMode = (typeof RENDER_MODES)[number];

/**
 * Query params that put a page into Studio mode: design mode, section preview,
 * revision preview, and Studio's `weaverse*`/`__weaverse*` controls (project,
 * host, version, template, draft and refresh). They cover every param the
 * Weaverse SDK reads a mode from or forwards to the Builder.
 */
const STUDIO_PARAM =
  /^(?:isDesignMode|isPreviewMode|sectionType|__revisionId|weaverse|__weaverse)/;

/** `studio` when any Studio param is present, `live` otherwise. */
export function renderModeFor(searchParams: URLSearchParams): RenderMode {
  for (const key of searchParams.keys()) {
    if (STUDIO_PARAM.test(key)) {
      return "studio";
    }
  }
  return "live";
}

/** The route's mode segment, or `null` for any other value. */
export function parseRenderMode(value: string | undefined): RenderMode | null {
  return value === "live" || value === "studio" ? value : null;
}

/**
 * Splits a leading mode segment off a path: `/live/de-de/shop` gives
 * `{ mode: "live", path: "/de-de/shop" }`. A path without one gives
 * `mode: null` and the path unchanged.
 */
export function splitRenderMode(pathname: string): {
  mode: RenderMode | null;
  path: string;
} {
  const match = /^\/([^/]+)(\/.*)?$/.exec(pathname);
  const mode = parseRenderMode(match?.[1]);
  if (mode === null) {
    return { mode: null, path: pathname };
  }
  return { mode, path: match?.[2] ?? "/" };
}
