"use client";

import { IMAGES_PLACEHOLDERS } from "@weaverse/hydrogen/next";
import Image from "next/image";
import { useT } from "@/lib/i18n/t";

/**
 * Weaverse's product placeholder art, for grids shown before the merchant
 * picks products. Four, so a four-up row is full.
 */
export const PLACEHOLDER_PRODUCT_IMAGES = [
  IMAGES_PLACEHOLDERS.product_1,
  IMAGES_PLACEHOLDERS.product_2,
  IMAGES_PLACEHOLDERS.product_3,
  IMAGES_PLACEHOLDERS.product_4,
] as const;

/**
 * Stands in for a `ProductCard` until products are picked, in the same
 * geometry, so a fresh section reads as a grid instead of an empty band.
 *
 * The art is SVG, which `next/image` serves as-is rather than optimizing.
 */
export function PlaceholderProductCard({ src }: { src: string }) {
  const t = useT();
  return (
    <article className="min-w-0" aria-hidden="true">
      <Image
        className="aspect-4/5 bg-media-placeholder object-cover"
        src={src}
        alt=""
        width={1024}
        height={1280}
        unoptimized
      />
      <div className="flex justify-between gap-4.5 border-ink border-t pt-3.5 pb-5.5">
        <span className="font-heading text-copy font-semibold text-text-muted sm:text-card-title">
          {t("sections.placeholder.productTitle")}
        </span>
        <span className="whitespace-nowrap text-label text-text-muted">
          $00.00
        </span>
      </div>
    </article>
  );
}
