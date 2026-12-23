import type { Metadata } from "next";
import { Suspense } from "react";
import { JsonLdScript } from "@/components/json-ld";
import { type CurrencyCode, ResourceViewed } from "@/lib/analytics";
import { marketAlternates } from "@/lib/i18n/alternates";
import { DEFAULT_LOCALE, type LocaleId, parseLocale } from "@/lib/i18n/locales";
import { routeLocale, routeRenderMode } from "@/lib/i18n/route-locale";
import { getTranslator } from "@/lib/i18n/translator";
import { shopifyRedirectOrNotFound } from "@/lib/routes/not-found";
import { productPath } from "@/lib/routes/route-templates";
import {
  absoluteUrl,
  breadcrumbJsonLd,
  productJsonLd,
} from "@/lib/seo/structured-data";
import { getStorefront } from "@/lib/storefront/data-source";
import { toSearchParams } from "@/lib/storefront/filter-params";
import { isPlaceholderImage } from "@/lib/storefront/image-source";
import {
  requestedSelection,
  resolveProductSelection,
} from "@/lib/storefront/product-state";
import type { Product } from "@/lib/storefront/types";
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

interface ProductPageProps {
  params: Promise<{ mode: string; locale: string; productHandle: string }>;
  searchParams: Promise<SearchParams>;
}

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const { locale: segment, productHandle } = await params;
  const locale = parseLocale(segment) ?? DEFAULT_LOCALE;
  const product = await getStorefront(locale).getProduct(productHandle);
  if (product === null) {
    const t = await getTranslator(locale);
    return { title: t("meta.productNotFound") };
  }
  const image = product.colorways[0]?.images.primary;
  /* A product without the `forward.highlights` metafield has no subtitle. */
  const description = product.subtitle || product.description;
  return {
    title: product.title,
    description,
    alternates: marketAlternates(`/products/${productHandle}`, locale),
    openGraph: {
      /* Next's OpenGraph types have no `product`; `website` is the ogp.me
       * type Next can render for it. */
      type: "website",
      url: absoluteUrl(productPath(product.handle), locale),
      title: product.title,
      description,
      ...(image === undefined || isPlaceholderImage(image)
        ? {}
        : {
            images: [
              {
                url: image.src,
                width: image.width,
                height: image.height,
                alt: image.alt,
              },
            ],
          }),
    },
  };
}

async function relatedProducts(product: Product, locale: LocaleId) {
  const related = await Promise.all(
    product.relatedHandles.map((handle) =>
      getStorefront(locale).getProduct(handle),
    ),
  );
  return related.filter((entry): entry is Product => entry !== null);
}

/** The `product_viewed` product: the variant the URL selects, else the default. */
function viewedProduct(product: Product, searchParams: SearchParams) {
  const requested = requestedSelection(product, toSearchParams(searchParams));
  const { colorway, variant } = resolveProductSelection(
    product,
    requested.colorwayId,
    requested.options,
  );
  return {
    id: product.id,
    title: product.title,
    price: {
      amount: String(variant.price.amount),
      /* Shopify returned it, so it is one of Shopify's codes. */
      currencyCode: variant.price.currencyCode as CurrencyCode,
    },
    vendor: product.vendor,
    variantId: variant.id,
    variantTitle: [
      colorway.name,
      ...variant.selectedOptions.map((o) => o.value),
    ]
      .filter((value) => value !== "")
      .join(" / "),
    quantity: 1,
    ...(product.category === "" ? {} : { productType: product.category }),
  };
}

/**
 * The `product_viewed` event. The variant comes from the query, which is
 * request-time, so the event streams in its own Suspense boundary and the
 * rest of the page stays prerendered.
 */
async function ProductViewedEvent({
  product,
  searchParams,
}: {
  product: Product;
  searchParams: Promise<SearchParams>;
}) {
  return (
    <ResourceViewed
      event="product_viewed"
      payload={{ products: [viewedProduct(product, await searchParams)] }}
      viewKey={product.id}
    />
  );
}

export default async function ProductPage(props: ProductPageProps) {
  const { productHandle } = await props.params;
  const locale = await routeLocale(props.params);
  const [product, page, projectId] = await Promise.all([
    getStorefront(locale).getProduct(productHandle),
    loadWeaversePage({
      locale,
      handle: productHandle,
      mode: await routeRenderMode(props.params),
      pathname: `/products/${productHandle}`,
      searchParams: props.searchParams,
      type: "PRODUCT",
    }),
    Promise.resolve(weaverseProjectId()),
  ]);
  if (product === null || page === null || projectId === null) {
    return shopifyRedirectOrNotFound();
  }
  const [related, t] = await Promise.all([
    relatedProducts(product, locale),
    getTranslator(locale),
  ]);

  return (
    <>
      <Suspense fallback={null}>
        <ProductViewedEvent
          product={product}
          searchParams={props.searchParams}
        />
      </Suspense>
      <JsonLdScript
        data={[
          productJsonLd(product, locale),
          breadcrumbJsonLd(
            [
              [t("meta.breadcrumbHome"), "/"],
              [t("meta.shopTitle"), "/shop"],
              [product.title, productPath(product.handle)],
            ],
            locale,
          ),
        ]}
      />
      <WeaversePage
        data={page}
        dataContext={{ product, products: related }}
        projectId={projectId}
      />
    </>
  );
}
