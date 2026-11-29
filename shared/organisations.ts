import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import { isValidHexColor } from "@/shared/color";
import {
  POLICY_URL_MAX_CHARS,
  PUBLIC_DESCRIPTION_MAX_CHARS,
  ORGANIZATION_LINK_MAX_CHARS,
} from "@/shared/limits";
import { richTextPlainTextLength, type RichTextPlainTextNode } from "@/shared/rich-text-plain-text";
import { timeZoneSchema } from "@/shared/time-zone";
import { isPhoneCountry } from "@/shared/phone";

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

export const ORGANIZATION_LINK_PLATFORMS = [
  "website",
  "instagram",
  "x",
  "linkedin",
  "facebook",
  "discord",
  "tiktok",
] as const;

export const organizationLinkPlatformSchema = z.enum(ORGANIZATION_LINK_PLATFORMS);

export type OrganizationLinkPlatform = z.infer<typeof organizationLinkPlatformSchema>;

export type OrganizationLink = z.infer<typeof organizationLinkSchema>;

export const ORGANIZATION_LINK_LABELS: Record<OrganizationLinkPlatform, string> = {
  website: "Website",
  instagram: "Instagram",
  x: "X",
  linkedin: "LinkedIn",
  facebook: "Facebook",
  discord: "Discord",
  tiktok: "TikTok",
};

const ORGANIZATION_LINK_HOSTS: Record<OrganizationLinkPlatform, readonly string[]> = {
  website: [],
  instagram: ["instagram.com"],
  x: ["x.com", "twitter.com"],
  linkedin: ["linkedin.com"],
  facebook: ["facebook.com", "fb.com"],
  discord: ["discord.com", "discord.gg"],
  tiktok: ["tiktok.com"],
};

function isOnHost(url: URL, hosts: readonly string[]) {
  return hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

export function httpsLinkSchema(label: string, maxChars: number, hosts: readonly string[] = []) {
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

      if (hosts.length > 0 && !isOnHost(url, hosts)) {
        ctx.addIssue({ code: "custom", message: `${label} must be on ${hosts.join(" or ")}` });

        return z.NEVER;
      }

      return url.toString();
    })
    .pipe(z.string().max(maxChars, `${label} must be ${maxChars} characters or fewer`).optional());
}

export function policyUrlSchema(field: PolicyUrlField) {
  return httpsLinkSchema(`${POLICY_URL_LABELS[field]} link`, POLICY_URL_MAX_CHARS);
}

export const organizationLinkSchema = z
  .object({
    id: z.string().min(1),
    platform: organizationLinkPlatformSchema,
    url: z.string(),
  })
  .transform((link, ctx) => {
    const result = httpsLinkSchema(
      `${ORGANIZATION_LINK_LABELS[link.platform]} link`,
      ORGANIZATION_LINK_MAX_CHARS,
      ORGANIZATION_LINK_HOSTS[link.platform],
    ).safeParse(link.url);

    if (!result.success) {
      for (const issue of result.error.issues)
        ctx.addIssue({ code: "custom", path: ["url"], message: issue.message });

      return z.NEVER;
    }

    if (!result.data) {
      ctx.addIssue({ code: "custom", path: ["url"], message: "Organisation link URL is required" });

      return z.NEVER;
    }

    return { ...link, url: result.data };
  });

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

export const phoneCountrySchema = z
  .string()
  .trim()
  .transform((code, ctx) => {
    if (isPhoneCountry(code)) return code;

    ctx.addIssue({ code: "custom", message: "Choose a supported phone country" });

    return z.NEVER;
  });

export const updatePhoneCountryArgs = z.object({ phoneCountry: phoneCountrySchema });
