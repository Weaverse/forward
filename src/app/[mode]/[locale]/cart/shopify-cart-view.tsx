"use client";

import Image from "next/image";
import { Link } from "@/components/link";
import { productPath } from "@/lib/routes/route-templates";

import {
  cartLineOptions,
  formatShopifyMoney as money,
  type ShopifyCartLineData,
  useShopifyCart,
  useShopifyCartForm,
} from "@/lib/cart/shopify-cart-react";
import { cn } from "@/lib/cn";
import { useLocale } from "@/lib/i18n/locale-context";
import { useT } from "@/lib/i18n/t";
import { PRODUCT_PLACEHOLDER_IMAGE } from "@/lib/storefront/image-source";
import {
  CART_DISABLED_CTA,
  CART_EMPTY_HEADING,
  CART_EMPTY_STATE,
  CART_EYEBROW,
  CART_IMAGE,
  CART_LINE,
  CART_LINE_CONTROLS,
  CART_LINE_HEADING,
  CART_PAGE_HEADING,
  CART_PRIMARY_CTA,
  CART_QUANTITY,
  CART_QUANTITY_BUTTON,
  CART_REMOVE_BUTTON,
  CART_SUMMARY_NOTE,
  CART_SUMMARY_ROW,
  CART_SUMMARY_TOTAL,
} from "./presentation";

function ShopifyCartLine({
  line,
  pending,
}: {
  line: ShopifyCartLineData;
  pending: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const { formProps, register } = useShopifyCartForm();
  const title = line.merchandise?.product.title ?? t("cart.fallbackTitle");
  const handle = line.merchandise?.product.handle;
  const href = handle === undefined ? "/shop" : productPath(handle);
  const details = cartLineOptions(line.merchandise?.selectedOptions);
  /* Shopify falls back to the product image, so none at all means an
   * image-less product: show the placeholder. */
  const image = line.merchandise?.image ?? {
    url: PRODUCT_PLACEHOLDER_IMAGE.src,
    altText: null,
    width: PRODUCT_PLACEHOLDER_IMAGE.width,
    height: PRODUCT_PLACEHOLDER_IMAGE.height,
  };

  return (
    <article className={CART_LINE}>
      <Link href={href}>
        <Image
          alt={image.altText ?? title}
          className={CART_IMAGE}
          height={image.height ?? 240}
          sizes="190px"
          src={image.url}
          width={image.width ?? 190}
        />
      </Link>
      <div>
        <h2 className={CART_LINE_HEADING}>
          <Link href={href}>{title}</Link>
        </h2>
        {details.length === 0 ? null : (
          <p className="text-text-muted">{details}</p>
        )}
        <form {...formProps()} className={CART_LINE_CONTROLS}>
          <input type="hidden" {...register("lineId", { value: line.id })} />
          <div className={CART_QUANTITY}>
            <button
              {...register("decrease")}
              aria-label={t("cart.decreaseLine", { title })}
              className={CART_QUANTITY_BUTTON}
              disabled={pending}
              type="submit"
            >
              −
            </button>
            <output
              className="grid place-items-center font-bold"
              aria-live="polite"
            >
              {line.quantity}
            </output>
            <button
              {...register("increase")}
              aria-label={t("cart.increaseLine", { title })}
              className={CART_QUANTITY_BUTTON}
              disabled={pending}
              type="submit"
            >
              +
            </button>
          </div>
          <button
            {...register("remove")}
            className={CART_REMOVE_BUTTON}
            disabled={pending}
            type="submit"
          >
            {t("cart.remove")}
            <span className="sr-only"> {t("cart.removeLine", { title })}</span>
          </button>
        </form>
      </div>
      <div className="col-start-2 font-bold whitespace-nowrap sm:col-start-auto">
        {money(line.cost.totalAmount, locale)}
      </div>
    </article>
  );
}

export function ShopifyCartView() {
  const t = useT();
  const locale = useLocale();
  const cart = useShopifyCart((state) => state.data);
  const errors = useShopifyCart((state) => state.errors);
  const pendingLines = useShopifyCart((state) => state.pending.lines);
  const lines = cart.lines.nodes;
  const discountCodes = (cart.discountCodes ?? [])
    .filter(({ applicable }) => applicable)
    .map(({ code }) => code);
  const errorMessages = [
    ...errors.cart.userErrors.map(({ message }) => message),
    ...errors.cart.warnings.map(({ message }) => message),
    ...errors.network.map(({ message }) => message),
    ...Array.from(errors.lines.values()).flatMap((group) => [
      ...group.userErrors.map(({ message }) => message),
      ...group.warnings.map(({ message }) => message),
    ]),
  ];

  return (
    <div className="mx-auto w-full max-w-page px-page-gutter pt-26.25 pb-section-block-bottom">
      <p aria-live="polite" className="sr-only" role="status">
        {errorMessages.join(" ")}
      </p>
      <p className={CART_EYEBROW}>{t("cart.eyebrow")}</p>
      <h1 className={CART_PAGE_HEADING}>
        {t(cart.totalQuantity === 1 ? "cart.headingOne" : "cart.headingOther", {
          count: cart.totalQuantity,
        })}
      </h1>

      {lines.length > 0 ? (
        <div className="grid grid-cols-1 gap-feature-gap py-section-block-compact md:grid-cols-cart">
          <section
            aria-label={t("cart.items")}
            className="border-border-subtle border-t"
          >
            {lines.map((line) => (
              <ShopifyCartLine
                key={line.id}
                line={line}
                pending={pendingLines.has(line.id)}
              />
            ))}
          </section>
          <aside
            aria-label={t("cart.summary")}
            className="self-start bg-signal p-7 text-ink"
          >
            <p className={CART_EYEBROW}>{t("cart.summary")}</p>
            <div className={CART_SUMMARY_ROW}>
              <span>{t("cart.subtotal")}</span>
              <strong>{money(cart.cost.subtotalAmount, locale)}</strong>
            </div>
            {discountCodes.length === 0 ? null : (
              <div className={CART_SUMMARY_ROW}>
                <span>{t("cart.discount")}</span>
                <strong className="wrap-anywhere">
                  {discountCodes.join(", ")}
                </strong>
              </div>
            )}
            <div className={CART_SUMMARY_ROW}>
              <span>{t("cart.delivery")}</span>
              <span>{t("cart.deliveryNote")}</span>
            </div>
            <div className={CART_SUMMARY_TOTAL}>
              <span>{t("cart.total")}</span>
              <strong>{money(cart.cost.totalAmount, locale)}</strong>
            </div>
            {cart.checkoutUrl === null || cart.checkoutUrl === undefined ? (
              <p aria-disabled className={CART_DISABLED_CTA}>
                {t("cart.checkoutUnavailable")}
              </p>
            ) : (
              <a
                className={cn(CART_PRIMARY_CTA, "w-full")}
                href={cart.checkoutUrl}
                rel="external nofollow"
              >
                {t("cart.checkoutSecure")}
              </a>
            )}
            <p className={CART_SUMMARY_NOTE}>{t("cart.handoffNote")}</p>
            {errorMessages.length === 0 ? null : (
              <div className={CART_SUMMARY_NOTE} role="alert">
                {errorMessages.map((message) => (
                  <p key={message}>{message}</p>
                ))}
              </div>
            )}
          </aside>
        </div>
      ) : (
        <div className={CART_EMPTY_STATE}>
          <div className="max-w-form">
            <h2 className={CART_EMPTY_HEADING}>{t("cart.emptyHeading")}</h2>
            <p className="text-text-muted">{t("cart.emptyCopy")}</p>
            <Link className={CART_PRIMARY_CTA} href="/shop">
              {t("cart.emptyCta")}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
