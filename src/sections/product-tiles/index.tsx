"use client";

import { IMAGES_PLACEHOLDERS } from "@weaverse/hydrogen/next";
import Image from "next/image";
import { Link } from "@/components/link";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n/t";
import { productPath } from "@/lib/routes/route-templates";
import type { Product, StorefrontImage } from "@/lib/storefront/types";
import {
  elementAttributes,
  type WeaverseElementProps,
} from "../weaverse-element";

interface ProductTilesProps extends WeaverseElementProps {
  /** Resolved by `./loader` from the merchant's product selection. */
  loaderData?: {
    tiles: readonly { product: Product; image: StorefrontImage }[];
  };
}

/* Shown until products are picked, so a fresh section keeps its row. The art
 * is SVG, which `next/image` serves as-is rather than optimizing. */
const PLACEHOLDER_IMAGES = [
  IMAGES_PLACEHOLDERS.product_5,
  IMAGES_PLACEHOLDERS.product_9,
  IMAGES_PLACEHOLDERS.product_13,
];

const TILE_CLASS = "relative min-h-150 text-text-inverse md:min-h-162.5";
const IMAGE_CLASS = "h-full object-cover saturate-65";
const CAPTION_CLASS =
  "absolute right-5 bottom-5 left-5 grid gap-1.75 bg-ink/92 p-5";

/** Full-bleed product tiles, each linking through to its product page. */
function ProductTiles({ loaderData, ...rest }: ProductTilesProps) {
  const t = useT();
  const tiles = loaderData?.tiles ?? [];
  return (
    <section
      {...elementAttributes(rest)}
      className="grid grid-cols-1 bg-ink md:grid-cols-3"
    >
      {tiles.length === 0
        ? PLACEHOLDER_IMAGES.map((src) => (
            <div aria-hidden="true" className={TILE_CLASS} key={src}>
              <Image
                className={cn(IMAGE_CLASS, "bg-media-placeholder")}
                src={src}
                alt=""
                width={1024}
                height={1024}
                unoptimized
              />
              <div className={CAPTION_CLASS}>
                <span>{t("sections.placeholder.category")}</span>
                <strong>{t("sections.placeholder.productTitle")}</strong>
                <span>{t("sections.inspectProduct")}</span>
              </div>
            </div>
          ))
        : null}
      {tiles.map(({ product, image }) => (
        <Link
          className={TILE_CLASS}
          href={productPath(product.handle)}
          key={product.handle}
        >
          <Image
            className={IMAGE_CLASS}
            src={image.src}
            alt={image.alt}
            width={image.width}
            height={image.height}
            sizes="(min-width: 820px) 34vw, 100vw"
          />
          <div className={CAPTION_CLASS}>
            <span>{product.category}</span>
            <strong>{product.title}</strong>
            <span>{t("sections.inspectProduct")}</span>
          </div>
        </Link>
      ))}
    </section>
  );
}

export default ProductTiles;

export { schema } from "./schema";
