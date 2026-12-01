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
  "email",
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
  email: "Email",
};

const ORGANIZATION_LINK_HOSTS: Record<
  Exclude<OrganizationLinkPlatform, "email">,
  readonly string[]
> = {
  website: [],
  instagram: ["instagram.com"],
  x: ["x.com", "twitter.com"],
  linkedin: ["linkedin.com"],
  facebook: ["facebook.com", "fb.com"],
  discord: ["discord.com", "discord.gg"],
  tiktok: ["tiktok.com"],
};

const publicEmailError = "Enter one email address, such as hello@example.com";

const publicEmailAddressSchema = z
  .string()
  .trim()
  .pipe(
    z.email({ pattern: z.regexes.html5Email, error: publicEmailError }).max(254, publicEmailError),
  )
  .refine((address) => {
    const at = address.indexOf("@");
    const localPart = address.slice(0, at);
    const domain = address.slice(at + 1);

    return (
      localPart.length <= 64 &&
      /^[\w'+-]+(?:\.[\w'+-]+)*$/u.test(localPart) &&
      /\.[a-z][\da-z-]*$/iu.test(domain)
    );
  }, publicEmailError)
  .transform((address) => {
    const at = address.lastIndexOf("@");

    return address.slice(0, at + 1) + address.slice(at + 1).toLowerCase();
  });

export function organizationEmailHref(address: string) {
  const result = publicEmailAddressSchema.safeParse(address);

  if (!result.success) return null;

  const at = result.data.lastIndexOf("@");

  return `mailto:${encodeURIComponent(result.data.slice(0, at))}${result.data.slice(at)}`;
}

function parseLinkUrl(value: string) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function describeOrganizationLink({ platform, url }: OrganizationLink) {
  const name = ORGANIZATION_LINK_LABELS[platform];

  if (platform === "email") return { label: `${name}: ${url}`, tooltip: url };

  const parsed = parseLinkUrl(url);

  if (!parsed) return { label: name };

  const host = parsed.hostname.replace(/^www\./u, "");
  const path = parsed.pathname;
  const target = `${parsed.host}${path}${parsed.search}${parsed.hash}`;

  if (platform === "website") {
    return {
      label: `${name}: ${host}`,
      destinationLabel: `${name}: ${target}`,
      tooltip: host,
      destinationTooltip: target,
    };
  }

  let handle: string | undefined;

  if (platform === "instagram" && host === "instagram.com") {
    const username = /^\/([\w.]{1,30})\/?$/u.exec(path)?.[1];

    if (
      username &&
      !/^(?:about|accounts|api|challenge|developer|direct|directory|emails|explore|legal|oauth|p|privacy|reel|reels|stories|terms|tv|web)$/iu.test(
        username,
      )
    )
      handle = username;
  }

  if (platform === "x" && (host === "x.com" || host === "twitter.com")) {
    const username = /^\/(\w{1,15})\/?$/u.exec(path)?.[1];

    if (
      username &&
      !/^(?:about|account|compose|download|explore|hashtag|home|i|intent|jobs|login|logout|messages|notifications|privacy|search|settings|share|signup|topics|tos)$/iu.test(
        username,
      )
    )
      handle = username;
  }

  if (platform === "linkedin" && /^(?:[a-z]{2}\.)?linkedin\.com$/u.test(host)) {
    handle = /^\/(?:company|in)\/([\w-]+)\/?$/u.exec(path)?.[1];
  }

  if (platform === "tiktok" && host === "tiktok.com") {
    handle = /^\/@([\w.]+)\/?$/u.exec(path)?.[1];
  }

  return {
    label: `${name}: ${handle ? `@${handle}` : host}`,
    destinationLabel: `${name}: ${handle ? `@${handle} — ` : ""}${target}`,
    tooltip: platform === "instagram" && handle ? `@${handle}` : undefined,
  };
}

export function labelOrganizationLinks(links: readonly OrganizationLink[]) {
  const firstUrlByLabel = new Map<string, string>();
  const ambiguousLabels = new Set<string>();

  const labeled = links.map((link) => {
    const { label, destinationLabel, tooltip, destinationTooltip } = describeOrganizationLink(link);
    const firstUrl = firstUrlByLabel.get(label);

    if (firstUrl === undefined) firstUrlByLabel.set(label, link.url);
    else if (firstUrl !== link.url) ambiguousLabels.add(label);

    return { link, label, destinationLabel, tooltip, destinationTooltip };
  });

  return labeled.map(({ link, label, destinationLabel, tooltip, destinationTooltip }) => {
    const isAmbiguous = ambiguousLabels.has(label);
    const accessibleLabel = isAmbiguous ? (destinationLabel ?? label) : label;
    const tooltipText = isAmbiguous ? (destinationTooltip ?? tooltip) : tooltip;

    return { link, label: accessibleLabel, tooltip: tooltipText ?? accessibleLabel };
  });
}

function isOnHost(url: URL, hosts: readonly string[]) {
  return hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

export function httpsLinkSchema(label: string, maxChars: number, hosts: readonly string[] = []) {
  return z
    .string()
    .trim()
    .transform((value, ctx) => {
      if (value === "") return undefined;

      const url = parseLinkUrl(value);

      if (!url) {
        ctx.addIssue({ code: "custom", message: `${label} must be a valid https URL` });

        return z.NEVER;
      }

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
    const schema =
      link.platform === "email"
        ? publicEmailAddressSchema
        : httpsLinkSchema(
            `${ORGANIZATION_LINK_LABELS[link.platform]} link`,
            ORGANIZATION_LINK_MAX_CHARS,
            ORGANIZATION_LINK_HOSTS[link.platform],
          );

    const result = schema.safeParse(link.url);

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
