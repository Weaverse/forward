"use client";

import { Link } from "@/components/link";
import { useT } from "@/lib/i18n/t";
import { useFilterLinks } from "@/lib/storefront/browse-react";
import { clearFiltersHref } from "@/lib/storefront/filter-params";

/** Drops the applied facets, keeping the order and unrelated params. */
export function ClearFiltersLink({
  className,
  pathname,
  params,
}: {
  className: string;
  pathname: string;
  params: URLSearchParams;
}) {
  const t = useT();
  const links = useFilterLinks();
  return (
    <Link
      className={className}
      href={clearFiltersHref(pathname, params)}
      onClick={links.clear()}
    >
      {t("catalog.clearFilters")}
    </Link>
  );
}
