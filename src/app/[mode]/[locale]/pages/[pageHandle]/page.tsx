import type { Metadata } from "next";
import { marketAlternates } from "@/lib/i18n/alternates";
import { DEFAULT_LOCALE, parseLocale } from "@/lib/i18n/locales";
import { routeLocale, routeRenderMode } from "@/lib/i18n/route-locale";
import { getTranslator } from "@/lib/i18n/translator";
import { shopifyRedirectOrNotFound } from "@/lib/routes/not-found";
import { pagePath } from "@/lib/routes/route-templates";
import { getStorefront } from "@/lib/storefront/data-source";
import { WeaversePage } from "@/lib/weaverse/page";
import {
  loadWeaversePage,
  type SearchParams,
  weaverseProjectId,
} from "@/lib/weaverse/server";

/*
 * A handle is known only at request time, so a first visit renders the page
 * on request (Next keeps the result for the next visitor) and the route opts
 * out of instant-navigation validation. The shell streams first, so a missing
 * handle renders the `noindex` not-found page under a 200, and a Shopify
 * redirect happens in the browser.
 */
export const instant = false;

interface StorePageProps {
  params: Promise<{ mode: string; locale: string; pageHandle: string }>;
  searchParams: Promise<SearchParams>;
}

export async function generateMetadata({
  params,
}: StorePageProps): Promise<Metadata> {
  const { locale: segment, pageHandle } = await params;
  const locale = parseLocale(segment) ?? DEFAULT_LOCALE;
  const page = await getStorefront(locale).getPage(pageHandle);
  if (page === null) {
    const t = await getTranslator(locale);
    return { title: t("meta.pageNotFound") };
  }
  return {
    title: page.title,
    description: page.intro,
    alternates: marketAlternates(pagePath(page.handle), locale),
  };
}

/**
 * Shopify page.
 *
 * `PAGE` is composable chrome around body content the merchant edits in
 * Shopify: the hero title, the premise copy, and the value cards all come from
 * the page resource, which reaches the sections through the shared data
 * context. Studio owns the surrounding layout and labels.
 */
export default async function StorePageRoute(props: StorePageProps) {
  const { pageHandle } = await props.params;
  const locale = await routeLocale(props.params);
  const [page, weaversePage, projectId] = await Promise.all([
    getStorefront(locale).getPage(pageHandle),
    loadWeaversePage({
      locale,
      handle: pageHandle,
      pathname: `/pages/${pageHandle}`,
      mode: await routeRenderMode(props.params),
      searchParams: props.searchParams,
      type: "PAGE",
    }),
    Promise.resolve(weaverseProjectId()),
  ]);
  if (page === null || weaversePage === null || projectId === null) {
    return shopifyRedirectOrNotFound();
  }

  return (
    <WeaversePage
      data={weaversePage}
      dataContext={{ page }}
      projectId={projectId}
    />
  );
}
