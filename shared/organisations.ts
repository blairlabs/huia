import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import { isValidHexColor } from "@/shared/color";
import { POLICY_URL_MAX_CHARS, PUBLIC_DESCRIPTION_MAX_CHARS } from "@/shared/limits";
import { richTextPlainTextLength, type RichTextPlainTextNode } from "@/shared/rich-text-plain-text";
import { timeZoneSchema } from "@/shared/time-zone";

export const organisationNameSchema = z.string().trim().min(1, "Organisation name is required");

export const accentColorSchema = z
  .string()
  .refine(isValidHexColor, "Colour must be a #rrggbb hex value")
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
  const label = `${POLICY_URL_LABELS[field]} link`;

  return z
    .string()
    .trim()
    .transform((value, ctx) => {
      if (value === "") return undefined;

      if (!URL.canParse(value)) {
        ctx.addIssue({ code: "custom", message: `${label} must be a valid https URL` });

        return z.NEVER;
      }

      const url = new URL(value);

      if (url.protocol !== "https:") {
        ctx.addIssue({ code: "custom", message: `${label} must start with https://` });

        return z.NEVER;
      }

      return url.toString();
    })
    .pipe(
      z
        .string()
        .max(POLICY_URL_MAX_CHARS, `${label} must be ${POLICY_URL_MAX_CHARS} characters or fewer`)
        .optional(),
    );
}

export const updateOrganisationArgs = z.object({
  name: organisationNameSchema.optional(),
  accentColor: accentColorSchema.optional(),
  termsUrl: policyUrlSchema("termsUrl").nullable().optional(),
  privacyUrl: policyUrlSchema("privacyUrl").nullable().optional(),
  refundPolicyUrl: policyUrlSchema("refundPolicyUrl").nullable().optional(),
  iconStorageId: zid("_storage").optional(),
  logoStorageId: zid("_storage").optional(),
});

export const updateTimeZoneArgs = z.object({ timeZone: timeZoneSchema });
