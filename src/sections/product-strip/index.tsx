"use client";

import { Link } from "@/components/link";
import {
  PLACEHOLDER_PRODUCT_IMAGES,
  PlaceholderProductCard,
} from "@/components/placeholder-product-card";
import { ProductCard } from "@/components/product-card";
import { Section } from "@/components/section";
import { sectionHeading, textLink } from "@/lib/presentation/variants";
import type { Product } from "@/lib/storefront/types";
import type { WeaverseElementProps } from "../weaverse-element";

export interface ProductStripProps extends WeaverseElementProps {
  eyebrowLabel: string;
  heading: string;
  linkLabel: string;
  linkHref: string;
  /** Resolved by `./loader` from the merchant's product selection. */
  loaderData?: { products: readonly Product[] };
}

/**
 * A titled row of product cards with a single catalog link. With no products
 * picked it shows placeholder cards in the same geometry.
 */
function ProductStrip({
  eyebrowLabel,
  heading,
  linkLabel,
  linkHref,
  loaderData,
  ...rest
}: ProductStripProps) {
  const products = loaderData?.products ?? [];
  return (
    <Section {...rest}>
      <header className="mb-11.25 grid grid-cols-1 items-end gap-5 md:grid-cols-feature-row md:gap-10">
        <div>
          <p className="m-0 max-w-copy-narrow font-field-meta text-ui leading-meta font-medium text-signal-strong tracking-field-meta uppercase">
            {eyebrowLabel}
          </p>
          <h2 className={sectionHeading()}>{heading}</h2>
        </div>
        <Link className={textLink()} href={linkHref}>
          {linkLabel}
        </Link>
      </header>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4.5 lg:grid-cols-4">
        {products.length > 0
          ? products.map((product) => (
              <ProductCard key={product.handle} product={product} />
            ))
          : PLACEHOLDER_PRODUCT_IMAGES.map((src) => (
              <PlaceholderProductCard key={src} src={src} />
            ))}
      </div>
    </Section>
  );
}

export default ProductStrip;

export { schema } from "./schema";
