import type { Metadata } from "next";
import { AccountAccessPanel } from "@/components/account-access";
import { AccountShell } from "@/components/account-shell";
import {
  hasRefreshMarker,
  readAccountSession,
} from "@/lib/account/account-view";
import {
  ADDRESSES_PATH,
  type AddressFormValues,
  readAccountAddresses,
} from "@/lib/account/addresses";
import { cn } from "@/lib/cn";
import { localizePath } from "@/lib/i18n/locales";
import { routeLocale } from "@/lib/i18n/route-locale";
import type { ThemeTranslate } from "@/lib/i18n/static-content";
import { getTranslator, translatedMetadata } from "@/lib/i18n/translator";
import { eyebrow, sectionHeading } from "@/lib/presentation/variants";
import { AddressActionForm } from "./address-form";

/* Personal to the shopper's session, so it renders per request, and the
 * route opts out of instant-navigation validation. */
export const instant = false;

export function generateMetadata({
  params,
}: Pick<AddressesPageProps, "params">): Promise<Metadata> {
  return translatedMetadata(params, {
    title: "account.meta.addressesTitle",
    description: "account.meta.addressesDescription",
    robots: { index: false, follow: false },
  });
}

const EMPTY_ADDRESS: AddressFormValues = {
  firstName: "",
  lastName: "",
  company: "",
  address1: "",
  address2: "",
  city: "",
  zoneCode: "",
  zip: "",
  countryCode: "",
  phoneNumber: "",
};

interface AddressesPageProps {
  params: Promise<{ mode: string; locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

interface AddressFieldsProps {
  /** Unique per rendered form, so labels stay bound to their own inputs. */
  idPrefix: string;
  t: ThemeTranslate;
  values: AddressFormValues;
}

const FIELD_CLASS = "my-5.5";
const LABEL_CLASS = "mb-2 block text-ui font-bold tracking-button uppercase";
const INPUT_CLASS =
  "min-h-13 w-full rounded-none border border-border-field bg-transparent p-3 text-ink focus:border-surface-dark focus:outline-3 focus:outline-focus-field";
const FORM_NOTE_CLASS = "mt-1.5 text-caption text-text-muted";
const CARD_CLASS = "flex flex-col gap-5 border border-ink bg-transparent p-7";
/* Quiet inline actions, sized to the card's copy rather than as CTAs. */
const ACTION_CLASS =
  "inline-flex min-h-touch cursor-pointer list-none items-center font-body text-micro font-bold tracking-control uppercase underline-offset-4 hover:underline [&::-webkit-details-marker]:hidden";

/**
 * The bounded `CustomerAddressInput` subset Forward writes, as plain inputs.
 * `required`/`maxLength`/`pattern` mirror the server-side schema; the server
 * revalidates all of it and never trusts these attributes.
 */
function AddressFields({ idPrefix, t, values }: AddressFieldsProps) {
  const field = (name: string) => `${idPrefix}-${name}`;
  return (
    <>
      <div className={FIELD_CLASS}>
        <label className={LABEL_CLASS} htmlFor={field("firstName")}>
          {t("account.fields.firstName")}
        </label>
        <input
          className={INPUT_CLASS}
          id={field("firstName")}
          name="firstName"
          defaultValue={values.firstName}
          maxLength={255}
          autoComplete="given-name"
          required
        />
      </div>
      <div className={FIELD_CLASS}>
        <label className={LABEL_CLASS} htmlFor={field("lastName")}>
          {t("account.fields.lastName")}
        </label>
        <input
          className={INPUT_CLASS}
          id={field("lastName")}
          name="lastName"
          defaultValue={values.lastName}
          maxLength={255}
          autoComplete="family-name"
          required
        />
      </div>
      <div className={FIELD_CLASS}>
        <label className={LABEL_CLASS} htmlFor={field("company")}>
          {t("account.fields.company")}
        </label>
        <input
          className={INPUT_CLASS}
          id={field("company")}
          name="company"
          defaultValue={values.company}
          maxLength={255}
          autoComplete="organization"
        />
      </div>
      <div className={FIELD_CLASS}>
        <label className={LABEL_CLASS} htmlFor={field("address1")}>
          {t("account.fields.address1")}
        </label>
        <input
          className={INPUT_CLASS}
          id={field("address1")}
          name="address1"
          defaultValue={values.address1}
          maxLength={255}
          autoComplete="address-line1"
          required
        />
      </div>
      <div className={FIELD_CLASS}>
        <label className={LABEL_CLASS} htmlFor={field("address2")}>
          {t("account.fields.address2")}
        </label>
        <input
          className={INPUT_CLASS}
          id={field("address2")}
          name="address2"
          defaultValue={values.address2}
          maxLength={255}
          autoComplete="address-line2"
        />
      </div>
      <div className={FIELD_CLASS}>
        <label className={LABEL_CLASS} htmlFor={field("city")}>
          {t("account.fields.city")}
        </label>
        <input
          className={INPUT_CLASS}
          id={field("city")}
          name="city"
          defaultValue={values.city}
          maxLength={255}
          autoComplete="address-level2"
          required
        />
      </div>
      <div className={FIELD_CLASS}>
        <label className={LABEL_CLASS} htmlFor={field("zoneCode")}>
          {t("account.fields.zoneCode")}
        </label>
        <input
          className={INPUT_CLASS}
          id={field("zoneCode")}
          name="zoneCode"
          defaultValue={values.zoneCode}
          maxLength={12}
          placeholder="CA"
          autoComplete="address-level1"
        />
        <p className={FORM_NOTE_CLASS}>{t("account.fields.zoneCodeHint")}</p>
      </div>
      <div className={FIELD_CLASS}>
        <label className={LABEL_CLASS} htmlFor={field("zip")}>
          {t("account.fields.zip")}
        </label>
        <input
          className={INPUT_CLASS}
          id={field("zip")}
          name="zip"
          defaultValue={values.zip}
          maxLength={32}
          autoComplete="postal-code"
        />
      </div>
      <div className={FIELD_CLASS}>
        <label className={LABEL_CLASS} htmlFor={field("countryCode")}>
          {t("account.fields.territoryCode")}
        </label>
        <input
          className={INPUT_CLASS}
          id={field("countryCode")}
          name="countryCode"
          defaultValue={values.countryCode}
          maxLength={2}
          pattern="[A-Za-z]{2}"
          placeholder="US"
          autoComplete="country"
          required
        />
        <p className={FORM_NOTE_CLASS}>
          {t("account.fields.territoryCodeHint")}
        </p>
      </div>
      <div className={FIELD_CLASS}>
        <label className={LABEL_CLASS} htmlFor={field("phoneNumber")}>
          {t("account.fields.phone")}
        </label>
        <input
          className={INPUT_CLASS}
          id={field("phoneNumber")}
          name="phoneNumber"
          defaultValue={values.phoneNumber}
          maxLength={32}
          pattern="\+[1-9][0-9]{1,14}"
          placeholder="+16135551111"
          autoComplete="tel"
        />
        <p className={FORM_NOTE_CLASS}>{t("account.fields.phoneHint")}</p>
      </div>
    </>
  );
}

/**
 * Saved addresses, with create / edit / delete / make-default.
 *
 * Every control is a raw full-page form posting to one Server Action: no
 * client-held address state, and each form carries its own explicit intent.
 * Editing opens in a native `<details>`, so the page needs no JavaScript to be
 * usable.
 */
export default async function AddressesPage({
  params: routeParams,
  searchParams,
}: AddressesPageProps) {
  const locale = await routeLocale(routeParams);
  const t = await getTranslator(locale);
  const params = await searchParams;
  const session = await readAccountSession({
    locale,
    path: ADDRESSES_PATH,
    refreshed: hasRefreshMarker(params),
  });

  if (session.status !== "authenticated") {
    return (
      <AccountShell
        activePath={ADDRESSES_PATH}
        t={t}
        eyebrow={t("account.addressesEyebrow")}
        title={t("account.addressesTitle")}
      >
        <AccountAccessPanel
          t={t}
          path={localizePath(ADDRESSES_PATH, locale)}
          session={session}
        />
      </AccountShell>
    );
  }

  const addresses = await readAccountAddresses(session);

  return (
    <AccountShell
      activePath={ADDRESSES_PATH}
      t={t}
      eyebrow={t("account.addressesEyebrow")}
      title={t("account.addressesTitle")}
      lede={t("account.addressesLede")}
      signedIn
    >
      <div className="mb-13">
        <p className={eyebrow()}>{t("account.savedTrailheads")}</p>
        <h2 className={sectionHeading()}>{t("account.addressesHeading")}</h2>
      </div>
      {addresses.length === 0 ? (
        <p className="mb-6 text-text-muted">{t("account.noAddresses")}</p>
      ) : null}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {addresses.map((address) => (
          <article key={address.id} className={CARD_CLASS}>
            <p className={cn(eyebrow(), "mb-0")}>
              {t(
                address.isDefault
                  ? "account.defaultBadge"
                  : "account.savedBadge",
              )}
            </p>
            <address className="not-italic">
              {address.lines.map((line) => (
                <span key={line}>
                  {line}
                  <br />
                </span>
              ))}
            </address>
            <div className="mt-auto flex flex-wrap items-center gap-x-6 border-border-subtle border-t pt-2">
              {address.isDefault ? null : (
                <AddressActionForm
                  submitLabel={t("account.makeDefault")}
                  submitClassName={ACTION_CLASS}
                >
                  <input type="hidden" name="intent" value="default" />
                  <input type="hidden" name="addressId" value={address.id} />
                </AddressActionForm>
              )}
              <AddressActionForm
                submitLabel={t("account.deleteAddress")}
                submitClassName={cn(
                  ACTION_CLASS,
                  "text-text-muted hover:text-ink",
                )}
                confirmMessage={t("account.deleteConfirm")}
              >
                <input type="hidden" name="intent" value="delete" />
                <input type="hidden" name="addressId" value={address.id} />
              </AddressActionForm>
              <details className="open:basis-full">
                <summary className={ACTION_CLASS}>
                  {t("account.editAddress")}
                </summary>
                <AddressActionForm submitLabel={t("account.saveChanges")}>
                  <input type="hidden" name="intent" value="update" />
                  <input type="hidden" name="addressId" value={address.id} />
                  <AddressFields
                    idPrefix={address.id}
                    t={t}
                    values={address.values}
                  />
                </AddressActionForm>
              </details>
            </div>
          </article>
        ))}
        <details
          className={cn(
            CARD_CLASS,
            "border-dashed md:col-span-2 open:border-solid",
          )}
        >
          <summary
            className={cn(
              ACTION_CLASS,
              "before:mr-2 before:text-copy before:content-['+']",
            )}
          >
            {t("account.addAddress")}
          </summary>
          <AddressActionForm submitLabel={t("account.saveAddress")}>
            <input type="hidden" name="intent" value="create" />
            <AddressFields
              idPrefix="new-address"
              t={t}
              values={EMPTY_ADDRESS}
            />
            <div className="mb-5 flex min-h-10 items-center gap-2.5 font-body text-micro text-text-muted">
              <input
                className="size-4.25 accent-signal-strong"
                id="new-address-default"
                type="checkbox"
                name="defaultAddress"
              />
              <label htmlFor="new-address-default">
                {t("account.useAsDefault")}
              </label>
            </div>
          </AddressActionForm>
        </details>
      </div>
    </AccountShell>
  );
}
