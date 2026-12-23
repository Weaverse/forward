/**
 * Forward's Weaverse theme schema.
 *
 * The schema is composed from one file per setting group under `./settings/`,
 * so a group is edited in isolation and `./settings/types.ts` can derive the
 * `ThemeSettings` type straight from the same declarations.
 *
 * The contract makes Header and Footer settings-owned rather than
 * section-owned, which is why the global surfaces appear here as groups
 * instead of in the component registry.
 */

import {
  toThemeRoutes,
  type WeaverseNextI18n,
  type WeaverseNextThemeSchema,
} from "@weaverse/hydrogen/next";

import {
  DEFAULT_LOCALE,
  LOCALE_IDS,
  LOCALES,
  type LocaleId,
  localePathPrefix,
  localeTag,
} from "@/lib/i18n/locales";
import { STATIC_CONTENT } from "@/lib/i18n/static-content";
import { ROUTE_TEMPLATES } from "@/lib/routes/route-templates";

import { editorialImagerySettings } from "./settings/editorial-imagery";
import { footerSettings } from "./settings/footer";
import { headerSettings } from "./settings/header";
import { layoutSettings } from "./settings/layout";

/** A market as Studio's market selector and Translation Manager read it. */
function shopLocale(locale: LocaleId): WeaverseNextI18n {
  const { country, currency, direction, label, language } = LOCALES[locale];
  return {
    pathPrefix: localePathPrefix(locale),
    label,
    language,
    country,
    currency,
    hreflang: localeTag(locale),
    direction,
  };
}

export const themeSchema: WeaverseNextThemeSchema = {
  info: {
    name: "Forward",
    version: process.env.THEME_VERSION ?? "0.0.0",
  },
  settings: [
    layoutSettings,
    headerSettings,
    footerSettings,
    editorialImagerySettings,
  ],
  /* Derived from `LOCALES`, so a market is added in one place. `translation`
   * and `staticContent` are what Studio's Translation Manager reads. */
  i18n: {
    urlStructure: "url-path",
    defaultLocale: shopLocale(DEFAULT_LOCALE),
    shopLocales: LOCALE_IDS.map(shopLocale),
    translation: true,
    staticContent: STATIC_CONTENT,
  },
  /* Where Studio's page selector finds each page type. Hydrogen has no route
   * for all products, and its article paths must name the blog. */
  routes: toThemeRoutes(ROUTE_TEMPLATES, {
    ALL_PRODUCTS: "/shop",
    ARTICLE: "/journal/:handle",
  }),
};

export type {
  EditorialImagerySettings,
  FooterSettings,
  HeaderSettings,
  ThemeSettings,
} from "./settings/types";
