"use client";

/**
 * Hydrogen's collection store for the catalog and search pages. It follows the
 * shopper's filters, order and search term, and sends Shopify's
 * `shopify:collection:view`, `shopify:collection:update` and
 * `shopify:search:update` events. The URL stays the source of truth: every
 * control is a real link or GET form, which works before the page hydrates and
 * in a new tab, and the store takes over a plain click or submit.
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
import {
  type FormEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
} from "react";

import {
  startNavigationProgress,
  stopNavigationProgress,
} from "@/components/navigation-progress";
import { usePathname } from "@/lib/i18n/locale-context";
import {
  parsePriceForm,
  SORT_PARAM,
  toggledFilters,
} from "@/lib/storefront/filter-params";

/** Submits the search form through the store. Spread `formProps()` on it. */
export { useCollectionForm as useSearchForm };

/** Wraps a catalog or search page. `data` describes what the server read. */
export function BrowseProvider({
  data,
  children,
}: {
  data: CollectionData | SearchCollectionData;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const urlSearch = useSearchParams().toString();
  /** URLs asked for, oldest first, until the router shows the last one. */
  const requested = useRef<string[]>([]);

  useEffect(() => {
    /* Rapid changes can show an earlier one on the way. Any other URL means
     * the shopper went somewhere else, and the requests are off. */
    const shown = requested.current.lastIndexOf(browseUrl(pathname, urlSearch));
    if (shown === -1 || shown === requested.current.length - 1) {
      requested.current = [];
    }
  }, [pathname, urlSearch]);

  function onChange(search: string) {
    const href = browseUrl(pathname, search.replace(/^\?/, ""));
    if (href === browseUrl(pathname, urlSearch)) {
      /* Undone before it loaded: there is nowhere left to go. */
      requested.current = [];
      stopNavigationProgress();
      router.replace(href, { scroll: false });
      return;
    }
    /* Every change is its own history entry, as a followed link is, so Back
     * undoes one filter at a time. Hydrogen asks again for a URL that a rapid
     * second change made the router skip; that is the same entry. */
    startNavigationProgress(href);
    if (requested.current.at(-1) === href) {
      router.replace(href, { scroll: false });
    } else {
      router.push(href, { scroll: false });
      requested.current.push(href);
    }
  }

  return (
    <CollectionProvider data={data} urlSearch={urlSearch} onChange={onChange}>
      {children}
    </CollectionProvider>
  );
}

function browseUrl(pathname: string, search: string): string {
  return search === "" ? pathname : `${pathname}?${search}`;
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
  const { setFilters } = useCollectionActions();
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
      onPlainClick(() => setFilters(toggledFilters(filters, input))),
    clear: () => onPlainClick(() => setFilters([])),
  };
}

/**
 * Submit handlers for the order and price forms. Each changes only its own
 * part of the store: the form's hidden fields describe the page as it was
 * rendered, and would undo a filter that is still loading.
 */
export function useBrowseForms() {
  const { setFilters, setSortByValue } = useCollectionActions();
  const filters = useCollection((state) => state.filters);
  return {
    submitSort: (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const value = new FormData(event.currentTarget).get(SORT_PARAM);
      setSortByValue(String(value ?? ""));
    },
    submitPrice: (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const price = parsePriceForm(event.currentTarget);
      const others = filters.filter((filter) => filter.price == null);
      setFilters(price === null ? others : [...others, price]);
    },
  };
}

/** The click handler for a link to the search page, given its localized URL. */
export function useSearchLinkClick() {
  const router = useRouter();
  return (href: string) =>
    getSearchLinkProps(href, {
      onNavigate: (url) => {
        startNavigationProgress(url);
        router.push(url);
      },
    }).onClick;
}
