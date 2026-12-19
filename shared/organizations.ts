import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import { HEX_COLOR } from "@/shared/color";
import {
  ORGANIZATION_LINK_LIMIT,
  POLICY_URL_MAX_CHARS,
  PUBLIC_DESCRIPTION_MAX_CHARS,
} from "@/shared/limits";
import { richTextPlainTextLength } from "@/shared/rich-text-plain-text";
import type { RichTextPlainTextNode } from "@/shared/rich-text-plain-text";
import { timeZoneSchema } from "@/shared/time-zone";
import { isPhoneCountry } from "@/shared/phone";
import { httpsLinkSchema, organizationLinkInputSchema } from "@/shared/organization-links";

export {
  organizationLinkInputSchema,
  organizationLinkPlatformSchema,
  type OrganizationLink,
} from "@/shared/organization-links";

/** Trims the Organisation name and rejects an empty result. */
export const organizationNameSchema = z.string().trim().min(1, "Organisation name is required");

/** Accepts a full `#rrggbb` accent colour and returns it in lowercase. */
export const accentColorSchema = z
  .string()
  .regex(HEX_COLOR, "Colour must be a #rrggbb hex value")
  .transform((color) => color.toLowerCase());

/** Returns a message when the public description exceeds its text limit, excluding markup. */
export function publicDescriptionError(content: RichTextPlainTextNode | undefined) {
  if (!content) return undefined;

  return richTextPlainTextLength(content, PUBLIC_DESCRIPTION_MAX_CHARS) >
    PUBLIC_DESCRIPTION_MAX_CHARS
    ? `Keep the public description under ${PUBLIC_DESCRIPTION_MAX_CHARS} characters`
    : undefined;
}

/** Policy link fields in the order shown in organisation settings. */
export const POLICY_URL_FIELDS = ["termsUrl", "privacyUrl", "refundPolicyUrl"] as const;

/** Organisation field key for a Policy link, not a general Organisation link. */
export type PolicyUrlField = (typeof POLICY_URL_FIELDS)[number];

/** Policy link names shared by settings labels and validation messages. */
export const POLICY_URL_LABELS: Record<PolicyUrlField, string> = {
  termsUrl: "Event terms",
  privacyUrl: "Privacy policy",
  refundPolicyUrl: "Refund policy",
};

/** Normalises an HTTPS Policy link within the length limit, mapping blanks to `undefined`. */
export function policyUrlSchema(field: PolicyUrlField) {
  return httpsLinkSchema(`${POLICY_URL_LABELS[field]} link`, POLICY_URL_MAX_CHARS);
}

/** Validates a branding patch: omitted or blank Policy links stay unchanged; `null` clears them. */
export const updateOrganizationArgs = z.object({
  name: organizationNameSchema.optional(),
  accentColor: accentColorSchema.optional(),
  termsUrl: policyUrlSchema("termsUrl").nullable().optional(),
  privacyUrl: policyUrlSchema("privacyUrl").nullable().optional(),
  refundPolicyUrl: policyUrlSchema("refundPolicyUrl").nullable().optional(),
  iconStorageId: zid("_storage").optional(),
  logoStorageId: zid("_storage").optional(),
});

/** Requires a time zone accepted by `Intl.DateTimeFormat` and returns its resolved identifier. */
export const updateTimeZoneArgs = z.object({ timeZone: timeZoneSchema });

/** Trims a country code and rejects countries unsupported by the phone parser. */
export const countrySchema = z
  .string()
  .trim()
  .transform((code, ctx) => {
    if (isPhoneCountry(code)) return code;

    ctx.addIssue({ code: "custom", message: "Choose a supported country" });

    return z.NEVER;
  });

/** Requires a supported country for the Organisation rather than silently applying a default. */
export const updateCountryArgs = z.object({ country: countrySchema });

/** Validates settings patches without branding uploads; `links` replaces the ordered list. Omit IDs for new links. */
export const updateOrganizationSettingsArgs = updateOrganizationArgs
  .omit({ iconStorageId: true, logoStorageId: true })
  .extend({
    timeZone: timeZoneSchema.optional(),
    country: countrySchema.optional(),
    links: z.array(organizationLinkInputSchema).max(ORGANIZATION_LINK_LIMIT).optional(),
  });
