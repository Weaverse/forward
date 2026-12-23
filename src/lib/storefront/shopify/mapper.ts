/**
 * Storefront API -> normalized `Product` mapping.
 *
 * Every field is re-validated at runtime. The adapter has no fixture fallback,
 * so an unexpected shape must fail loudly here rather than degrade into
 * plausible-looking output.
 *
 * Every field comes from the store. Category is `productType`, activities are
 * the product's tags, the subtitle is its first `forward.highlights` entry,
 * colorway ids are derived from the published Color values, and swatch colours
 * are Shopify's own when the merchant set them. Nothing here consults a
 * theme-side table of approved products.
 *
 * A plain merchant product maps too. The `forward.*` editorial metafields are
 * optional (validated only when set), a product without a Color option gets
 * one implicit colorway, Shopify's `Title / Default Title` option is dropped,
 * media without a `colorway_media_map` comes from the product's own images,
 * an image without alt text takes the product title, and a product with no
 * images at all takes a local placeholder. Variant ids and
 * prices stay strictly validated: the cart depends on them.
 */

import {
  isShopifyProductImageUrl,
  PRODUCT_PLACEHOLDER_IMAGE,
} from "../image-source";
import type {
  CollectionProductsPage,
  ColorwayImages,
  Money,
  Product,
  ProductSearchPage,
  ProductColorway,
  ProductOption,
  ProductVariant,
  SpecRow,
  StorefrontFilter,
  StorefrontFilterType,
  StorefrontImage,
} from "../types";
import type { CatalogQueryResult } from "./client";
import { ShopifyCatalogError } from "./errors";

/** Shopify option that becomes colorways instead of a normalized option. */
const COLOR_OPTION_NAME = "Color";

/** The one colorway of a product that has no Color option. */
const DEFAULT_COLORWAY_ID = "default";

/** Shopify's marker option for a product with a single default variant. */
const DEFAULT_OPTION_NAME = "Title";
const DEFAULT_OPTION_VALUE = "Default Title";

/** How many same-type products a PDP offers as related. */
const RELATED_PRODUCT_LIMIT = 4;

/**
 * The tag Forward's demo seeding used to mark its products. It no longer
 * decides which products are listed, but stays hidden so it never becomes a
 * card badge.
 */
const SEED_MARKER_TAG = "forward";

/**
 * Tags the storefront never shows a shopper: the seed marker and any
 * `namespace:value` bookkeeping tag a seeding or ops tool wrote.
 */
function isInfrastructureTag(tag: string): boolean {
  return tag === SEED_MARKER_TAG || tag.includes(":");
}

/**
 * A colorway id derived from the Color value the store actually publishes.
 *
 * It is a URL segment (`?colorway=`), so it has to be stable and readable
 * without a theme-side table deciding what each label is "really" called.
 */
function colorwayId(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "default";
}

/** The normalized model is USD-only. */
const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;

/**
 * Colorway media roles, in the exact order the metafield lists media IDs.
 * `product.media.nodes` order is never treated as role or colorway order.
 */
const COLORWAY_MEDIA_ROLES = [
  "primary",
  "alternate",
  "detail",
  "context",
] as const;

const MEDIA_IDS_PER_COLORWAY = COLORWAY_MEDIA_ROLES.length;

/** Storefront types the five optional `forward` metafields must have when set. */
const METAFIELD_TYPES = {
  highlights: "list.single_line_text_field",
  materials: "multi_line_text_field",
  fieldSpecs: "json",
  care: "rich_text_field",
  colorwayMediaMap: "json",
} as const;

/** Trailing unit tokens rendered as a suffix in humanized spec labels. */
const SPEC_UNIT_LABELS: Readonly<Record<string, string>> = {
  mm: "mm",
  cm: "cm",
  m: "m",
  g: "g",
  kg: "kg",
  liters: "L",
  litres: "L",
  l: "L",
};

function fail(message: string): never {
  throw new ShopifyCatalogError(message);
}

function asRecord(value: unknown, context: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(`${context} is not an object.`);
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown, context: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    fail(`${context} is not an array.`);
  }
  return value;
}

function asText(value: unknown, context: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    fail(`${context} is missing or empty.`);
  }
  return value;
}

/** A string Shopify always returns, which may legitimately be empty. */
function asString(value: unknown, context: string): string {
  if (typeof value !== "string") {
    fail(`${context} is not a string.`);
  }
  return value;
}

function asPositiveInteger(value: unknown, context: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    fail(`${context} is not a positive integer.`);
  }
  return value;
}

function parseJsonValue(raw: string, context: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return fail(`${context} is not valid JSON.`);
  }
}

/**
 * Reads an optional metafield node. An unset metafield is `null`; a set one
 * must have the exact Storefront type and a value.
 */
function readMetafieldValue(
  node: unknown,
  expectedType: string,
  context: string,
): string | null {
  if (node === null || node === undefined) return null;
  const record = asRecord(node, context);
  if (record.type !== expectedType) {
    fail(`${context} must be a "${expectedType}" metafield.`);
  }
  return asText(record.value, `${context} value`);
}

/* -------------------------------------------------------------------------- */
/* Money                                                                      */
/* -------------------------------------------------------------------------- */

function mapMoney(value: unknown, context: string): Money {
  const record = asRecord(value, context);
  const currencyCode = record.currencyCode;
  if (
    typeof currencyCode !== "string" ||
    !CURRENCY_CODE_PATTERN.test(currencyCode)
  ) {
    fail(`${context} currency is not an ISO 4217 code.`);
  }
  const raw = record.amount;
  if (typeof raw !== "string" && typeof raw !== "number") {
    fail(`${context} amount is missing.`);
  }
  if (typeof raw === "string" && raw.trim().length === 0) {
    fail(`${context} amount is empty.`);
  }
  const amount = typeof raw === "number" ? raw : Number(raw.trim());
  if (!Number.isFinite(amount) || amount < 0) {
    fail(`${context} amount is not a finite non-negative number.`);
  }
  return { amount, currencyCode };
}

/**
 * Compare-at money is optional in Shopify and stays optional here. An absent
 * value maps to `null`; a present one is validated exactly like a price so a
 * drifted or malformed amount can never be rendered as a discount.
 */
function mapNullableMoney(value: unknown, context: string): Money | null {
  if (value === null || value === undefined) return null;
  return mapMoney(value, context);
}

/* -------------------------------------------------------------------------- */
/* Options and colorways                                                      */
/* -------------------------------------------------------------------------- */

interface MappedOptions {
  /** Exact Shopify `Color` labels in Shopify order, `null` without Color. */
  colorLabels: readonly string[] | null;
  /** Every non-Color option, in Shopify order. */
  options: readonly ProductOption[];
  /** Every option name a variant selects, Color included, in Shopify order. */
  optionNames: readonly string[];
  /** Options dropped from the model (`Title / Default Title`). */
  hiddenOptionNames: ReadonlySet<string>;
  /** Native Shopify swatch colour per Color label, `null` when unset. */
  swatches: ReadonlyMap<string, string | null>;
}

function mapOptions(value: unknown, handle: string): MappedOptions {
  const nodes = asArray(value, `${handle} options`);
  if (nodes.length === 0) {
    fail(`${handle} has no product options.`);
  }

  let colorLabels: readonly string[] | null = null;
  const options: ProductOption[] = [];
  const optionNames: string[] = [];
  const hiddenOptionNames = new Set<string>();
  const swatches = new Map<string, string | null>();

  for (const [index, node] of nodes.entries()) {
    const context = `${handle} option ${index}`;
    const record = asRecord(node, context);
    const name = asText(record.name, `${context} name`);
    const valueRecords = asArray(
      record.optionValues,
      `${context} optionValues`,
    ).map((entry, valueIndex) =>
      asRecord(entry, `${context} value ${valueIndex}`),
    );
    const values = valueRecords.map((entry, valueIndex) =>
      asText(entry.name, `${context} value ${valueIndex} name`),
    );
    if (values.length === 0) {
      fail(`${context} has no values.`);
    }
    if (new Set(values).size !== values.length) {
      fail(`${context} has duplicate values.`);
    }

    /* A single-variant product: there is nothing for a shopper to choose. */
    if (
      name === DEFAULT_OPTION_NAME &&
      values.length === 1 &&
      values[0] === DEFAULT_OPTION_VALUE
    ) {
      hiddenOptionNames.add(name);
      continue;
    }
    optionNames.push(name);

    if (name === COLOR_OPTION_NAME) {
      if (colorLabels !== null) {
        fail(`${handle} has more than one ${COLOR_OPTION_NAME} option.`);
      }
      colorLabels = values;
      /* Shopify's own swatch when the merchant set one. Most stores have
       * none, and the selector falls back to the colorway image. */
      for (const [valueIndex, entry] of valueRecords.entries()) {
        const swatch = entry.swatch;
        const color =
          swatch === null || swatch === undefined
            ? null
            : asRecord(swatch, `${context} value ${valueIndex} swatch`).color;
        swatches.set(
          values[valueIndex] as string,
          typeof color === "string" && color.length > 0 ? color : null,
        );
      }
      continue;
    }
    options.push({ name, values });
  }

  return { colorLabels, options, optionNames, hiddenOptionNames, swatches };
}

/* -------------------------------------------------------------------------- */
/* Media                                                                      */
/* -------------------------------------------------------------------------- */

/** One Storefront `Image`; without alt text it takes `fallbackAlt`. */
function mapImage(
  value: unknown,
  fallbackAlt: string,
  context: string,
): StorefrontImage {
  const image = asRecord(value, context);
  const src = asText(image.url, `${context} url`);
  if (!isShopifyProductImageUrl(src)) {
    fail(`${context} url is not a Shopify CDN media URL.`);
  }
  const width = asPositiveInteger(image.width, `${context} width`);
  const height = asPositiveInteger(image.height, `${context} height`);
  const alt =
    typeof image.altText === "string" && image.altText.trim().length > 0
      ? image.altText
      : fallbackAlt;
  return { src, alt, width, height };
}

function mapMediaImages(
  value: unknown,
  handle: string,
  title: string,
): ReadonlyMap<string, StorefrontImage> {
  const connection = asRecord(value, `${handle} media`);
  const pageInfo = asRecord(connection.pageInfo, `${handle} media pageInfo`);
  if (pageInfo.hasNextPage === true) {
    fail(`${handle} has more media than the configured bound allows.`);
  }

  const nodes = asArray(connection.nodes, `${handle} media nodes`);
  const images = new Map<string, StorefrontImage>();

  for (const [index, node] of nodes.entries()) {
    const context = `${handle} media node ${index}`;
    const record = asRecord(node, context);
    if (record.__typename !== "MediaImage") {
      // Non-image media is allowed to exist; it simply cannot back a role.
      continue;
    }
    const id = asText(record.id, `${context} id`);
    if (images.has(id)) {
      fail(`${handle} returned duplicate media id ${id}.`);
    }
    /* Image alt, then the media alt, then the product title. */
    const fallbackAlt =
      typeof record.alt === "string" && record.alt.trim().length > 0
        ? record.alt
        : title;
    images.set(id, mapImage(record.image, fallbackAlt, `${context} image`));
  }

  return images;
}

function parseColorwayMediaMap(
  raw: string,
  handle: string,
): ReadonlyMap<string, readonly string[]> {
  const context = `${handle} forward.colorway_media_map`;
  const parsed = asRecord(parseJsonValue(raw, context), context);
  const entries = new Map<string, readonly string[]>();

  for (const [label, value] of Object.entries(parsed)) {
    const ids = asArray(value, `${context} entry "${label}"`).map(
      (entry, index) =>
        asText(entry, `${context} entry "${label}" id ${index}`),
    );
    if (ids.length !== MEDIA_IDS_PER_COLORWAY) {
      fail(
        `${context} entry "${label}" must list exactly ${MEDIA_IDS_PER_COLORWAY} media ids.`,
      );
    }
    entries.set(label, ids);
  }

  if (entries.size === 0) {
    fail(`${context} is empty.`);
  }
  return entries;
}

function buildColorwayImages(
  ids: readonly string[],
  images: ReadonlyMap<string, StorefrontImage>,
  usedIds: Set<string>,
  context: string,
): ColorwayImages {
  const resolved: Partial<
    Record<(typeof COLORWAY_MEDIA_ROLES)[number], StorefrontImage>
  > = {};

  for (const [index, role] of COLORWAY_MEDIA_ROLES.entries()) {
    const id = ids[index];
    if (id === undefined) {
      fail(`${context} is missing the ${role} media id.`);
    }
    if (usedIds.has(id)) {
      fail(`${context} reuses media id ${id}.`);
    }
    const image = images.get(id);
    if (image === undefined) {
      fail(`${context} references unknown or non-image media id ${id}.`);
    }
    usedIds.add(id);
    resolved[role] = image;
  }

  const { primary, alternate, detail, context: contextImage } = resolved;
  if (
    primary === undefined ||
    alternate === undefined ||
    detail === undefined ||
    contextImage === undefined
  ) {
    fail(`${context} did not resolve all four media roles.`);
  }
  return { primary, alternate, detail, context: contextImage };
}

function mapColorways(
  colorLabels: readonly string[],
  mediaMap: ReadonlyMap<string, readonly string[]>,
  images: ReadonlyMap<string, StorefrontImage>,
  handle: string,
  swatches: ReadonlyMap<string, string | null>,
): readonly ProductColorway[] {
  const seenIds = new Set<string>();
  for (const label of colorLabels) {
    const id = colorwayId(label);
    if (seenIds.has(id)) {
      fail(`${handle} has two ${COLOR_OPTION_NAME} values with the same id.`);
    }
    seenIds.add(id);
  }

  /* The media map may be keyed by Color label or by the derived id; a store
   * writes whichever reads better in the metafield editor. */
  const covers = (key: (label: string) => string) =>
    mediaMap.size === colorLabels.length &&
    colorLabels.every((label) => mediaMap.has(key(label)));
  const usesDisplayLabels = covers((label) => label);
  const usesColorwayIds = covers(colorwayId);
  if (!usesDisplayLabels && !usesColorwayIds) {
    fail(
      `${handle} forward.colorway_media_map must cover every ${COLOR_OPTION_NAME} value, keyed by display value or by colorway id.`,
    );
  }

  const usedMediaIds = new Set<string>();
  const colorways = colorLabels.map((label) => {
    const id = colorwayId(label);
    const ids = mediaMap.get(usesDisplayLabels ? label : id);
    if (ids === undefined) {
      fail(`${handle} forward.colorway_media_map is missing key "${label}".`);
    }
    return {
      id,
      name: label,
      /* Null unless the merchant set a native swatch; the selector then
       * falls back to this colorway's own image. */
      swatchColor: swatches.get(label) ?? null,
      images: buildColorwayImages(
        ids,
        images,
        usedMediaIds,
        `${handle} colorway "${label}"`,
      ),
    };
  });

  /* Media the map never claimed means the product ships images no colorway
   * shows, which is a broken map rather than a store with extra photos. */
  if (usedMediaIds.size !== images.size) {
    fail(`${handle} has unreferenced MediaImage nodes.`);
  }

  return colorways;
}

/**
 * The four roles from the product's own images when there is no media map:
 * the colorway's variant image leads, then the product's images in Shopify
 * order. Fewer than four repeat; the gallery shows each image once. A product
 * with no images at all gets the local placeholder, so one unfinished product
 * never fails a listing page.
 */
function fallbackColorwayImages(
  lead: StorefrontImage | undefined,
  images: ReadonlyMap<string, StorefrontImage>,
  title: string,
): ColorwayImages {
  const ordered = [
    ...(lead === undefined ? [] : [lead]),
    ...[...images.values()].filter((image) => image.src !== lead?.src),
  ];
  const at = (index: number) => ordered[index % ordered.length];
  const primary = at(0) ?? { ...PRODUCT_PLACEHOLDER_IMAGE, alt: title };
  return {
    primary,
    alternate: at(1) ?? primary,
    detail: at(2) ?? primary,
    context: at(3) ?? primary,
  };
}

/* -------------------------------------------------------------------------- */
/* Editorial metafields                                                       */
/* -------------------------------------------------------------------------- */

function splitParagraphs(text: string): readonly string[] {
  return text
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

const DESCRIPTION_HTML_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: " ",
  quot: '"',
};

/**
 * Shopify's plain `description` concatenates adjacent HTML paragraphs without
 * whitespace. Convert `descriptionHtml` to text ourselves so `</p><p>` remains
 * a paragraph boundary, while never rendering or returning untrusted markup.
 */
function descriptionHtmlParagraphs(html: string): readonly string[] {
  const withoutExecutableBlocks = html.replace(
    /<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,
    " ",
  );
  const textWithBoundaries = withoutExecutableBlocks
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/(?:p|div|li|blockquote|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(
      /&(#(?:x[0-9a-f]+|\d+)|amp|apos|gt|lt|nbsp|quot);/gi,
      (match, entity: string) => {
        if (entity.startsWith("#")) {
          const hexadecimal = entity[1]?.toLowerCase() === "x";
          const digits = entity.slice(hexadecimal ? 2 : 1);
          const codePoint = Number.parseInt(digits, hexadecimal ? 16 : 10);
          if (
            Number.isSafeInteger(codePoint) &&
            codePoint > 0 &&
            codePoint <= 0x10ffff
          ) {
            return String.fromCodePoint(codePoint);
          }
          return match;
        }
        return DESCRIPTION_HTML_ENTITIES[entity.toLowerCase()] ?? match;
      },
    );
  return splitParagraphs(textWithBoundaries).map((paragraph) =>
    paragraph.replace(/\s+/g, " ").trim(),
  );
}

/** Validates `forward.highlights` even though no approved surface renders it. */
function validateHighlights(raw: string, handle: string): readonly string[] {
  const context = `${handle} forward.highlights`;
  const parsed = asArray(parseJsonValue(raw, context), context);
  if (parsed.length === 0) {
    fail(`${context} is empty.`);
  }
  return parsed.map((entry, index) =>
    asText(entry, `${context} item ${index}`),
  );
}

function humanizeSpecKey(key: string): string {
  const words = key
    .split(/[_\s]+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
  if (words.length === 0) {
    return key;
  }
  const lastWord = words[words.length - 1]?.toLowerCase();
  /* Own-key lookup only, so a spec key ending in e.g. "constructor" cannot
     resolve a prototype member as a unit label. */
  const unit =
    lastWord !== undefined && Object.hasOwn(SPEC_UNIT_LABELS, lastWord)
      ? SPEC_UNIT_LABELS[lastWord]
      : undefined;
  const labelWords = unit === undefined ? words : words.slice(0, -1);
  if (labelWords.length === 0) {
    return key;
  }
  const sentence = labelWords.join(" ").toLowerCase();
  const label = sentence.charAt(0).toUpperCase() + sentence.slice(1);
  return unit === undefined ? label : `${label} (${unit})`;
}

function specScalarToText(value: unknown, context: string): string {
  if (typeof value === "string") {
    return asText(value, context);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      fail(`${context} is not a finite number.`);
    }
    return String(value);
  }
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  return fail(`${context} is not a supported field-spec value.`);
}

function specValueToText(
  value: unknown,
  context: string,
  objectDepth = 0,
): string {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return fail(`${context} is an empty list.`);
    }
    return value
      .map((entry, index) =>
        specScalarToText(entry, `${context} item ${index}`),
      )
      .join(", ");
  }
  if (typeof value === "object" && value !== null) {
    if (objectDepth >= 1) {
      return fail(`${context} is nested more than one object level.`);
    }
    const record = asRecord(value, context);
    const entries = Object.entries(record);
    if (entries.length === 0) {
      return fail(`${context} is an empty object.`);
    }
    return entries
      .map(
        ([key, entry]) =>
          `${humanizeSpecKey(key)}: ${specValueToText(
            entry,
            `${context} "${key}"`,
            objectDepth + 1,
          )}`,
      )
      .join("; ");
  }
  return specScalarToText(value, context);
}

function mapFieldSpecs(raw: string, handle: string): readonly SpecRow[] {
  const context = `${handle} forward.field_specs`;
  const parsed = asRecord(parseJsonValue(raw, context), context);
  const rows: SpecRow[] = [];

  for (const [key, value] of Object.entries(parsed)) {
    const rowContext = `${context} "${key}"`;
    const text = specValueToText(value, rowContext);
    if (text.trim().length === 0) {
      fail(`${rowContext} is empty.`);
    }
    rows.push({ label: humanizeSpecKey(key), value: text });
  }

  if (rows.length === 0) {
    fail(`${context} has no rows.`);
  }
  return rows;
}

const RICH_TEXT_BLOCK_TYPES = new Set(["paragraph", "heading", "list"]);
const RICH_TEXT_INLINE_TYPES = new Set(["text", "link", "list-item"]);

function richTextToPlainText(node: unknown, context: string): string {
  const record = asRecord(node, context);
  const type = asText(record.type, `${context} type`);

  if (type === "text") {
    const value = record.value;
    if (typeof value !== "string") {
      fail(`${context} text node has no value.`);
    }
    return value;
  }

  if (
    !RICH_TEXT_BLOCK_TYPES.has(type) &&
    !RICH_TEXT_INLINE_TYPES.has(type) &&
    type !== "root"
  ) {
    fail(`${context} has unsupported rich-text node type "${type}".`);
  }

  const children = asArray(record.children, `${context} children`);
  const separator = type === "list" ? "\n" : "";
  return children
    .map((child, index) =>
      richTextToPlainText(child, `${context} child ${index}`),
    )
    .join(separator);
}

function mapCare(raw: string, handle: string): readonly string[] {
  const context = `${handle} forward.care`;
  const root = asRecord(parseJsonValue(raw, context), context);
  if (root.type !== "root") {
    fail(`${context} is not a rich-text root node.`);
  }
  const blocks = asArray(root.children, `${context} children`);
  const lines = blocks
    .flatMap((block, index) =>
      splitParagraphs(
        richTextToPlainText(block, `${context} block ${index}`).trim(),
      ),
    )
    .filter((line) => line.length > 0);
  if (lines.length === 0) {
    fail(`${context} has no readable text.`);
  }
  return lines;
}

/* -------------------------------------------------------------------------- */
/* Variants                                                                   */
/* -------------------------------------------------------------------------- */

interface MappedVariants {
  price: Money;
  variants: readonly ProductVariant[];
  /** The first raw variant image of each colorway, by colorway id. */
  variantImages: ReadonlyMap<string, unknown>;
}

function mapVariants(
  value: unknown,
  handle: string,
  { colorLabels, options, optionNames, hiddenOptionNames }: MappedOptions,
): MappedVariants {
  const connection = asRecord(value, `${handle} variants`);
  const pageInfo = asRecord(connection.pageInfo, `${handle} variants pageInfo`);
  if (pageInfo.hasNextPage === true) {
    fail(`${handle} has more variants than the configured bound allows.`);
  }

  const nodes = asArray(connection.nodes, `${handle} variant nodes`);
  if (nodes.length === 0) {
    fail(`${handle} has no variants.`);
  }

  const merchandiseIds = new Set<string>();
  const selections = new Set<string>();
  const variants: ProductVariant[] = [];
  const variantImages = new Map<string, unknown>();
  let minimum: Money | undefined;

  for (const [index, node] of nodes.entries()) {
    const context = `${handle} variant ${index}`;
    const record = asRecord(node, context);
    const id = asText(record.id, `${context} id`);
    if (!id.startsWith("gid://shopify/ProductVariant/")) {
      fail(`${context} id is not a Shopify ProductVariant GID.`);
    }
    if (merchandiseIds.has(id)) {
      fail(`${handle} has a duplicate merchandise id.`);
    }
    merchandiseIds.add(id);

    if (typeof record.availableForSale !== "boolean") {
      fail(`${context} availability is missing.`);
    }

    const selectedOptionRecords = asArray(
      record.selectedOptions,
      `${context} selectedOptions`,
    )
      .map((entry, optionIndex) => {
        const option = asRecord(
          entry,
          `${context} selectedOption ${optionIndex}`,
        );
        return {
          name: asText(
            option.name,
            `${context} selectedOption ${optionIndex} name`,
          ),
          value: asText(
            option.value,
            `${context} selectedOption ${optionIndex} value`,
          ),
        };
      })
      .filter(({ name }) => !hiddenOptionNames.has(name));

    if (
      selectedOptionRecords.length !== optionNames.length ||
      selectedOptionRecords.some(
        (option, optionIndex) => option.name !== optionNames[optionIndex],
      )
    ) {
      fail(
        `${context} selectedOptions do not match Shopify product option order.`,
      );
    }

    const color = selectedOptionRecords.find(
      ({ name }) => name === COLOR_OPTION_NAME,
    );
    if (
      colorLabels !== null &&
      (color === undefined || !colorLabels.includes(color.value))
    ) {
      fail(`${context} references an unknown ${COLOR_OPTION_NAME} value.`);
    }
    const variantColorwayId =
      color === undefined ? DEFAULT_COLORWAY_ID : colorwayId(color.value);
    const selectedOptions = selectedOptionRecords.filter(
      ({ name }) => name !== COLOR_OPTION_NAME,
    );
    for (const [optionIndex, selected] of selectedOptions.entries()) {
      const option = options[optionIndex];
      if (option === undefined || !option.values.includes(selected.value)) {
        fail(`${context} references an unknown ${selected.name} value.`);
      }
    }

    const selectionKey = [
      variantColorwayId,
      ...selectedOptions.map(({ name, value }) => `${name}:${value}`),
    ].join("\u001f");
    if (selections.has(selectionKey)) {
      fail(`${handle} has duplicate variant option selections.`);
    }
    selections.add(selectionKey);

    const price = mapMoney(record.price, `${context} price`);
    /* A market prices a product in one currency; a mix is a broken response. */
    if (minimum !== undefined && price.currencyCode !== minimum.currencyCode) {
      fail(`${handle} prices its variants in more than one currency.`);
    }
    if (minimum === undefined || price.amount < minimum.amount) {
      minimum = price;
    }
    const compareAtPrice = mapNullableMoney(
      record.compareAtPrice,
      `${context} compareAtPrice`,
    );
    if (
      compareAtPrice !== null &&
      compareAtPrice.currencyCode !== price.currencyCode
    ) {
      fail(`${context} compareAtPrice is in a different currency.`);
    }
    if (
      record.image !== null &&
      record.image !== undefined &&
      !variantImages.has(variantColorwayId)
    ) {
      variantImages.set(variantColorwayId, record.image);
    }
    variants.push({
      id,
      colorwayId: variantColorwayId,
      selectedOptions,
      price,
      compareAtPrice,
      availableForSale: record.availableForSale,
    });
  }

  if (minimum === undefined) {
    fail(`${handle} has no usable variant price.`);
  }
  return { price: minimum, variants, variantImages };
}

/* -------------------------------------------------------------------------- */
/* Product                                                                    */
/* -------------------------------------------------------------------------- */

function mapProduct(node: unknown, index: number): Product {
  const record = asRecord(node, `catalog product ${index}`);
  const handle = asText(record.handle, `catalog product ${index} handle`);

  const tags = asArray(record.tags, `${handle} tags`).map((tag, tagIndex) =>
    asText(tag, `${handle} tag ${tagIndex}`),
  );
  const id = asText(record.id, `${handle} id`);
  if (!id.startsWith("gid://shopify/Product/")) {
    fail(`${handle} id is not a Shopify Product GID.`);
  }
  /* Both may be empty: a plain merchant product often has no type or copy. */
  const productType = asString(record.productType, `${handle} productType`);
  const title = asText(record.title, `${handle} title`);
  // Validate both Storefront fields. `descriptionHtml` preserves paragraph
  // boundaries that Shopify removes from the plain `description` string.
  asString(record.description, `${handle} description`);
  const descriptionParagraphs = descriptionHtmlParagraphs(
    asString(record.descriptionHtml, `${handle} descriptionHtml`),
  );

  const mappedOptions = mapOptions(record.options, handle);
  const { colorLabels, options, swatches } = mappedOptions;
  const { price, variants, variantImages } = mapVariants(
    record.variants,
    handle,
    mappedOptions,
  );

  const images = mapMediaImages(record.media, handle, title);
  const mediaMapValue = readMetafieldValue(
    record.colorwayMediaMap,
    METAFIELD_TYPES.colorwayMediaMap,
    `${handle} forward.colorway_media_map`,
  );
  /* A set media map must cover every colour; without one the product's own
   * images stand in, led by each colorway's variant image. */
  const colorways: readonly ProductColorway[] =
    colorLabels !== null && mediaMapValue !== null
      ? mapColorways(
          colorLabels,
          parseColorwayMediaMap(mediaMapValue, handle),
          images,
          handle,
          swatches,
        )
      : (colorLabels ?? [""]).map((label) => {
          const id =
            colorLabels === null ? DEFAULT_COLORWAY_ID : colorwayId(label);
          /* Mapped only here: with a media map, variant images are unused. */
          const lead = variantImages.get(id);
          return {
            id,
            name: label,
            swatchColor: swatches.get(label) ?? null,
            images: fallbackColorwayImages(
              lead === undefined
                ? undefined
                : mapImage(lead, title, `${handle} colorway "${label}" image`),
              images,
              title,
            ),
          };
        });
  if (new Set(colorways.map(({ id }) => id)).size !== colorways.length) {
    fail(`${handle} has two ${COLOR_OPTION_NAME} values with the same id.`);
  }

  const highlightsValue = readMetafieldValue(
    record.highlights,
    METAFIELD_TYPES.highlights,
    `${handle} forward.highlights`,
  );
  const highlights =
    highlightsValue === null ? [] : validateHighlights(highlightsValue, handle);
  const materialsValue = readMetafieldValue(
    record.materials,
    METAFIELD_TYPES.materials,
    `${handle} forward.materials`,
  );
  const materialParagraphs =
    materialsValue === null ? [] : splitParagraphs(materialsValue);
  const fieldSpecsValue = readMetafieldValue(
    record.fieldSpecs,
    METAFIELD_TYPES.fieldSpecs,
    `${handle} forward.field_specs`,
  );
  const specs =
    fieldSpecsValue === null ? [] : mapFieldSpecs(fieldSpecsValue, handle);
  const careValue = readMetafieldValue(
    record.care,
    METAFIELD_TYPES.care,
    `${handle} forward.care`,
  );
  const care = careValue === null ? [] : mapCare(careValue, handle);

  return {
    id,
    handle,
    title,
    /* The store's own lead highlight. There is no `subtitle` field in the
     * Storefront API and inventing a metafield for one every merchant would
     * have to fill is worse than using the line they already wrote. */
    subtitle: highlights[0] ?? "",
    category: productType,
    vendor:
      typeof record.vendor === "string"
        ? record.vendor
        : fail(`${handle} vendor is not a string.`),
    activities: tags.filter((tag) => !isInfrastructureTag(tag)),
    price,
    description: descriptionParagraphs.join(" "),
    detailParagraphs: [...descriptionParagraphs, ...materialParagraphs],
    specs,
    care,
    /* Repair is brand policy, identical for every product, so it is a theme
     * setting rather than a field each product would have to repeat. */
    repair: "",
    hasColorOption: colorLabels !== null,
    colorways,
    options,
    variants,
    relatedHandles: [],
  };
}

function failOnGraphQLErrors(result: CatalogQueryResult, query: string): void {
  if (Array.isArray(result.errors) && result.errors.length > 0) {
    fail(
      `Storefront API returned ${result.errors.length} GraphQL error(s) for the ${query} query.`,
    );
  }
}

export interface CatalogPage {
  products: readonly Product[];
  /** Where the next page starts, or `null` on the last page. */
  endCursor: string | null;
}

/**
 * Validates one page of the whole-catalog read. `relatedHandles` stay empty:
 * they are a rule over the complete catalog, applied once every page is in.
 */
export function mapCatalogPage(result: CatalogQueryResult): CatalogPage {
  failOnGraphQLErrors(result, "catalog");
  const data = asRecord(result.data, "catalog response data");
  const products = asRecord(data.products, "catalog products connection");
  const pageInfo = asRecord(products.pageInfo, "catalog products pageInfo");
  const nodes = asArray(products.nodes, "catalog product nodes");
  return {
    products: nodes.map((node, index) => mapProduct(node, index)),
    endCursor:
      pageInfo.hasNextPage === true
        ? asText(pageInfo.endCursor, "catalog products endCursor")
        : null,
  };
}

/**
 * Related products are the store's other items of the same product type, in
 * the order the store returned them. It is a rule over live data rather than
 * a per-handle list the theme keeps, so a product added in Shopify is related
 * to its siblings immediately.
 */
function relatedHandles(
  product: Product,
  candidates: readonly { handle: string; category: string }[],
): readonly string[] {
  return candidates
    .filter(
      (entry) =>
        entry.handle !== product.handle && entry.category === product.category,
    )
    .map((entry) => entry.handle)
    .slice(0, RELATED_PRODUCT_LIMIT);
}

/**
 * The complete catalog from its pages. A handle seen twice is a broken read,
 * never a product to show twice.
 */
export function assembleCatalog(
  pages: readonly CatalogPage[],
): readonly Product[] {
  const mapped = new Map<string, Product>();
  for (const product of pages.flatMap((page) => page.products)) {
    if (mapped.has(product.handle)) {
      fail(`The catalog returned duplicate product handle ${product.handle}.`);
    }
    mapped.set(product.handle, product);
  }
  const catalog = [...mapped.values()];
  return catalog.map((product) => ({
    ...product,
    relatedHandles: relatedHandles(product, catalog),
  }));
}

/** How many same-type candidates a related read asks for. */
export const RELATED_PRODUCT_CANDIDATES = RELATED_PRODUCT_LIMIT * 3;

/**
 * Validates a by-handle product read, with its related candidates under
 * `related`. `null` means the store has no such product, which the route
 * turns into a 404.
 */
export function mapProductResult(result: CatalogQueryResult): Product | null {
  failOnGraphQLErrors(result, "product");
  const data = asRecord(result.data, "product response data");
  if (data.product === null || data.product === undefined) {
    return null;
  }
  const product = mapProduct(data.product, 0);
  const related =
    data.related === null || data.related === undefined
      ? []
      : asArray(
          asRecord(data.related, "related products").nodes,
          "related product nodes",
        ).map((node, index) => {
          const record = asRecord(node, `related product ${index}`);
          return {
            handle: asText(record.handle, `related product ${index} handle`),
            /* Search is not exact, so a candidate may be untyped. */
            category: asString(
              record.productType,
              `related product ${index} productType`,
            ),
          };
        });
  return { ...product, relatedHandles: relatedHandles(product, related) };
}

/* -------------------------------------------------------------------------- */
/* Collection page                                                            */
/* -------------------------------------------------------------------------- */

const FILTER_TYPES = new Set<StorefrontFilterType>([
  "LIST",
  "PRICE_RANGE",
  "BOOLEAN",
]);

function mapStorefrontFilter(value: unknown, index: number): StorefrontFilter {
  const context = `collection filter ${index}`;
  const record = asRecord(value, context);
  const type = asText(record.type, `${context} type`);
  if (!FILTER_TYPES.has(type as StorefrontFilterType)) {
    fail(`${context} has unsupported type "${type}".`);
  }
  return {
    id: asText(record.id, `${context} id`),
    label: asText(record.label, `${context} label`),
    type: type as StorefrontFilterType,
    values: asArray(record.values, `${context} values`).map(
      (entry, valueIndex) => {
        const valueContext = `${context} value ${valueIndex}`;
        const valueRecord = asRecord(entry, valueContext);
        const count = valueRecord.count;
        if (!Number.isInteger(count) || (count as number) < 0) {
          fail(`${valueContext} has no usable count.`);
        }
        return {
          id: asText(valueRecord.id, `${valueContext} id`),
          label: asText(valueRecord.label, `${valueContext} label`),
          count: count as number,
          /* Opaque on purpose: this is Shopify's own ProductFilter JSON and
           * it travels to the URL and back untouched. */
          input: asText(valueRecord.input, `${valueContext} input`),
        };
      },
    ),
  };
}

function optionalCursor(value: unknown, context: string): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return asText(value, context);
}

/**
 * Validates one page of a collection.
 *
 * `null` means the store has no such collection, which the route turns into a
 * 404. An unknown handle is not an error.
 */
export function mapCollectionProductsResult(
  result: CatalogQueryResult,
): CollectionProductsPage | null {
  failOnGraphQLErrors(result, "collection");
  const data = asRecord(result.data, "collection response data");
  if (data.collection === null || data.collection === undefined) {
    return null;
  }
  const collection = asRecord(data.collection, "collection");
  return mapProductsConnection(collection.products);
}

/** One page of the whole catalog, shaped exactly like a collection page. */
export function mapAllProductsResult(
  result: CatalogQueryResult,
): CollectionProductsPage {
  failOnGraphQLErrors(result, "products");
  const data = asRecord(result.data, "products response data");
  return mapProductsConnection(data.products);
}

/** One page of product search, with the count of every match. */
export function mapSearchResult(result: CatalogQueryResult): ProductSearchPage {
  failOnGraphQLErrors(result, "search");
  const data = asRecord(result.data, "search response data");
  const search = asRecord(data.search, "search connection");
  if (typeof search.totalCount !== "number") {
    throw new ShopifyCatalogError(
      "Storefront API search response did not contain a total count.",
    );
  }
  const { products, pageInfo } = mapProductsConnection(search);
  return { products, totalCount: search.totalCount, pageInfo };
}

function mapProductsConnection(value: unknown): CollectionProductsPage {
  const products = asRecord(value, "products connection");
  const pageInfo = asRecord(products.pageInfo, "products pageInfo");

  return {
    products: asArray(products.nodes, "product nodes").map((node, index) =>
      mapProduct(node, index),
    ),
    /* Absent outside a collection: the API accepts no filters there, so a
     * catalog page carries none. */
    filters:
      products.filters === undefined || products.filters === null
        ? []
        : asArray(products.filters, "product filters").map(mapStorefrontFilter),
    pageInfo: {
      hasNextPage: pageInfo.hasNextPage === true,
      hasPreviousPage: pageInfo.hasPreviousPage === true,
      startCursor: optionalCursor(pageInfo.startCursor, "products startCursor"),
      endCursor: optionalCursor(pageInfo.endCursor, "products endCursor"),
    },
  };
}
