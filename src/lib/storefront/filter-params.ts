/**
 * The browse URL: which facet values are applied, in what order, on which page.
 *
 * It is Shopify's own format, the one Liquid storefronts and Hydrogen use:
 * `filter.p.vendor=Forward`, `filter.v.price.gte=10`, `sort_by=price-ascending`.
 * Hydrogen turns a facet value's `input` (Shopify's `ProductFilter` JSON) into
 * those params and back, so a facet a merchant enables needs no theme change.
 *
 * Everything here is a plain href, which is what keeps browsing working with
 * no JavaScript.
 */

import {
  getFilterRemovalUrl,
  isFilterInputActive,
  parseCollectionParams,
  type ProductFilter,
  serializeCollectionParams,
} from "@shopify/hydrogen";

import { legacySortByParam } from "./sort";
import type { StorefrontFilterValue } from "./types";

/** Facet params are namespaced so nothing else on the URL is mistaken for one. */
export const FILTER_PARAM_PREFIX = "filter.";
export const SORT_PARAM = "sort_by";
export const AFTER_PARAM = "after";
export const BEFORE_PARAM = "before";

/** A price range is typed by the shopper, so it is two plain numbers. */
export const PRICE_MIN_PARAM = "filter.v.price.gte";
export const PRICE_MAX_PARAM = "filter.v.price.lte";
const AVAILABILITY_PARAM = "filter.v.availability";

/** Route `searchParams` as a params object, keeping repeated keys. */
export function toSearchParams(
  record: Readonly<Record<string, string | string[] | undefined>>,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(record)) {
    for (const entry of Array.isArray(value) ? value : [value]) {
      if (typeof entry === "string") {
        params.append(key, entry);
      }
    }
  }
  return params;
}

/**
 * The `ProductFilter` objects the URL is asking for. The URL is
 * shopper-editable: a param that names no filter is ignored, and a reversed
 * price range is a typo, not an empty shelf.
 */
export function parseFilterParams(
  params: URLSearchParams,
): readonly ProductFilter[] {
  return parseCollectionParams(params).filters.map((filter) => {
    const { min, max } = filter.price ?? {};
    return min != null && max != null && min > max
      ? { price: { min: max, max: min } }
      : filter;
  });
}

/** The typed range, or `null` when the shopper set neither bound. */
export function parsePriceRange(
  params: URLSearchParams,
): { min?: number; max?: number } | null {
  const price = parseFilterParams(params).find(
    (filter) => filter.price != null,
  )?.price;
  if (price == null) {
    return null;
  }
  return {
    ...(price.min == null ? {} : { min: price.min }),
    ...(price.max == null ? {} : { max: price.max }),
  };
}

/** Rewrites the query, keeping every param the caller did not name. */
export function browseHref(
  pathname: string,
  params: URLSearchParams,
  updates: Readonly<Record<string, string | undefined>>,
): string {
  const next = new URLSearchParams(params);
  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
  }
  return withQuery(pathname, next);
}

function withQuery(pathname: string, params: URLSearchParams): string {
  const query = params.toString();
  return query.length > 0 ? `${pathname}?${query}` : pathname;
}

/** A facet value's `input`, or `null` when it is not a filter object. */
export function parseFilterInput(input: string): ProductFilter | null {
  try {
    const parsed: unknown = JSON.parse(input);
    return typeof parsed === "object" &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as ProductFilter)
      : null;
  } catch {
    return null;
  }
}

function filterParams(filter: ProductFilter): URLSearchParams {
  return serializeCollectionParams({
    filters: [filter],
    sortKey: undefined,
    reverse: false,
  });
}

export function isValueApplied(
  params: URLSearchParams,
  value: StorefrontFilterValue,
): boolean {
  return isFilterInputActive([...parseFilterParams(params)], value.input);
}

/**
 * Toggling a value on or off. A facet's values add up, except availability:
 * in stock and out of stock replace each other.
 *
 * Narrowing returns to the first page: a cursor into the old result rarely
 * points anywhere in the new one.
 */
export function toggleValueHref(
  pathname: string,
  params: URLSearchParams,
  value: StorefrontFilterValue,
): string {
  const filter = parseFilterInput(value.input);
  if (filter === null) {
    return withQuery(pathname, params);
  }
  if (isValueApplied(params, value)) {
    return withQuery(
      pathname,
      new URLSearchParams(getFilterRemovalUrl(params, filter)),
    );
  }
  const next = new URLSearchParams(params);
  next.delete(AFTER_PARAM);
  next.delete(BEFORE_PARAM);
  for (const [key, entry] of filterParams(filter)) {
    if (key === AVAILABILITY_PARAM) {
      next.delete(key);
    }
    next.append(key, entry);
  }
  return withQuery(pathname, next);
}

function isFilterParam(key: string): boolean {
  return key.startsWith(FILTER_PARAM_PREFIX);
}

/** Drops every facet param and the cursor, keeping sort and anything unrelated. */
export function clearFiltersHref(
  pathname: string,
  params: URLSearchParams,
): string {
  const dropped = [...params.keys()].filter(isFilterParam);
  return browseHref(
    pathname,
    params,
    Object.fromEntries(
      [...dropped, AFTER_PARAM, BEFORE_PARAM].map((key) => [key, undefined]),
    ),
  );
}

export function hasAppliedFilters(params: URLSearchParams): boolean {
  return [...params.keys()].some(isFilterParam);
}

export function pageHref(
  pathname: string,
  params: URLSearchParams,
  cursor: string,
  direction: "next" | "previous",
): string {
  return browseHref(pathname, params, {
    [AFTER_PARAM]: direction === "next" ? cursor : undefined,
    [BEFORE_PARAM]: direction === "previous" ? cursor : undefined,
  });
}

const LEGACY_SORT_PARAM = "sort";
const LEGACY_PRICE_PARAMS: Readonly<Record<string, string>> = {
  "price-min": PRICE_MIN_PARAM,
  "price-max": PRICE_MAX_PARAM,
};

/**
 * The current form of a catalog URL written before Forward used Shopify's
 * params (`sort=price-asc`, `price-min=10`, facet values as JSON), or `null`
 * when nothing in it is old. Shared links and bookmarks still carry these.
 * `path` is locale-free.
 */
export function legacyBrowseRedirect(
  path: string,
  params: URLSearchParams,
): URLSearchParams | null {
  if (path !== "/shop" && !path.startsWith("/shop/")) {
    return null;
  }
  const next = new URLSearchParams();
  let changed = false;
  for (const [key, value] of params) {
    const sortBy = key === LEGACY_SORT_PARAM ? legacySortByParam(value) : null;
    const priceParam = LEGACY_PRICE_PARAMS[key];
    const filter =
      isFilterParam(key) && value.startsWith("{")
        ? parseFilterInput(value)
        : null;
    if (sortBy !== null) {
      next.append(SORT_PARAM, sortBy);
    } else if (priceParam !== undefined) {
      next.append(priceParam, value);
    } else if (filter !== null) {
      for (const [name, entry] of filterParams(filter)) {
        next.append(name, entry);
      }
    } else {
      next.append(key, value);
      continue;
    }
    changed = true;
  }
  return changed ? next : null;
}
