import "server-only";

import { notFound } from "next/navigation";

import { parseRenderMode, type RenderMode } from "@/lib/weaverse/render-mode";

import { type LocaleId, parseLocale } from "./locales";

/** The route's locale segment; an unknown one is a 404, never a guess. */
export async function routeLocale(
  params: Promise<{ locale: string }>,
): Promise<LocaleId> {
  const locale = parseLocale((await params).locale);
  if (locale === null) {
    notFound();
  }
  return locale;
}

/** The route's render mode segment; an unknown one is a 404. */
export async function routeRenderMode(
  params: Promise<{ mode: string }>,
): Promise<RenderMode> {
  const mode = parseRenderMode((await params).mode);
  if (mode === null) {
    notFound();
  }
  return mode;
}
