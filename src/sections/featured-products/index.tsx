"use client";

import type { ReactNode } from "react";
import {
  PLACEHOLDER_PRODUCT_IMAGES,
  PlaceholderProductCard,
} from "@/components/placeholder-product-card";
import { ProductCard } from "@/components/product-card";
import { Section } from "@/components/section";
import type { Product } from "@/lib/storefront/types";
import type { WeaverseElementProps } from "../weaverse-element";

interface FeaturedProductsProps extends WeaverseElementProps {
  children?: ReactNode;
  /** Resolved by `./loader` from the merchant's product selection. */
  loaderData?: { products: readonly Product[] };
}

/**
 * A four-up product grid introduced by a heading block on the left and a link
 * block on the right. With no products picked it shows placeholder cards in
 * the same geometry instead of collapsing to an empty band.
 */
function FeaturedProducts({
  children,
  loaderData,
  ...rest
}: FeaturedProductsProps) {
  const products = loaderData?.products ?? [];
  return (
    <Section {...rest} aria-labelledby="home-featured-title">
      <header className="mb-11.25 flex flex-col items-start justify-between gap-5 md:flex-row md:items-end md:gap-10">
        {children}
      </header>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4.5 md:grid-cols-4">
        {products.length > 0
          ? products.map((product, index) => (
              <ProductCard
                key={product.handle}
                product={product}
                priority={index < 2}
              />
            ))
          : PLACEHOLDER_PRODUCT_IMAGES.map((src) => (
              <PlaceholderProductCard key={src} src={src} />
            ))}
      </div>
    </Section>
  );
}

export default FeaturedProducts;

export { schema } from "./schema";
