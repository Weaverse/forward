/**
 * Predictive search for markets whose language Shopify's predictive search
 * does not support.
 *
 * Shopify's `predictiveSearch` only matches in the buyer languages listed in
 * https://shopify.dev/docs/api/ajax/reference/predictive-search#supported-languages.
 * In any other language context (Japanese, for example) the Storefront API
 * answers with every result group empty and no error. A market cannot switch
 * to a supported language either: `@inContext` resolves the language against
 * the market's own languages, so `country: JP, language: EN` still runs as
 * Japanese when the JP market only offers Japanese.
 *
 * The full `search` query has no such list and matches in those languages, so
 * such a market searches with it, in its own context: Shopify returns only
 * what the market publishes, with its prices and translations. `search` finds
 * products, pages and articles; collections come from `collections(query:)`
 * in the same request. The result keeps predictive search's shape, so the
 * combobox reads it unchanged. `search` has no query suggestions, so that
 * group stays empty.
 */

import { gql } from "@shopify/hydrogen";
import type { PredictiveSearchData, StorefrontClient } from "@shopify/hydrogen";

import { PREDICTIVE_SEARCH_SETTINGS } from "../predictive-search";

/**
 * Shopify `LanguageCode`s predictive search supports. Source:
 * https://shopify.dev/docs/api/ajax/reference/predictive-search#supported-languages
 * The docs list language names; each is mapped here to its `LanguageCode`
 * (e.g. Moldovan → `MO`, Serbo-Croatian → `SH`, Portuguese (Brazil) →
 * `PT_BR`). Re-check that page when Shopify adds a language: a language
 * missing here still searches, through `search` instead.
 */
const PREDICTIVE_SEARCH_LANGUAGES = new Set([
  "AF",
  "SQ",
  "HY",
  "BS",
  "BG",
  "CA",
  "HR",
  "CS",
  "DA",
  "NL",
  "EN",
  "ET",
  "FO",
  "FI",
  "FR",
  "GD",
  "DE",
  "EL",
  "HU",
  "IS",
  "ID",
  "IT",
  "LA",
  "LV",
  "LT",
  "MK",
  "MO",
  "NO",
  "NB",
  "NN",
  "PL",
  "PT_BR",
  "PT_PT",
  "RO",
  "RU",
  "SR",
  "SH",
  "SK",
  "SL",
  "ES",
  "SV",
  "TR",
  "UK",
  "VI",
  "CY",
]);

/** Whether Shopify's predictive search matches in this `LanguageCode`. */
export function supportsPredictiveSearch(language: string): boolean {
  return PREDICTIVE_SEARCH_LANGUAGES.has(language.toUpperCase());
}

/*
 * One `search` per result type, so each type gets its own limit the way
 * predictive search's default `limitScope: EACH` does. `prefix: LAST` matches
 * the word still being typed. `search` also matches page and article body
 * text, which predictive search ignores by default, so:
 * - pages come from `pages(query:)` with a `title:` filter instead, which
 *   Shopify applies before the limit;
 * - articles fetch more candidates than the limit and `titleMatches` keeps
 *   the ones whose title matches (`articles(query:)` ignores `title:`).
 */
export const MARKET_SEARCH_QUERY = gql(`
  query ForwardMarketSearch(
    $term: String!
    $limit: Int!
    $pageQuery: String!
    $articleCandidates: Int!
    $unavailableProducts: SearchUnavailableProductsType
    $withProducts: Boolean!
    $withCollections: Boolean!
    $withPages: Boolean!
    $withArticles: Boolean!
    $country: CountryCode
    $language: LanguageCode
  ) @inContext(country: $country, language: $language) {
    products: search(
      query: $term
      first: $limit
      prefix: LAST
      types: [PRODUCT]
      unavailableProducts: $unavailableProducts
    ) @include(if: $withProducts) {
      nodes {
        ... on Product {
          __typename
          id
          title
          handle
          trackingParameters
          selectedOrFirstAvailableVariant(
            selectedOptions: []
            ignoreUnknownOptions: true
            caseInsensitiveMatch: true
          ) {
            id
            image {
              url
              altText
              width
              height
            }
            price {
              amount
              currencyCode
            }
          }
        }
      }
    }
    collections(first: $limit, query: $term) @include(if: $withCollections) {
      nodes {
        __typename
        id
        title
        handle
        trackingParameters
        image {
          url
          altText
          width
          height
        }
      }
    }
    pages(first: $limit, query: $pageQuery) @include(if: $withPages) {
      nodes {
        __typename
        id
        title
        handle
        trackingParameters
      }
    }
    articles: search(
      query: $term
      first: $articleCandidates
      prefix: LAST
      types: [ARTICLE]
    ) @include(if: $withArticles) {
      nodes {
        ... on Article {
          __typename
          id
          title
          handle
          trackingParameters
          blog {
            handle
          }
          image {
            url
            altText
            width
            height
          }
        }
      }
    }
  }
`);

type Items = PredictiveSearchData["items"];
type ResultType = "PRODUCT" | "COLLECTION" | "PAGE" | "ARTICLE";

const RESULT_TYPES: readonly ResultType[] = [
  "PRODUCT",
  "COLLECTION",
  "PAGE",
  "ARTICLE",
];
const UNAVAILABLE_PRODUCTS = ["HIDE", "LAST", "SHOW"] as const;
const DEFAULT_LIMIT = PREDICTIVE_SEARCH_SETTINGS.limit;
const MAX_LIMIT = 10;
/** Anything but a letter or a digit separates words. */
const WORD_SEPARATOR = /[^\p{L}\p{N}]+/u;
const JAPANESE_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
/** Articles fetched before the title filter cuts them to the limit. */
const ARTICLE_CANDIDATES = 50;

export interface MarketSearchOptions {
  term: string;
  limit: number;
  types: ResultType[];
  unavailableProducts: (typeof UNAVAILABLE_PRODUCTS)[number];
}

/**
 * Reads the parameters predictive search accepts and `search` can honour:
 * `q`, `limit`, `types` and `unavailableProducts`. A `QUERY` type is accepted
 * and yields nothing, since `search` has no suggestions. An unknown value
 * throws, as Hydrogen's handler does.
 */
export function parseMarketSearchRequest(
  request: Request,
): MarketSearchOptions {
  const params = new URL(request.url).searchParams;
  const rawLimit = Number(params.get("limit")?.trim() || DEFAULT_LIMIT);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(Math.max(Math.trunc(rawLimit), 1), MAX_LIMIT)
    : DEFAULT_LIMIT;

  const requested = params
    .getAll("types")
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter(Boolean);
  for (const type of requested) {
    if (type !== "QUERY" && !RESULT_TYPES.includes(type as ResultType)) {
      throw new Error(`Invalid types value "${type}".`);
    }
  }
  const types =
    requested.length === 0
      ? [...RESULT_TYPES]
      : RESULT_TYPES.filter((type) => requested.includes(type));

  const unavailable = params.get("unavailableProducts") || "HIDE";
  if (!UNAVAILABLE_PRODUCTS.includes(unavailable as never)) {
    throw new Error(`Invalid unavailableProducts value "${unavailable}".`);
  }

  return {
    term: (params.get("q") ?? "").trim(),
    limit,
    types,
    unavailableProducts:
      unavailable as MarketSearchOptions["unavailableProducts"],
  };
}

/**
 * Keeps the results whose title matches every word of the term. `search`
 * matches page and article bodies, which predictive search ignores by
 * default; without this, "shell" lists every page that mentions a shell.
 * The titles are already in the market's language.
 *
 * A Latin or numeric word must start a word of the title, as in predictive
 * search: "fo" matches "for" but not "Before". A word with Japanese script
 * may sit anywhere in the title, since Japanese does not separate words
 * with spaces: "シェル" matches "ウェザーラインシェル".
 */
export function titleMatches<T extends { title: string }>(
  results: T[],
  term: string,
  limit: number,
): T[] {
  const words = normalizeForMatch(term).split(WORD_SEPARATOR).filter(Boolean);
  return results
    .filter((result) => {
      const title = normalizeForMatch(result.title);
      const titleWords = title.split(WORD_SEPARATOR);
      return words.every((word) =>
        JAPANESE_SCRIPT.test(word)
          ? title.includes(word)
          : titleWords.some((titleWord) => titleWord.startsWith(word)),
      );
    })
    .slice(0, limit);
}

/**
 * NFKC folds full-width Latin and half-width katakana into their usual forms,
 * so "ｼｪﾙ" matches "シェル" and "ＳＨＥＬＬ" matches "shell".
 */
function normalizeForMatch(text: string): string {
  return text.normalize("NFKC").toLocaleLowerCase();
}

/**
 * A `pages(query:)` filter matching titles that contain every word of the
 * term, the last one as a prefix while it is still being typed. Splitting on
 * anything but letters and digits leaves no search-syntax characters to
 * escape. Empty when the term has no words.
 */
export function pageTitleQuery(term: string): string {
  return normalizeForMatch(term)
    .split(WORD_SEPARATOR)
    .filter(Boolean)
    .map((word) => `title:${word}*`)
    .join(" ");
}

function nodesOf<T>(connection: { nodes?: unknown[] } | null | undefined): T[] {
  return (connection?.nodes ?? []).filter(
    (node): node is T =>
      node != null && typeof node === "object" && "id" in node,
  );
}

export interface MarketSearchResult {
  data: PredictiveSearchData;
  /** The Storefront API response headers, as Hydrogen's handler forwards them. */
  headers: Headers;
}

/**
 * Searches in the market `storefrontClient` runs in and returns the results
 * in predictive search's shape.
 */
export async function searchInMarket(
  storefrontClient: StorefrontClient,
  { term, limit, types, unavailableProducts }: MarketSearchOptions,
  signal?: AbortSignal,
): Promise<MarketSearchResult> {
  const empty: Items = {
    products: [],
    collections: [],
    pages: [],
    articles: [],
    queries: [],
  };
  if (term === "" || types.length === 0) {
    return { data: { term, total: 0, items: empty }, headers: new Headers() };
  }

  const pageQuery = pageTitleQuery(term);
  const result = await storefrontClient.graphql(MARKET_SEARCH_QUERY, {
    variables: {
      term,
      limit,
      pageQuery,
      articleCandidates: ARTICLE_CANDIDATES,
      unavailableProducts,
      withProducts: types.includes("PRODUCT"),
      withCollections: types.includes("COLLECTION"),
      withPages: types.includes("PAGE") && pageQuery !== "",
      withArticles: types.includes("ARTICLE"),
    },
    ...(signal ? { signal } : {}),
  });
  if (result.errors) {
    throw new Error(
      `Shopify API errors: ${result.errors.map((error) => error.message).join(", ")}`,
    );
  }

  const data = (result.data ?? {}) as Record<
    string,
    { nodes?: unknown[] } | null | undefined
  >;
  const items: Items = {
    products: nodesOf<Items["products"][number]>(data.products),
    collections: nodesOf<Items["collections"][number]>(data.collections),
    pages: nodesOf<Items["pages"][number]>(data.pages),
    articles: titleMatches(
      nodesOf<Items["articles"][number]>(data.articles),
      term,
      limit,
    ),
    queries: [],
  };
  return {
    data: {
      term,
      total:
        items.products.length +
        items.collections.length +
        items.pages.length +
        items.articles.length,
      items,
    },
    headers: result.headers,
  };
}
