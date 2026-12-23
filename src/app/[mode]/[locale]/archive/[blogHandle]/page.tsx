import type { Metadata } from "next";
import { marketAlternates } from "@/lib/i18n/alternates";
import { DEFAULT_LOCALE, parseLocale } from "@/lib/i18n/locales";
import { routeLocale, routeRenderMode } from "@/lib/i18n/route-locale";
import { getTranslator } from "@/lib/i18n/translator";
import { shopifyRedirectOrNotFound } from "@/lib/routes/not-found";
import { blogPath } from "@/lib/routes/route-templates";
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

interface BlogPageProps {
  params: Promise<{ mode: string; locale: string; blogHandle: string }>;
  searchParams: Promise<SearchParams>;
}

export async function generateMetadata({
  params,
}: BlogPageProps): Promise<Metadata> {
  const { locale: segment, blogHandle } = await params;
  const locale = parseLocale(segment) ?? DEFAULT_LOCALE;
  const [blog, t] = await Promise.all([
    getStorefront(locale).getBlog(blogHandle),
    getTranslator(locale),
  ]);
  if (blog === null) {
    return {};
  }
  return {
    title: t("meta.blogTitle", { title: blog.title }),
    alternates: marketAlternates(blogPath(blog.handle), locale),
  };
}

/**
 * One Shopify blog.
 *
 * `BLOG` composes the page around the blog's articles; the blog reaches the
 * sections through the shared data context because the route picks it, not a
 * merchant. Articles keep their own `/journal/<article>` address.
 */
export default async function BlogPage(props: BlogPageProps) {
  const { blogHandle } = await props.params;
  const locale = await routeLocale(props.params);
  const [blog, page, projectId] = await Promise.all([
    getStorefront(locale).getBlog(blogHandle),
    loadWeaversePage({
      locale,
      handle: blogHandle,
      pathname: `/archive/${blogHandle}`,
      mode: await routeRenderMode(props.params),
      searchParams: props.searchParams,
      type: "BLOG",
    }),
    Promise.resolve(weaverseProjectId()),
  ]);
  if (blog === null || page === null || projectId === null) {
    return shopifyRedirectOrNotFound();
  }

  return (
    <WeaversePage data={page} dataContext={{ blog }} projectId={projectId} />
  );
}
