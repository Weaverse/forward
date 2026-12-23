/**
 * Normalized storefront view models.
 *
 * These are the only shapes routes and visual components may consume; the
 * Shopify adapter behind `src/lib/storefront/data-source.ts` produces them.
 */

export interface Money {
  amount: number;
  /** ISO 4217 code of the market the store priced this in. */
  currencyCode: string;
}

export interface StorefrontImage {
  src: string;
  alt: string;
  width: number;
  height: number;
}

/** Approved image roles for a product colorway, in display order. */
export interface ColorwayImages {
  primary: StorefrontImage;
  alternate: StorefrontImage;
  detail: StorefrontImage;
  context: StorefrontImage;
}

export interface ProductColorway {
  id: string;
  name: string;
  /**
   * Shopify's own swatch colour when the merchant set one, otherwise `null`.
   * Most stores set none, so selectors fall back to the colorway image.
   */
  swatchColor: string | null;
  images: ColorwayImages;
}

export interface ProductOption {
  name: string;
  values: readonly string[];
}

export interface ProductVariant {
  /** Exact Shopify merchandise GID. */
  id: string;
  /** `default` when the product has no Color option. */
  colorwayId: string;
  /** Every selected option except Color, in Shopify option order. */
  selectedOptions: readonly {
    name: string;
    value: string;
  }[];
  price: Money;
  /**
   * Shopify's compare-at money when the merchant set one, otherwise `null`.
   * It is not a sale by itself — see `saleCompareAtPrice` in `product-state`.
   */
  compareAtPrice: Money | null;
  availableForSale: boolean;
}

export interface SpecRow {
  label: string;
  value: string;
}

/**
 * The store's own product type, verbatim. It is a label the merchant controls,
 * not a taxonomy the theme declares, so it is an open string.
 */
export type ProductCategory = string;

export interface Product {
  /** Exact Shopify product GID, for cart, analytics and structured data. */
  id: string;
  handle: string;
  title: string;
  subtitle: string;
  category: ProductCategory;
  /** The store's own vendor; empty when the merchant set none. */
  vendor: string;
  activities: readonly string[];
  price: Money;
  description: string;
  detailParagraphs: readonly string[];
  specs: readonly SpecRow[];
  care: readonly string[];
  repair: string;
  /**
   * False for a product without a Color option: it has one implicit colorway
   * (id `default`, empty name) that surfaces never render as a choice.
   */
  hasColorOption: boolean;
  colorways: readonly ProductColorway[];
  options: readonly ProductOption[];
  variants: readonly ProductVariant[];
  relatedHandles: readonly string[];
}

export interface Collection {
  /** Exact Shopify collection GID. */
  id: string;
  handle: string;
  title: string;
  /**
   * Short field-report style code from the `forward.field_code` metafield.
   * Empty when the store sets none; the hero then omits the eyebrow code.
   */
  fieldCode: string;
  /** The store's own description; empty when the merchant wrote none. */
  description: string;
  /** The collection image, or `null` when the store has not set one. */
  heroImage: StorefrontImage | null;
  productHandles: readonly string[];
}

export type ArticleBlock =
  | { type: "paragraph"; text: string; runs: RichTextParagraph }
  | { type: "heading"; text: string; runs: RichTextParagraph }
  | { type: "pullquote"; text: string; runs: RichTextParagraph }
  | { type: "note"; label: string; text: string }
  | { type: "image"; image: StorefrontImage; caption: string };

export interface JournalArticle {
  handle: string;
  title: string;
  /** The Shopify blog the article belongs to. */
  blog: { handle: string; title: string };
  excerpt: string;
  /** Editorial plate number, e.g. "No. 04". */
  plate: string;
  publishedAt: string;
  readingMinutes: number;
  /** From the optional `forward.location` metafield; empty when unset. */
  location: string;
  /** From the optional `forward.coordinates` metafield; empty when unset. */
  coordinates: string;
  /** The article's own image, or `null` when it has none. */
  heroImage: StorefrontImage | null;
  body: readonly ArticleBlock[];
}

/** A Shopify blog and its articles, newest first (possibly none). */
export interface JournalBlog {
  handle: string;
  title: string;
  articles: readonly JournalArticle[];
}

export interface PageSection {
  heading: string;
  paragraphs: readonly RichTextParagraph[];
}

export interface StorePage {
  handle: string;
  title: string;
  eyebrow: string;
  intro: string;
  heroImage?: StorefrontImage;
  sections: readonly PageSection[];
}

export interface PolicySection {
  heading: string;
  paragraphs: readonly RichTextParagraph[];
}

export interface RichTextRun {
  text: string;
  href?: string;
}

export type RichTextParagraph = readonly RichTextRun[];

export interface Policy {
  handle: string;
  title: string;
  updatedAt?: string;
  summary: string;
  sections: readonly PolicySection[];
}

export interface NavItem {
  href: string;
  label: string;
  children?: readonly NavItem[];
}

export interface FooterColumn {
  heading: string;
  links: readonly NavItem[];
}

export interface SiteNavigation {
  primary: readonly NavItem[];
  footerColumns: readonly FooterColumn[];
}

export interface ShopIdentity {
  /** The shop's GID, `gid://shopify/Shop/<id>`. */
  id: string;
  /** The permanent `*.myshopify.com` domain. */
  myshopifyDomain: string;
  /** The shop's own name, as the merchant set it in Shopify. */
  name: string;
}

/**
 * One value of a storefront facet.
 *
 * `input` is Shopify's own `ProductFilter` JSON for this value. The theme
 * never builds or interprets it — it round-trips through the URL and back into
 * the query — so a facet the merchant enables later works with no code change.
 */
export interface StorefrontFilterValue {
  id: string;
  label: string;
  /** Products remaining if this value is applied. */
  count: number;
  input: string;
}

export type StorefrontFilterType = "LIST" | "PRICE_RANGE" | "BOOLEAN";

/** A facet exactly as the store exposes it. */
export interface StorefrontFilter {
  id: string;
  label: string;
  type: StorefrontFilterType;
  values: readonly StorefrontFilterValue[];
}

/** One page of a collection, with the facets the store offers for it. */
export interface CollectionProductsPage {
  products: readonly Product[];
  filters: readonly StorefrontFilter[];
  pageInfo: {
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    startCursor: string | null;
    endCursor: string | null;
  };
}

/** How a route asks for a page of a collection. */
export interface CollectionProductsQuery {
  /** Opaque Shopify `ProductFilter` objects, parsed from the URL. */
  filters?: readonly unknown[];
  sort?: ProductSort;
  /** Cursor paging; `before` reads backwards. */
  after?: string;
  before?: string;
  pageBy?: number;
}

/** One page of product search results. */
export interface ProductSearchPage {
  products: readonly Product[];
  /** Every match in the store, not only this page. */
  totalCount: number;
  pageInfo: CollectionProductsPage["pageInfo"];
}

/**
 * Sort options, each one a Shopify sort key rather than a theme invention.
 * `featured` is the merchant's own collection order.
 */
export type ProductSort =
  | "featured"
  | "price-asc"
  | "price-desc"
  | "name"
  | "name-desc"
  | "best-selling"
  | "newest"
  | "oldest";
