"use client";

import { LocaleProvider as HydrogenLocaleProvider } from "@shopify/hydrogen/react";
import { usePathname as useNextPathname } from "next/navigation";
import { createContext, type ReactNode, useContext } from "react";

import {
  DEFAULT_LOCALE,
  type LocaleId,
  localeI18n,
  localePathPrefix,
  splitLocale,
} from "./locales";

const LocaleContext = createContext<LocaleId>(DEFAULT_LOCALE);

/**
 * The locale of the page being rendered, for client components below it.
 * Hydrogen gets it too, so the cart and predictive search send their requests
 * under the page's prefix (`/de-de/api/cart`), in the page's market.
 */
export function LocaleProvider({
  locale,
  children,
}: {
  locale: LocaleId;
  children: ReactNode;
}) {
  return (
    <LocaleContext value={locale}>
      <HydrogenLocaleProvider
        locale={{ ...localeI18n(locale), pathPrefix: localePathPrefix(locale) }}
      >
        {children}
      </HydrogenLocaleProvider>
    </LocaleContext>
  );
}

export function useLocale(): LocaleId {
  return useContext(LocaleContext);
}

/**
 * The pathname as the shopper sees it. On the server Next reports the
 * proxy's rewrite target, so the default market's `/shop` reads as
 * `/en-us/shop` until hydration; its prefix never belongs in a URL.
 */
export function usePathname(): string {
  const pathname = useNextPathname();
  const { locale, path } = splitLocale(pathname);
  return locale === DEFAULT_LOCALE ? path : pathname;
}
