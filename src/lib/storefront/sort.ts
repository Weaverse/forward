/**
 * The sort vocabulary, expressed as Shopify sort keys.
 *
 * Ordering is the store's job: each option here is a key the Storefront API
 * understands, so a sorted page is one the API returned in that order rather
 * than an array the theme re-sorted after the fact. `featured` is the
 * merchant's own order — the collection's manual order in a collection, and
 * relevance across the whole catalog, which is what Shopify defines it as.
 */

import { getSortByValue } from "@shopify/hydrogen";
import type {
  ProductCollectionSortKeys,
  ProductSortKeys,
} from "@shopify/hydrogen/storefront-api-types";
import type { TranslationKey } from "@/lib/i18n/static-content";
import type { ProductSort } from "./types";

/** Each option's label and the key a collection and the whole catalog take. */
const SORTS: Record<
  ProductSort,
  {
    labelKey: TranslationKey;
    collection: ProductCollectionSortKeys;
    catalog: ProductSortKeys;
    reverse: boolean;
  }
> = {
  featured: {
    labelKey: "catalog.sortOptions.featured",
    collection: "COLLECTION_DEFAULT",
    catalog: "RELEVANCE",
    reverse: false,
  },
  "best-selling": {
    labelKey: "catalog.sortOptions.bestSelling",
    collection: "BEST_SELLING",
    catalog: "BEST_SELLING",
    reverse: false,
  },
  newest: {
    labelKey: "catalog.sortOptions.newest",
    collection: "CREATED",
    catalog: "CREATED_AT",
    reverse: true,
  },
  "price-asc": {
    labelKey: "catalog.sortOptions.priceAsc",
    collection: "PRICE",
    catalog: "PRICE",
    reverse: false,
  },
  "price-desc": {
    labelKey: "catalog.sortOptions.priceDesc",
    collection: "PRICE",
    catalog: "PRICE",
    reverse: true,
  },
  name: {
    labelKey: "catalog.sortOptions.name",
    collection: "TITLE",
    catalog: "TITLE",
    reverse: false,
  },
  "name-desc": {
    labelKey: "catalog.sortOptions.nameDesc",
    collection: "TITLE",
    catalog: "TITLE",
    reverse: true,
  },
  oldest: {
    labelKey: "catalog.sortOptions.oldest",
    collection: "CREATED",
    catalog: "CREATED_AT",
    reverse: false,
  },
};

/** Orders a Shopify URL can ask for that the theme's own menu leaves out. */
const UNLISTED_SORTS = new Set<ProductSort>(["name-desc", "oldest"]);

/** The `sort_by` value of an option, as Shopify writes it: `price-ascending`. */
export function sortByParam(sort: ProductSort): string {
  return getSortByValue(SORTS[sort].collection, SORTS[sort].reverse);
}

/** The order menu: the theme's options, plus the current one if unlisted. */
export function sortOptions(current: ProductSort) {
  return (Object.keys(SORTS) as ProductSort[])
    .filter((sort) => sort === current || !UNLISTED_SORTS.has(sort))
    .map((sort) => ({
      value: sortByParam(sort),
      labelKey: SORTS[sort].labelKey,
    }));
}

const SORT_BY_PARAM = new Map(
  (Object.keys(SORTS) as ProductSort[]).map((sort) => [
    sortByParam(sort),
    sort,
  ]),
);

/** The option a `sort_by` value names, or the merchant's own order. */
export function parseProductSort(
  value: string | null | undefined,
): ProductSort {
  return SORT_BY_PARAM.get(value ?? "") ?? "featured";
}

/** The `sort_by` value for a `sort` param from before Forward used Shopify's. */
export function legacySortByParam(value: string): string | null {
  return Object.hasOwn(SORTS, value) ? sortByParam(value as ProductSort) : null;
}

/** The `ProductCollectionSortKeys` a collection read takes. */
export function collectionSortArguments(sort: ProductSort) {
  return { sortKey: SORTS[sort].collection, reverse: SORTS[sort].reverse };
}

/** The `ProductSortKeys` the whole-catalog read takes. */
export function catalogSortArguments(sort: ProductSort) {
  return { sortKey: SORTS[sort].catalog, reverse: SORTS[sort].reverse };
}
