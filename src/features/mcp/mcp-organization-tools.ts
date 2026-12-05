import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { organizationOutputFromDoc, organizationOutputSchema } from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  mcpToolError,
  mcpToolSuccess,
  optionalStringInput,
  type AnyMcpToolDefinition,
} from "@/features/mcp/mcp-tool-helpers";
import {
  nullableOptionalStringInput,
  WRITE_DELETE_ANNOTATIONS,
} from "@/features/mcp/mcp-write-tool-helpers";
import { ORGANIZATION_LINK_LIMIT } from "@/shared/limits";
import { organizationLinkPlatformSchema } from "@/shared/organizations";
import { plainTextToRichText } from "@/shared/rich-text-plain-text";

const organizationLinkToolInputSchema = z.object({
  id: optionalStringInput(
    "Existing Organisation link id to keep/update, or omit to add a new link.",
  ),
  platform: organizationLinkPlatformSchema.describe(
    "Platform: website, instagram, x, linkedin, facebook, discord, tiktok, or email.",
  ),
  url: z.string().min(1).describe("Link https URL, or email address when platform is email."),
});

const updateOrganizationTool = defineMcpTool({
  name: "update_organization",
  title: "Update organisation",
  description:
    "Update the Organisation's name, plain-text public description, Time zone, Phone country, accent colour, Policy links (terms, privacy, refund), or ordered Organisation links. Pass null to clear publicDescription or a Policy link; passing links replaces the existing list.",
  scope: "manage",
  permission: "org:manage",
  annotations: WRITE_DELETE_ANNOTATIONS,
  inputSchema: z.object({
    name: optionalStringInput("Updated Organisation name."),
    publicDescription: nullableOptionalStringInput(
      "Plain-text public description (blank lines separate paragraphs), or null to clear.",
    ),
    timeZone: optionalStringInput("IANA Time zone identifier, e.g. Pacific/Auckland."),
    phoneCountry: optionalStringInput(
      "ISO 3166-1 alpha-2 Phone country code for phone numbers, e.g. NZ.",
    ),
    accentColor: optionalStringInput("Accent colour in #rrggbb hex format."),
    termsUrl: nullableOptionalStringInput("Event terms https URL, or null to clear."),
    privacyUrl: nullableOptionalStringInput("Privacy policy https URL, or null to clear."),
    refundPolicyUrl: nullableOptionalStringInput("Refund policy https URL, or null to clear."),
    links: z
      .array(organizationLinkToolInputSchema)
      .max(ORGANIZATION_LINK_LIMIT)
      .optional()
      .describe(
        `Complete ordered list of up to ${ORGANIZATION_LINK_LIMIT} Organisation links; replaces existing links when provided.`,
      ),
  }),
  outputSchema: organizationOutputSchema,
  fallbackError: "Could not update the organisation.",
  handler: async (
    {
      name,
      publicDescription,
      timeZone,
      phoneCountry,
      accentColor,
      termsUrl,
      privacyUrl,
      refundPolicyUrl,
      links,
    },
    { convex },
  ) => {
    const hasChanges =
      name !== undefined ||
      publicDescription !== undefined ||
      accentColor !== undefined ||
      termsUrl !== undefined ||
      privacyUrl !== undefined ||
      refundPolicyUrl !== undefined ||
      timeZone !== undefined ||
      phoneCountry !== undefined ||
      links !== undefined;

    if (!hasChanges) {
      return mcpToolError("Provide at least one Organisation field to update.");
    }

    const richPublicDescription =
      publicDescription === undefined ? undefined : plainTextToRichText(publicDescription ?? "");

    await convex.mutation(api.organizations.updateSettings, {
      name,
      publicDescription: richPublicDescription,
      accentColor,
      termsUrl,
      privacyUrl,
      refundPolicyUrl,
      timeZone,
      phoneCountry,
      links: links?.map((link) => ({
        id: link.id ?? crypto.randomUUID(),
        platform: link.platform,
        url: link.url,
      })),
    });

    const updated = await convex.query(api.organizations.get, {});

    return mcpToolSuccess(organizationOutputFromDoc(updated));
  },
});

export function buildOrganizationMcpTools(): AnyMcpToolDefinition[] {
  return [updateOrganizationTool];
}
