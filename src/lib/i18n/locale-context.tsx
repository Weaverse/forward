"use client";

import { LocaleProvider as HydrogenLocaleProvider } from "@shopify/hydrogen/react";
import { usePathname as useNextPathname } from "next/navigation";
import { createContext, type ReactNode, useContext } from "react";

import { splitRenderMode } from "@/lib/weaverse/render-mode";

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
 * `/live/en-us/shop` until hydration. The render mode never belongs in a URL,
 * and neither does the default market's prefix.
 */
export function usePathname(): string {
  const pathname = withoutRenderMode(useNextPathname());
  const { locale, path } = splitLocale(pathname);
  return locale === DEFAULT_LOCALE ? path : pathname;
}

/**
 * The path without the proxy's mode segment. A rewrite target always puts a
 * locale after the mode, so a custom page a merchant named `/live` keeps its
 * path.
 */
function withoutRenderMode(pathname: string): string {
  const { mode, path } = splitRenderMode(pathname);
  return mode !== null && splitLocale(path).locale !== null ? path : pathname;
}
