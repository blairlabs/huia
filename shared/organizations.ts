import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import { HEX_COLOR } from "@/shared/color";
import {
  ORGANIZATION_LINK_LIMIT,
  POLICY_URL_MAX_CHARS,
  PUBLIC_DESCRIPTION_MAX_CHARS,
} from "@/shared/limits";
import { richTextPlainTextLength, type RichTextPlainTextNode } from "@/shared/rich-text-plain-text";
import { timeZoneSchema } from "@/shared/time-zone";
import { isPhoneCountry } from "@/shared/phone";
import { httpsLinkSchema, organizationLinkInputSchema } from "@/shared/organization-links";

export {
  organizationLinkInputSchema,
  organizationLinkPlatformSchema,
  type OrganizationLink,
} from "@/shared/organization-links";

export const organizationNameSchema = z.string().trim().min(1, "Organisation name is required");

export const accentColorSchema = z
  .string()
  .regex(HEX_COLOR, "Colour must be a #rrggbb hex value")
  .transform((color) => color.toLowerCase());

export function publicDescriptionError(content: RichTextPlainTextNode | undefined) {
  if (!content) return undefined;

  return richTextPlainTextLength(content, PUBLIC_DESCRIPTION_MAX_CHARS) >
    PUBLIC_DESCRIPTION_MAX_CHARS
    ? `Keep the public description under ${PUBLIC_DESCRIPTION_MAX_CHARS} characters`
    : undefined;
}

export const POLICY_URL_FIELDS = ["termsUrl", "privacyUrl", "refundPolicyUrl"] as const;

export type PolicyUrlField = (typeof POLICY_URL_FIELDS)[number];

export const POLICY_URL_LABELS: Record<PolicyUrlField, string> = {
  termsUrl: "Event terms",
  privacyUrl: "Privacy policy",
  refundPolicyUrl: "Refund policy",
};

export function policyUrlSchema(field: PolicyUrlField) {
  return httpsLinkSchema(`${POLICY_URL_LABELS[field]} link`, POLICY_URL_MAX_CHARS);
}

export const updateOrganizationArgs = z.object({
  name: organizationNameSchema.optional(),
  accentColor: accentColorSchema.optional(),
  termsUrl: policyUrlSchema("termsUrl").nullable().optional(),
  privacyUrl: policyUrlSchema("privacyUrl").nullable().optional(),
  refundPolicyUrl: policyUrlSchema("refundPolicyUrl").nullable().optional(),
  iconStorageId: zid("_storage").optional(),
  logoStorageId: zid("_storage").optional(),
});

export const updateTimeZoneArgs = z.object({ timeZone: timeZoneSchema });

export const countrySchema = z
  .string()
  .trim()
  .transform((code, ctx) => {
    if (isPhoneCountry(code)) return code;

    ctx.addIssue({ code: "custom", message: "Choose a supported country" });

    return z.NEVER;
  });

export const updateCountryArgs = z.object({ country: countrySchema });

export const updateOrganizationSettingsArgs = updateOrganizationArgs
  .omit({ iconStorageId: true, logoStorageId: true })
  .extend({
    timeZone: timeZoneSchema.optional(),
    country: countrySchema.optional(),
    links: z.array(organizationLinkInputSchema).max(ORGANIZATION_LINK_LIMIT).optional(),
  });
