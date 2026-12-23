"use client";

import { cva } from "class-variance-authority";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Link } from "@/components/link";
import { subscribeToCartAdd } from "@/lib/cart/mini-cart-signal";
import {
  cartLineOptions,
  formatShopifyMoney,
  useShopifyCart,
} from "@/lib/cart/shopify-cart-react";
import { useLocale } from "@/lib/i18n/locale-context";
import { useT } from "@/lib/i18n/t";
import { productPath } from "@/lib/routes/route-templates";
import { PRODUCT_PLACEHOLDER_IMAGE } from "@/lib/storefront/image-source";

/** Long enough to read, short enough not to sit over the page. */
const AUTO_DISMISS_MS = 8000;
const miniCartAction = cva(
  "inline-flex min-h-touch w-full items-center justify-center gap-2.5 border px-5.5 py-3 text-caption font-ui-strong text-ink tracking-button uppercase shadow-button active:translate-1 active:shadow-none focus-visible:outline-ink focus-visible:outline-3 focus-visible:outline-offset-4 motion-reduce:active:translate-none",
  {
    variants: {
      intent: {
        cart: "border-ink",
        checkout: "border-signal bg-signal",
      },
    },
  },
);

interface MiniCartImage {
  src: string;
  alt: string;
  width: number;
  height: number;
}

interface MiniCartLine {
  title: string;
  href: string;
  image: MiniCartImage | null;
  options: string;
  quantity: number;
}

interface MiniCartPresentation {
  variantId: string;
  eventId: number;
}

interface MiniCartBodyProps {
  checkoutUrl: string | null;
  line: MiniCartLine | null;
  subtotalLabel: string;
}

function MiniCartBody({ checkoutUrl, line, subtotalLabel }: MiniCartBodyProps) {
  const t = useT();
  return (
    <>
      {line === null ? (
        <p className="mt-1 mb-0 text-caption text-text-muted">
          {t("cart.updated")}
        </p>
      ) : (
        <article className="grid grid-cols-[64px_minmax(0,1fr)] items-start gap-3">
          {line.image === null ? null : (
            <Image
              alt={line.image.alt}
              height={line.image.height}
              className="aspect-4/5 object-cover"
              sizes="64px"
              src={line.image.src}
              width={line.image.width}
            />
          )}
          <div>
            <Link
              className="font-heading text-copy font-title tracking-mini-cart-title"
              href={line.href}
            >
              {line.title}
            </Link>
            {line.options.length === 0 ? null : (
              <p className="mt-1 mb-0 text-caption text-text-muted">
                {line.options}
              </p>
            )}
            <p className="mt-1 mb-0 text-caption text-text-muted">
              {t("cart.quantityShort", { quantity: line.quantity })}
            </p>
          </div>
        </article>
      )}
      <p className="m-0 flex items-baseline justify-between gap-3 border-border-subtle border-t pt-3 font-body text-caption tracking-link uppercase">
        <span>{t("cart.subtotal")}</span>
        <strong>{subtotalLabel}</strong>
      </p>
      <Link className={miniCartAction({ intent: "cart" })} href="/cart">
        {t("cart.viewCart")}
      </Link>
      {checkoutUrl === null ? null : (
        <a
          className={miniCartAction({ intent: "checkout" })}
          href={checkoutUrl}
          rel="external nofollow"
        >
          {t("cart.checkout")}
        </a>
      )}
    </>
  );
}

/** The server-owned cart, read only — never a second cart. */
function ShopifyMiniCartBody({ variantId }: { variantId: string }) {
  const t = useT();
  const locale = useLocale();
  const cart = useShopifyCart((state) => state.data);
  const node =
    cart.lines.nodes.find((entry) => entry.merchandise?.id === variantId) ??
    null;
  const merchandise = node?.merchandise;
  const image = merchandise?.image;
  const handle = merchandise?.product.handle;
  const title = merchandise?.product.title ?? t("cart.fallbackTitle");

  return (
    <MiniCartBody
      checkoutUrl={cart.checkoutUrl ?? null}
      line={
        node === null
          ? null
          : {
              title,
              href: handle === undefined ? "/cart" : productPath(handle),
              /* Shopify falls back to the product image, so none at all
               * means an image-less product: show the placeholder. */
              image:
                image === null || image === undefined
                  ? { ...PRODUCT_PLACEHOLDER_IMAGE, alt: title }
                  : {
                      src: image.url,
                      alt: image.altText ?? title,
                      width: image.width ?? 64,
                      height: image.height ?? 80,
                    },
              options: cartLineOptions(merchandise?.selectedOptions),
              quantity: node.quantity,
            }
      }
      subtotalLabel={formatShopifyMoney(cart.cost.subtotalAmount, locale)}
    />
  );
}

/**
 * Compact top-right cart preview shown after an explicit add to cart.
 *
 * It reads whichever cart the storefront actually owns and never mutates it,
 * so exact cart identity and line merging stay with the cart itself. It also
 * never calls `focus()`: success is announced through a live region and the
 * panel dismisses on Escape, on an outside pointer, or on its own timer —
 * unless the visitor's focus is already inside it.
 */
export function MiniCart() {
  const t = useT();
  const [presentation, setPresentation] = useState<MiniCartPresentation | null>(
    null,
  );
  /* 0 is silent; 1 and 2 alternate so a repeat add is announced again. */
  const [announcement, setAnnouncement] = useState<0 | 1 | 2>(0);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(
    () =>
      subscribeToCartAdd((variantId) => {
        setPresentation((current) => ({
          variantId,
          eventId: (current?.eventId ?? 0) + 1,
        }));
        setAnnouncement((current) => (current === 1 ? 2 : 1));
      }),
    [],
  );

  useEffect(() => {
    if (presentation === null) {
      return;
    }

    const root = rootRef.current;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function close() {
      setPresentation(null);
      setAnnouncement(0);
    }

    function scheduleDismiss() {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        /* Auto-dismiss must never pull focus out from under the visitor. */
        if (root?.contains(document.activeElement) === true) {
          scheduleDismiss();
          return;
        }
        close();
      }, AUTO_DISMISS_MS);
    }

    function handlePointerDown(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !rootRef.current?.contains(event.target)
      ) {
        close();
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        close();
      }
    }

    function handleFocusOut(event: FocusEvent) {
      if (
        event.relatedTarget instanceof Node &&
        root?.contains(event.relatedTarget) === true
      ) {
        return;
      }
      scheduleDismiss();
    }

    scheduleDismiss();
    root?.addEventListener("focusout", handleFocusOut);
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      root?.removeEventListener("focusout", handleFocusOut);
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [presentation]);

  return (
    <div ref={rootRef} className="contents" data-mini-cart-mount>
      {presentation === null ? null : (
        <div
          aria-label={t("cart.previewLabel")}
          className="absolute top-[calc(100%+12px)] right-0 z-130 grid w-[min(340px,calc(100vw-28px))] gap-3 border border-ink bg-canvas p-4.5 text-start text-ink shadow-mini-cart"
          role="dialog"
        >
          <p className="m-0 flex items-center gap-2 font-body text-ui font-ui-strong tracking-label uppercase">
            <Icon name="check-circle" size={16} />
            {t("cart.added")}
          </p>
          <button
            className="absolute top-2.5 right-2.5 inline-grid size-8 place-items-center border-0 bg-transparent text-inherit"
            type="button"
            aria-label={t("cart.closePreview")}
            onClick={() => {
              setPresentation(null);
              setAnnouncement(0);
            }}
          >
            <Icon name="x" size={16} />
          </button>
          <ShopifyMiniCartBody variantId={presentation.variantId} />
        </div>
      )}
      <p aria-live="polite" className="sr-only" role="status">
        {announcement === 0
          ? ""
          : t(
              announcement === 1
                ? "cart.addedAnnouncement"
                : "cart.addedAgainAnnouncement",
            )}
      </p>
    </div>
  );
}
