import Image from "next/image";
import { Link } from "@/components/link";
import type { LocaleId } from "@/lib/i18n/locales";
import { eyebrow } from "@/lib/presentation/variants";
import { articlePath } from "@/lib/routes/route-templates";
import { formatDate } from "@/lib/storefront/format";
import type { JournalArticle } from "@/lib/storefront/types";

interface JournalLeadProps {
  linkLabel: string;
  locale: LocaleId;
  article: JournalArticle;
}

/** The lead field note, rendered as one full-width link card. */
export function JournalLead({ linkLabel, locale, article }: JournalLeadProps) {
  return (
    <Link
      className="mx-3 grid min-h-205 grid-cols-1 bg-ink text-text-inverse md:mx-7 md:grid-cols-split-65"
      href={articlePath(article.handle)}
    >
      <div className="order-1 m-6 min-h-state-min md:order-2 md:min-h-auto">
        {article.heroImage === null ? null : (
          <Image
            className="h-full object-cover"
            src={article.heroImage.src}
            alt={article.heroImage.alt}
            width={article.heroImage.width}
            height={article.heroImage.height}
            sizes="(min-width: 820px) 66vw, 100vw"
            priority
          />
        )}
      </div>
      <div className="order-2 flex flex-col justify-center p-[clamp(36px,6vw,90px)] md:order-1">
        <p className={eyebrow({ tone: "warm" })}>
          {article.plate} · {article.readingMinutes} min read ·{" "}
          {formatDate(article.publishedAt, locale)}
        </p>
        <h2 className="m-0 mb-7 text-balance font-heading text-journal-display leading-heading font-medium tracking-heading">
          {article.title}
        </h2>
        <p>{article.excerpt}</p>
        <span className="inline-flex min-h-touch items-center gap-3.5 self-start border-text-inverse border-b font-body text-ui font-medium tracking-link uppercase after:text-control-lg after:font-normal after:content-['→'] after:transition-transform after:duration-200 after:ease-standard hover:after:translate-x-1.25">
          {linkLabel}
        </span>
      </div>
    </Link>
  );
}
