import { IMAGES_PLACEHOLDERS } from "@weaverse/hydrogen/next";

import type { StorefrontImage } from "@/lib/storefront/types";

/**
 * Normalizes an image coming from a Builder image input.
 *
 * Builder stores `{ url, altText, width, height }`; the theme renders
 * `StorefrontImage` (`{ src, alt, width, height }`). Without this the shapes
 * look compatible and are not: reading `.src` off a Builder image yields
 * `undefined`, which `next/image` throws on.
 *
 * Returns `null` for anything unusable — an unset input, a cleared one, or a
 * value with no URL — so a section can decide to render without the image
 * instead of crashing. A merchant can clear any field in Studio, so "absent"
 * is an ordinary state, not an error.
 */
export function weaverseImage(value: unknown): StorefrontImage | null {
  if (value === null || typeof value !== "object") {
    return null;
  }

  const image = value as Record<string, unknown>;

  /* Already a StorefrontImage: the route supplied it on the static path. */
  if (typeof image.src === "string" && image.src.length > 0) {
    return {
      src: image.src,
      alt: typeof image.alt === "string" ? image.alt : "",
      width: typeof image.width === "number" ? image.width : 0,
      height: typeof image.height === "number" ? image.height : 0,
    };
  }

  if (typeof image.url !== "string" || image.url.length === 0) {
    return null;
  }

  /* `next/image` needs real intrinsic dimensions; Builder may omit them. */
  const width = typeof image.width === "number" ? image.width : 0;
  const height = typeof image.height === "number" ? image.height : 0;
  if (width <= 0 || height <= 0) {
    return null;
  }

  return {
    src: image.url,
    alt: typeof image.altText === "string" ? image.altText : "",
    width,
    height,
  };
}

/** A key of Weaverse's own placeholder art. */
export type PlaceholderImageName = keyof typeof IMAGES_PLACEHOLDERS;

/* Every placeholder file names its intrinsic size, e.g. `…-1800x900.svg`. */
const PLACEHOLDER_SIZE = /-(\d+)x(\d+)\.svg$/;

/**
 * One of Weaverse's placeholder images, in the shape Builder stores.
 *
 * Presets use it so a freshly added section carries placeholder art only,
 * never an image of this theme's own or a store's. The size is read off the
 * file name, so `weaverseImage` accepts the value like any Builder image.
 */
export function placeholderImage(name: PlaceholderImageName): {
  url: string;
  altText: string;
  width: number;
  height: number;
} {
  const url = IMAGES_PLACEHOLDERS[name];
  const size = PLACEHOLDER_SIZE.exec(url);
  return {
    url,
    altText: "",
    width: Number(size?.[1] ?? 1024),
    height: Number(size?.[2] ?? 1024),
  };
}

/**
 * Resolves a Builder image input, or the named placeholder when it is unset.
 *
 * An image a merchant has not picked (or has cleared) renders Weaverse's
 * placeholder art in its slot, so the section keeps its layout and never
 * borrows an image from somewhere else.
 */
export function weaverseImageOrPlaceholder(
  value: unknown,
  name: PlaceholderImageName,
): StorefrontImage {
  const image = weaverseImage(value);
  if (image !== null) {
    return image;
  }
  const placeholder = placeholderImage(name);
  return {
    src: placeholder.url,
    alt: placeholder.altText,
    width: placeholder.width,
    height: placeholder.height,
  };
}
