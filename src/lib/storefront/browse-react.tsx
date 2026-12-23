"use client";

/**
 * Hydrogen's collection store for the catalog and search pages. It follows the
 * shopper's filters, order and search term, and sends Shopify's
 * `shopify:collection:view`, `shopify:collection:update` and
 * `shopify:search:update` events. The URL stays the source of truth: every
 * control is a link or a GET form that works without JavaScript, and the store
 * takes over a plain click or submit.
 */

import {
  type CollectionData,
  getSearchLinkProps,
  type SearchCollectionData,
} from "@shopify/hydrogen";
import {
  CollectionProvider,
  useCollection,
  useCollectionActions,
  useCollectionForm,
} from "@shopify/hydrogen/react";
import { useRouter, useSearchParams } from "next/navigation";
import type { MouseEvent, ReactNode } from "react";

import { startNavigationProgress } from "@/components/navigation-progress";
import { usePathname } from "@/lib/i18n/locale-context";
import { parseFilterInput } from "@/lib/storefront/filter-params";

/** Submits a browse form through the store. Spread `formProps()` on the form. */
export { useCollectionForm as useBrowseForm };

/** Opens a localized path with the App Router, showing the progress bar. */
function useNavigate() {
  const router = useRouter();
  return (href: string, options?: { scroll: boolean }) => {
    startNavigationProgress(href);
    router.push(href, options);
  };
}

/** Wraps a catalog or search page. `data` describes what the server read. */
export function BrowseProvider({
  data,
  children,
}: {
  data: CollectionData | SearchCollectionData;
  children: ReactNode;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const pathname = usePathname();
  const urlSearch = useSearchParams().toString();

  return (
    <CollectionProvider
      data={data}
      urlSearch={urlSearch}
      onChange={(search) => {
        /* Every change is its own history entry, as a followed link is, so
         * Back undoes one filter at a time. Only a change that ends on the
         * current URL replaces it. */
        const href = `${pathname}${search}`;
        if (new URLSearchParams(search).toString() === urlSearch) {
          router.replace(href, { scroll: false });
        } else {
          navigate(href, { scroll: false });
        }
      }}
    >
      {children}
    </CollectionProvider>
  );
}

/** A click the browser would follow in this tab: no modifier, main button. */
function isPlainClick(event: MouseEvent): boolean {
  return (
    event.button === 0 &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey
  );
}

/** Click handlers for the links that change the applied filters. */
export function useFilterLinks() {
  const { toggleFilterInput, setFilters } = useCollectionActions();
  const filters = useCollection((state) => state.filters);
  function onPlainClick(change: () => void) {
    return (event: MouseEvent) => {
      if (isPlainClick(event)) {
        event.preventDefault();
        change();
      }
    };
  }
  return {
    /** Applies or removes a facet value by its Shopify `input`. */
    toggle: (input: string) =>
      onPlainClick(() => {
        const available = parseFilterInput(input)?.available;
        if (
          available == null ||
          filters.some((filter) => filter.available === available)
        ) {
          toggleFilterInput(input);
          return;
        }
        /* In stock and out of stock replace each other, as in the link's own
         * href. Hydrogen's toggle would drop both. */
        setFilters([
          ...filters.filter((filter) => filter.available == null),
          { available },
        ]);
      }),
    clear: () => onPlainClick(() => setFilters([])),
  };
}

/** The click handler for a link to the search page, given its localized URL. */
export function useSearchLinkClick() {
  const navigate = useNavigate();
  return (href: string) =>
    getSearchLinkProps(href, { onNavigate: (url) => navigate(url) }).onClick;
}
