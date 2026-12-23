"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import { Link } from "@/components/link";
import { useT } from "@/lib/i18n/t";
import { productPath } from "@/lib/routes/route-templates";
import type { Product, StorefrontImage } from "@/lib/storefront/types";
import { weaverseImageOrPlaceholder } from "@/lib/weaverse/image";
import { parseRows } from "../parse";
import {
  elementAttributes,
  type WeaverseElementProps,
} from "../weaverse-element";

interface HomeHeroProps extends WeaverseElementProps {
  children?: ReactNode;
  /** One `value | label` pair per line. Parsed by `../parse`. */
  stats: string;
  /** A Builder image value, a StorefrontImage, or nothing. */
  image?: StorefrontImage | unknown;
  /** Resolved by `./loader` from the merchant's product selection. */
  loaderData?: { featuredProduct: Product | null };
}

/** Home hero: split copy and image, with a summary stat row and image badge. */
function HomeHero({
  children,
  stats,
  image,
  loaderData,
  ...rest
}: HomeHeroProps) {
  const t = useT();
  const featuredProduct = loaderData?.featuredProduct ?? undefined;
  const resolvedImage = weaverseImageOrPlaceholder(image, "banner_1");
  return (
    <section
      {...elementAttributes(rest)}
      aria-labelledby="home-hero-title"
      className="grid min-h-[calc(100svh_-_var(--spacing-announcement)_-_var(--spacing-header-compact)_+_var(--header-inset,0px))] grid-cols-1 bg-ink text-text-inverse md:min-h-[calc(100svh_-_var(--spacing-announcement)_-_var(--spacing-header)_+_var(--header-inset,0px))] md:grid-cols-[minmax(390px,0.78fr)_minmax(0,1.22fr)]"
    >
      <div className="flex flex-col justify-center px-page-gutter py-13.75 md:p-[clamp(48px,6vw,100px)]">
        {children}
        <dl className="mt-11.25 grid grid-cols-3 border-border-dark-subtle border-t pt-9 md:mt-auto">
          {parseRows(stats, 2).map(([value, label]) => (
            <div className="grid gap-1.5" key={label}>
              <dt className="m-0 font-field-meta text-micro text-text-dark-meta uppercase">
                {label}
              </dt>
              <dd className="m-0 font-heading text-heading-4">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="relative mx-2.5 mt-0 mb-2.5 min-h-[68svh] overflow-hidden md:m-5 md:min-h-190">
        <Image
          className="absolute inset-0 h-full object-cover saturate-78 contrast-105"
          src={resolvedImage.src}
          alt={resolvedImage.alt}
          width={resolvedImage.width}
          height={resolvedImage.height}
          sizes="(min-width: 820px) 58vw, 100vw"
          priority
        />
        {featuredProduct !== undefined ? (
          <Link
            className="absolute right-4.5 bottom-4.5 grid w-[min(330px,calc(100%-36px))] gap-2 bg-signal p-5 text-ink"
            href={productPath(featuredProduct.handle)}
          >
            <span className="font-field-meta text-micro uppercase">
              {t("sections.featuredSystem")}
            </span>
            <strong className="font-heading text-home-feature-title">
              {featuredProduct.title}
            </strong>
            <span className="font-field-meta text-micro uppercase">
              {t("sections.viewProduct")}
            </span>
          </Link>
        ) : null}
      </div>
    </section>
  );
}

export default HomeHero;

export { schema } from "./schema";
