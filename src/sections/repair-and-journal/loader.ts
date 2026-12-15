import type { WeaverseNextComponentLoaderArgs } from "@weaverse/hydrogen/next";
import { getStorefront } from "@/lib/storefront/data-source";
import type { JournalArticle } from "@/lib/storefront/types";
import { loaderLocale } from "@/lib/weaverse/request-info";

export interface RepairAndJournalLoaderData {
  article: JournalArticle | null;
}

/**
 * Resolves the dispatch shown beside the repair card.
 *
 * The section always shows the most recent article rather than a chosen one:
 * "latest field note" is the editorial promise, and pinning a specific article
 * would quietly turn it into a stale one. It reads every blog, so a store
 * without articles shows the repair card alone.
 */
export async function loader({
  context,
}: WeaverseNextComponentLoaderArgs): Promise<RepairAndJournalLoaderData> {
  const locale = loaderLocale(context);
  const articles = await getStorefront(locale).listArticles();
  return { article: articles[0] ?? null };
}
