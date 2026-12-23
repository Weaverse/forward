import { getWeaverseNextSeoMetadata } from "@weaverse/hydrogen/next/server";
import type { Metadata } from "next";
import { marketAlternates } from "@/lib/i18n/alternates";
import { routeLocale, routeRenderMode } from "@/lib/i18n/route-locale";
import { shopifyRedirectOrNotFound } from "@/lib/routes/not-found";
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

interface CustomPageProps {
  params: Promise<{ mode: string; locale: string; slug: string[] }>;
  searchParams: Promise<SearchParams>;
}

/**
 * Every Weaverse `CUSTOM` page, served by one route.
 *
 * Merchants create custom pages at paths this repository cannot know ahead of
 * time, so there is no route file per page.
 *
 * Sitting at the app root, this also catches every path no other route
 * matches. A path Shopify redirects (`/admin`, the store's URL redirects) is
 * redirected; anything else renders the not-found page (see the note on
 * `instant` above for the status code).
 */
export default async function WeaverseCustomPage(props: CustomPageProps) {
  const { slug } = await props.params;
  const locale = await routeLocale(props.params);
  const pathname = `/${slug.join("/")}`;

  const page = await loadWeaversePage({
    locale,
    pathname,
    mode: await routeRenderMode(props.params),
    searchParams: props.searchParams,
    type: "CUSTOM",
  });
  const projectId = weaverseProjectId();

  if (page === null || projectId === null) {
    return shopifyRedirectOrNotFound();
  }

  return <WeaversePage data={page} projectId={projectId} />;
}

export async function generateMetadata(
  props: CustomPageProps,
): Promise<Metadata> {
  const { slug } = await props.params;
  const locale = await routeLocale(props.params);
  const page = await loadWeaversePage({
    locale,
    pathname: `/${slug.join("/")}`,
    mode: await routeRenderMode(props.params),
    searchParams: props.searchParams,
    type: "CUSTOM",
  });

  /* The not-found page is `noindex`; without a page the SDK would add its
   * default `index, follow` beside it. */
  if (page === null) return {};

  const seo = getWeaverseNextSeoMetadata(page);
  /* The market alternates stay; a canonical URL the merchant set in Studio
   * replaces the self-canonical. */
  return {
    ...seo,
    alternates: {
      ...marketAlternates(`/${slug.join("/")}`, locale),
      ...seo.alternates,
    },
  };
}
