"use client";

import { useSearchParams } from "next/navigation";

import { Link } from "@/components/link";
import { usePathname } from "@/lib/i18n/locale-context";
import { useT } from "@/lib/i18n/t";
import { pageHref } from "@/lib/storefront/filter-params";
import type { CollectionProductsPage } from "@/lib/storefront/types";

const link =
  "flex min-h-touch items-center justify-center border border-ink px-4.5 font-body text-micro font-bold tracking-label uppercase hover:bg-surface-subtle";

/**
 * Cursor paging, as links.
 *
 * There is no page number because there is no page count: a cursor names a
 * position in a result the store is streaming, not an index into a list the
 * theme holds. Claiming "page 3 of 7" would mean a second query for a total
 * nobody asked for.
 */
export function CursorPagination({
  pageInfo,
  pathname,
  params,
}: {
  pageInfo: CollectionProductsPage["pageInfo"];
  pathname: string;
  params: URLSearchParams;
}) {
  const t = useT();
  if (!pageInfo.hasPreviousPage && !pageInfo.hasNextPage) {
    return null;
  }
  return (
    <nav
      className="mt-14 flex items-center justify-center gap-2.5"
      aria-label={t("catalog.pagination")}
    >
      {pageInfo.hasPreviousPage && pageInfo.startCursor !== null ? (
        <Link
          className={link}
          href={pageHref(pathname, params, pageInfo.startCursor, "previous")}
          rel="prev"
        >
          {t("catalog.previous")}
        </Link>
      ) : null}
      {pageInfo.hasNextPage && pageInfo.endCursor !== null ? (
        <Link
          className={link}
          href={pageHref(pathname, params, pageInfo.endCursor, "next")}
          rel="next"
        >
          {t("catalog.next")}
        </Link>
      ) : null}
    </nav>
  );
}

/** Paging for the search results, whose section renders on the server. */
export function SearchPagination({
  pageInfo,
}: {
  pageInfo: CollectionProductsPage["pageInfo"];
}) {
  return (
    <CursorPagination
      pageInfo={pageInfo}
      pathname={usePathname()}
      params={useSearchParams()}
    />
  );
}
