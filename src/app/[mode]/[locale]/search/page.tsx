import type { Metadata } from "next";
import { Suspense } from "react";

import { PredictiveSearchForm } from "@/components/predictive-search-form";
import { ResourceViewed } from "@/lib/analytics";
import type { LocaleId } from "@/lib/i18n/locales";
import { routeLocale } from "@/lib/i18n/route-locale";
import { T } from "@/lib/i18n/t";
import { getTranslator, translatedMetadata } from "@/lib/i18n/translator";
import { eyebrow, sectionHeading } from "@/lib/presentation/variants";
import { BrowseProvider } from "@/lib/storefront/browse-react";
import { getStorefront } from "@/lib/storefront/data-source";
import {
  AFTER_PARAM,
  BEFORE_PARAM,
  toSearchParams,
} from "@/lib/storefront/filter-params";
import { SearchEmptyState } from "@/sections/search-empty-state";
import { SearchResults } from "@/sections/search-results";

interface SearchPageProps {
  params: Promise<{ mode: string; locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export function generateMetadata({
  params,
}: Pick<SearchPageProps, "params">): Promise<Metadata> {
  return translatedMetadata(params, {
    title: "search.metaTitle",
    description: "search.metaDescription",
    robots: { index: false, follow: true },
  });
}

/**
 * Plain GET search over Shopify's own product search, in the page's market.
 *
 * The heading prerenders; the query is request-time, so the form and the
 * results stream in a Suspense boundary.
 */
export default async function SearchPage({
  params: routeParams,
  searchParams,
}: SearchPageProps) {
  const locale = await routeLocale(routeParams);
  return (
    <div className="mx-auto w-full max-w-page px-page-gutter pt-26.25 pb-section-block-bottom">
      <p className={eyebrow()}>
        <T k="search.eyebrow" />
      </p>
      <h1 className={sectionHeading({ size: "display" })}>
        <T k="search.heading" />
      </h1>
      <Suspense fallback={null}>
        <SearchBody locale={locale} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** The search form and what the query found. */
async function SearchBody({
  locale,
  searchParams,
}: {
  locale: LocaleId;
  searchParams: SearchPageProps["searchParams"];
}) {
  const t = await getTranslator(locale);
  const params = toSearchParams(await searchParams);
  const rawQuery = params.get("q") ?? "";
  const query = rawQuery.trim();
  const hasQuery = query.length > 0;
  const { products, totalCount, pageInfo } = await getStorefront(
    locale,
  ).searchProducts(query, {
    after: params.get(AFTER_PARAM) ?? undefined,
    before: params.get(BEFORE_PARAM) ?? undefined,
  });

  return (
    <BrowseProvider
      data={{
        totalCount: hasQuery ? totalCount : undefined,
        dataSearch: params.toString(),
      }}
    >
      {hasQuery ? (
        <ResourceViewed
          event="search_viewed"
          payload={{
            searchTerm: query,
            searchResults: { totalCount },
          }}
          viewKey={query}
        />
      ) : null}
      <PredictiveSearchForm key={rawQuery} defaultQuery={rawQuery} />

      {!hasQuery ? (
        <SearchEmptyState
          eyebrowLabel={<T k="search.startEyebrow" />}
          heading={<T k="search.startHeading" />}
          body={<T k="search.startBody" />}
          ctaLabel={<T k="search.startCta" />}
          ctaHref="/shop"
        />
      ) : products.length > 0 ? (
        <SearchResults
          label={t("search.results")}
          query={query}
          products={products}
          totalCount={totalCount}
          pageInfo={pageInfo}
        />
      ) : (
        <SearchEmptyState
          eyebrowLabel={<T k="search.noMatchEyebrow" />}
          heading={<T k="search.noMatchHeading" vars={{ query }} />}
          body={<T k="search.noMatchBody" />}
          ctaLabel={<T k="search.noMatchCta" />}
          ctaHref="/shop"
          announce
        />
      )}
    </BrowseProvider>
  );
}
