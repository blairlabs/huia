import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { organizationOutputFromDoc, organizationOutputSchema } from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  mcpToolError,
  mcpToolSuccess,
  type AnyMcpToolDefinition,
} from "@/features/mcp/mcp-tool-helpers";
import { WRITE_DELETE_ANNOTATIONS } from "@/features/mcp/mcp-write-tool-helpers";
import {
  EMPTY_STRING_CLEARS_MESSAGE,
  fromShared,
  itemsFromShared,
} from "@/features/mcp/mcp-shared-args";
import { ORGANIZATION_LINK_LIMIT } from "@/shared/limits";
import { organizationLinkSchema, updateOrganizationSettingsArgs } from "@/shared/organizations";
import { plainTextToRichText } from "@/shared/rich-text-plain-text";

const organizationLinkFields = organizationLinkSchema.in;

const organizationLinkToolInputFields = {
  id: organizationLinkFields.shape.id
    .optional()
    .describe("Existing Organisation link id to keep/update, or omit to add a new link."),
  platform: fromShared(
    organizationLinkFields,
    "platform",
    "Platform: website, instagram, x, linkedin, facebook, discord, tiktok, or email.",
  ),
  url: fromShared(
    organizationLinkFields,
    "url",
    "Link https URL, or email address when platform is email.",
  ),
};

const updateOrganizationTool = defineMcpTool({
  name: "update_organization",
  title: "Update organisation",
  description:
    "Update the Organisation's name, plain-text public description, Time zone, Country, accent colour, Policy links (terms, privacy, refund), or ordered Organisation links. Pass null to clear publicDescription or a Policy link; passing links replaces the existing list.",
  scope: "manage",
  permission: "org:manage",
  annotations: WRITE_DELETE_ANNOTATIONS,
  inputSchema: z.object({
    name: fromShared(updateOrganizationSettingsArgs, "name", "Updated Organisation name."),
    publicDescription: z
      .string()
      .min(1, EMPTY_STRING_CLEARS_MESSAGE)
      .nullable()
      .optional()
      .describe(
        "Plain-text public description (blank lines separate paragraphs), or null to clear.",
      ),
    timeZone: fromShared(
      updateOrganizationSettingsArgs,
      "timeZone",
      "IANA Time zone identifier, e.g. Pacific/Auckland.",
    ),
    country: fromShared(
      updateOrganizationSettingsArgs,
      "country",
      "ISO 3166-1 alpha-2 Country code for phone numbers and place search, e.g. NZ.",
    ),
    accentColor: fromShared(
      updateOrganizationSettingsArgs,
      "accentColor",
      "Accent colour in #rrggbb hex format.",
    ),
    termsUrl: fromShared(
      updateOrganizationSettingsArgs,
      "termsUrl",
      "Event terms https URL, or null to clear.",
    ),
    privacyUrl: fromShared(
      updateOrganizationSettingsArgs,
      "privacyUrl",
      "Privacy policy https URL, or null to clear.",
    ),
    refundPolicyUrl: fromShared(
      updateOrganizationSettingsArgs,
      "refundPolicyUrl",
      "Refund policy https URL, or null to clear.",
    ),
    links: itemsFromShared(
      updateOrganizationSettingsArgs,
      "links",
      organizationLinkToolInputFields,
      `Complete ordered list of up to ${ORGANIZATION_LINK_LIMIT} Organisation links; replaces existing links when provided.`,
      ORGANIZATION_LINK_LIMIT,
    ),
  }),
  outputSchema: organizationOutputSchema,
  fallbackError: "Could not update the organisation.",
  handler: async (
    {
      name,
      publicDescription,
      timeZone,
      country,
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
      country !== undefined ||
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
      country,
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
