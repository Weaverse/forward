import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCustomerAccountRuntime } from "@/lib/account/customer-account";
import { marketAlternates } from "@/lib/i18n/alternates";
import { DEFAULT_LOCALE, parseLocale } from "@/lib/i18n/locales";
import { getTranslator } from "@/lib/i18n/translator";
import { policyPath } from "@/lib/routes/route-templates";
import { getStorefront } from "@/lib/storefront/data-source";
import { IndexHeader } from "@/sections/index-header";
import { PolicyDocument } from "@/sections/policy-document";

/*
 * A handle is known only at request time, so a first visit renders the page
 * on request (Next keeps the result for the next visitor) and the route opts
 * out of instant-navigation validation. The shell streams first, so a missing
 * handle renders the `noindex` not-found page under a 200, and a Shopify
 * redirect happens in the browser.
 */
export const instant = false;

interface PolicyPageProps {
  params: Promise<{ mode: string; locale: string; policyHandle: string }>;
}

export async function generateMetadata({
  params,
}: PolicyPageProps): Promise<Metadata> {
  const { locale: segment, policyHandle } = await params;
  const locale = parseLocale(segment) ?? DEFAULT_LOCALE;
  const policy = await getStorefront(locale).getPolicy(policyHandle);
  if (policy === null) {
    const t = await getTranslator(locale);
    return { title: t("meta.policyNotFound") };
  }
  return {
    title: policy.title,
    ...(policy.summary === "" ? {} : { description: policy.summary }),
    alternates: marketAlternates(policyPath(policy.handle), locale),
  };
}

export default async function PolicyPage({ params }: PolicyPageProps) {
  const { locale: segment, policyHandle } = await params;
  const locale = parseLocale(segment) ?? DEFAULT_LOCALE;
  const [policy, allPolicies, t] = await Promise.all([
    getStorefront(locale).getPolicy(policyHandle),
    getStorefront(locale).listPolicies(),
    getTranslator(locale),
  ]);
  if (policy === null) {
    notFound();
  }
  const accountEnabled = getCustomerAccountRuntime() !== null;

  return (
    <>
      <IndexHeader
        eyebrowLabel={t("policy.eyebrow")}
        heading={policy.title}
        lede={policy.summary}
      />

      <PolicyDocument
        policy={policy}
        allPolicies={allPolicies}
        accountEnabled={accountEnabled}
        locale={locale}
        t={t}
      />
    </>
  );
}
