import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { routeLocale, routeRenderMode } from "@/lib/i18n/route-locale";
import { translatedMetadata } from "@/lib/i18n/translator";
import { BrowseProvider } from "@/lib/storefront/browse-react";
import { getStorefront } from "@/lib/storefront/data-source";
import {
  AFTER_PARAM,
  BEFORE_PARAM,
  SORT_PARAM,
  toSearchParams,
} from "@/lib/storefront/filter-params";
import { parseProductSort } from "@/lib/storefront/sort";
import { WeaversePage } from "@/lib/weaverse/page";
import {
  loadWeaversePage,
  type SearchParams,
  weaverseProjectId,
} from "@/lib/weaverse/server";

/*
 * Order, paging and filters are query state, read at request time, and the
 * catalog sections read the query in the browser too. The route renders per
 * request and opts out of instant-navigation validation; the catalog and
 * Weaverse reads it makes are cached.
 */
export const instant = false;

export function generateMetadata({
  params,
}: Pick<ShopPageProps, "params">): Promise<Metadata> {
  return translatedMetadata(params, {
    title: "meta.shopTitle",
    description: "meta.shopDescription",
    path: "/shop",
  });
}

interface ShopPageProps {
  params: Promise<{ mode: string; locale: string }>;
  searchParams: Promise<SearchParams>;
}

/**
 * Shop — the whole catalog.
 *
 * Order and paging are query state the route validates before any product is
 * read; the composed `all-products` tree below is presentation over the page
 * the store returned. The Storefront API accepts no filters outside a
 * collection, so this route is sort and paging only — faceted browsing lives
 * on `/shop/<collectionHandle>`.
 */
export default async function ShopPage(props: ShopPageProps) {
  const locale = await routeLocale(props.params);
  const searchParams = await props.searchParams;
  const params = toSearchParams(searchParams);
  const sort = parseProductSort(params.get(SORT_PARAM));

  const [page, weaversePage, projectId] = await Promise.all([
    getStorefront(locale).getProductsPage({
      sort,
      after: params.get(AFTER_PARAM) ?? undefined,
      before: params.get(BEFORE_PARAM) ?? undefined,
    }),
    loadWeaversePage({
      locale,
      pathname: "/shop",
      mode: await routeRenderMode(props.params),
      searchParams,
      type: "ALL_PRODUCTS",
    }),
    Promise.resolve(weaverseProjectId()),
  ]);
  if (weaversePage === null || projectId === null) {
    notFound();
  }

  return (
    <BrowseProvider
      data={{
        /* Not a collection record. `all` is Shopify's handle for this page. */
        id: null,
        handle: "all",
        productsCount: page.products.length,
        dataSearch: params.toString(),
      }}
    >
      <WeaversePage
        data={weaversePage}
        dataContext={{
          products: page.products,
          browse: { filters: page.filters, sort, pageInfo: page.pageInfo },
        }}
        projectId={projectId}
      />
    </BrowseProvider>
  );
}
