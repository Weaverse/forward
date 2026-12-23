import type { Metadata } from "next";
import { marketAlternates } from "@/lib/i18n/alternates";
import { DEFAULT_LOCALE, parseLocale } from "@/lib/i18n/locales";
import { routeLocale, routeRenderMode } from "@/lib/i18n/route-locale";
import { getTranslator } from "@/lib/i18n/translator";
import { shopifyRedirectOrNotFound } from "@/lib/routes/not-found";
import { articlePath } from "@/lib/routes/route-templates";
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

interface ArticlePageProps {
  params: Promise<{ mode: string; locale: string; articleHandle: string }>;
  searchParams: Promise<SearchParams>;
}

export async function generateMetadata({
  params,
}: ArticlePageProps): Promise<Metadata> {
  const { locale: segment, articleHandle } = await params;
  const locale = parseLocale(segment) ?? DEFAULT_LOCALE;
  const [article, t] = await Promise.all([
    getStorefront(locale).getArticle(articleHandle),
    getTranslator(locale),
  ]);
  if (article === null) {
    return { title: t("meta.articleNotFound") };
  }
  return {
    title: t("meta.articleTitle", { title: article.title }),
    description: article.excerpt,
    alternates: marketAlternates(articlePath(article.handle), locale),
  };
}

/**
 * Journal article.
 *
 * `ARTICLE` composes the chrome around content written in Shopify: the body
 * blocks are rendered verbatim, and the article itself reaches the sections
 * through the shared data context because the route picks it, not a merchant.
 */
export default async function ArticlePage(props: ArticlePageProps) {
  const { articleHandle } = await props.params;
  const locale = await routeLocale(props.params);
  const [article, page, projectId] = await Promise.all([
    getStorefront(locale).getArticle(articleHandle),
    loadWeaversePage({
      locale,
      handle: articleHandle,
      pathname: `/journal/${articleHandle}`,
      mode: await routeRenderMode(props.params),
      searchParams: props.searchParams,
      type: "ARTICLE",
    }),
    Promise.resolve(weaverseProjectId()),
  ]);
  if (article === null || page === null || projectId === null) {
    return shopifyRedirectOrNotFound();
  }

  return (
    <WeaversePage data={page} dataContext={{ article }} projectId={projectId} />
  );
}
