"use client";

import type {
  CartLine,
  MoneyV2,
  ProductInput,
  ProductVariantInput,
} from "@shopify/hydrogen";
import {
  createCartComponents,
  createProductComponents,
  useCartAnalytics,
} from "@shopify/hydrogen/react";
import type { ReactNode } from "react";
import type { LocaleId } from "@/lib/i18n/locales";
import { formatMoney } from "@/lib/storefront/format";
import type { Product } from "@/lib/storefront/types";

type CartHandlers = typeof import("./shopify-cart").shopifyCartHandlers;

export type ShopifyCartLineData = CartLine;
export type ShopifyMoney = MoneyV2;

export const {
  CartProvider: ShopifyCartProvider,
  useCart: useShopifyCart,
  useCartForm: useShopifyCartForm,
} = createCartComponents<CartHandlers>();

export const {
  ProductProvider: ShopifyProductProvider,
  useProductForm: useShopifyProductForm,
} = createProductComponents<ProductInput>();

/** The most of one variant a single add or line may hold. */
export const MAX_LINE_QUANTITY = 9;

/**
 * Hydrogen's cart tracker: `cart_updated`, `product_added_to_cart` and
 * `product_removed_from_cart` on every confirmed cart change. Render once
 * inside each cart provider; Hydrogen dedupes the layout's and the cart
 * page's trackers by the cart's `updatedAt`.
 */
export function CartAnalytics() {
  useCartAnalytics();
  return null;
}

export function ShopifyCartRuntime({ children }: { children: ReactNode }) {
  return (
    <ShopifyCartProvider>
      <CartAnalytics />
      {children}
    </ShopifyCartProvider>
  );
}

/** Renders Shopify cart money, or an em dash when it is absent or off-currency. */
export function formatShopifyMoney(
  value: ShopifyMoney | undefined,
  locale: LocaleId,
): string {
  if (value === undefined) return "—";
  return formatMoney(
    { amount: Number(value.amount), currencyCode: value.currencyCode },
    locale,
  );
}

/**
 * A cart line's option values for display. Shopify's `Default Title` is the
 * marker of a single-variant product, not something the shopper chose.
 */
export function cartLineOptions(
  selectedOptions: readonly { value: string }[] | undefined,
): string {
  return (selectedOptions ?? [])
    .map(({ value }) => value)
    .filter((value) => value !== "Default Title")
    .join(" · ");
}

export function toHydrogenProductInput(
  product: Product,
  colorwayId: string,
  selectedVariantId?: string,
): ProductInput {
  const colorway = product.colorways.find(({ id }) => id === colorwayId);
  if (colorway === undefined) {
    throw new Error("Product colorway is unavailable.");
  }
  /* A product without Color has no Color option to report. */
  const colorOption = product.hasColorOption
    ? [{ name: "Color", optionValues: [{ name: colorway.name }] }]
    : [];
  const variants: ProductVariantInput[] = product.variants
    .filter((variant) => variant.colorwayId === colorwayId)
    .map((variant) => ({
      id: variant.id,
      title:
        variant.selectedOptions.map(({ value }) => value).join(" / ") ||
        "Default",
      availableForSale: variant.availableForSale,
      selectedOptions: [
        ...colorOption.map(({ name }) => ({ name, value: colorway.name })),
        ...variant.selectedOptions.map((option) => ({ ...option })),
      ],
      price: {
        amount: String(variant.price.amount),
        currencyCode: variant.price.currencyCode,
      },
    }));
  const selectedOrFirstAvailableVariant =
    variants.find((variant) => variant.id === selectedVariantId) ??
    variants.find((variant) => variant.availableForSale) ??
    variants[0] ??
    null;
  const options = [
    ...colorOption,
    ...product.options
      .filter(({ name }) => name !== "Color")
      .map((option) => ({
        name: option.name,
        optionValues: option.values.map((value) => ({ name: value })),
      })),
  ];
  const optionNames = new Set(options.map(({ name }) => name));
  for (const variant of variants) {
    for (const selectedOption of variant.selectedOptions) {
      if (optionNames.has(selectedOption.name)) continue;
      options.push({
        name: selectedOption.name,
        optionValues: [{ name: selectedOption.value }],
      });
      optionNames.add(selectedOption.name);
    }
  }
  return {
    id: product.id,
    handle: product.handle,
    title: product.title,
    options,
    selectedOrFirstAvailableVariant,
    adjacentVariants: variants,
  };
}

interface CartMessage {
  message: string;
  code?: string | null;
}

interface CartMessageGroup {
  userErrors: readonly CartMessage[];
  warnings: readonly CartMessage[];
}

/**
 * What the cart page tells the shopper went wrong. Shopify reports every
 * discount code as not honored once the cart is empty, which says nothing
 * useful, so those warnings are left out then.
 */
export function cartErrorMessages(
  errors: {
    cart: CartMessageGroup;
    network: readonly { message: string }[];
    lines: ReadonlyMap<string, CartMessageGroup>;
  },
  isEmpty: boolean,
): string[] {
  return [
    ...errors.cart.userErrors,
    ...errors.cart.warnings.filter(
      ({ code }) => !(isEmpty && code?.startsWith("DISCOUNT_")),
    ),
    ...errors.network,
    ...Array.from(errors.lines.values()).flatMap((group) => [
      ...group.userErrors,
      ...group.warnings,
    ]),
  ].map(({ message }) => message);
}
