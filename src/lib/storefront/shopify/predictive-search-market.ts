/**
 * Predictive search for markets whose language Shopify's predictive search
 * does not support.
 *
 * Shopify's `predictiveSearch` only matches in the buyer languages listed in
 * https://shopify.dev/docs/api/ajax/reference/predictive-search#supported-languages.
 * In any other language context (Japanese, for example) the Storefront API
 * answers with every result group empty and no error, while the full `search`
 * query still matches. A market cannot switch to a supported language either:
 * `@inContext` resolves the language against the market's own languages, so
 * `country: JP, language: EN` still runs as Japanese when the JP market only
 * offers Japanese.
 *
 * Such a market therefore searches in the default market, then re-reads every
 * result in its own context: titles, handles, images and prices are the
 * market's, and a result the market does not publish (or, when unavailable
 * products are hidden, does not sell) is dropped.
 */

import { gql } from "@shopify/hydrogen";
import type { PredictiveSearchData, StorefrontClient } from "@shopify/hydrogen";

/** Shopify `LanguageCode`s predictive search supports (see the module doc). */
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

export const PREDICTIVE_SEARCH_MARKET_QUERY = gql(`
  query ForwardPredictiveSearchMarket(
    $ids: [ID!]!
    $country: CountryCode
    $language: LanguageCode
  ) @inContext(country: $country, language: $language) {
    nodes(ids: $ids) {
      __typename
      ... on Product {
        id
        title
        handle
        availableForSale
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
      ... on Collection {
        id
        title
        handle
        image {
          url
          altText
          width
          height
        }
      }
      ... on Page {
        id
        title
        handle
      }
      ... on Article {
        id
        title
        handle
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
`);

type Items = PredictiveSearchData["items"];

interface MarketNode {
  id: string;
  availableForSale?: boolean;
  [field: string]: unknown;
}

function marketItems<T extends { id: string }>(
  items: T[],
  nodes: Map<string, MarketNode>,
  keep: (node: MarketNode) => boolean = () => true,
): T[] {
  return items.flatMap((item) => {
    const node = nodes.get(item.id);
    return node !== undefined && keep(node) ? [{ ...item, ...node }] : [];
  });
}

/**
 * The default market's predictive search results as the request's market sees
 * them. `storefrontClient` runs in that market; `hideUnavailable` drops the
 * products it does not sell. Query suggestions are search terms, not
 * resources, and pass through.
 */
export async function predictiveSearchInMarket(
  data: PredictiveSearchData,
  storefrontClient: StorefrontClient,
  hideUnavailable: boolean,
): Promise<PredictiveSearchData> {
  const { products, collections, pages, articles, queries } = data.items;
  const ids = [...products, ...collections, ...pages, ...articles].map(
    (item) => item.id,
  );
  let nodes = new Map<string, MarketNode>();
  if (ids.length > 0) {
    const result = await storefrontClient.graphql(
      PREDICTIVE_SEARCH_MARKET_QUERY,
      { variables: { ids } },
    );
    if (result.errors) {
      throw new Error(
        `Shopify API errors: ${result.errors.map((error) => error.message).join(", ")}`,
      );
    }
    nodes = new Map(
      (result.data?.nodes ?? []).flatMap((node) =>
        node != null && "id" in node ? [[node.id, node as MarketNode]] : [],
      ),
    );
  }
  const items: Items = {
    products: marketItems(
      products,
      nodes,
      (node) => !hideUnavailable || node.availableForSale === true,
    ),
    collections: marketItems(collections, nodes),
    pages: marketItems(pages, nodes),
    articles: marketItems(articles, nodes),
    queries,
  };
  return {
    term: data.term,
    total: Object.values(items).reduce((total, list) => total + list.length, 0),
    items,
  };
}
