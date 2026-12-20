import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { organizationOutputFromDoc, organizationOutputSchema } from "@/features/mcp/mcp-schemas";
import { defineMcpTool, mcpToolError, mcpToolSuccess } from "@/features/mcp/mcp-tool-helpers";
import type { AnyMcpToolDefinition } from "@/features/mcp/mcp-tool-helpers";
import {
  EMPTY_STRING_CLEARS_MESSAGE,
  WRITE_DELETE_ANNOTATIONS,
} from "@/features/mcp/mcp-write-tool-helpers";
import { updateOrganizationSettingsArgs } from "@/shared/organizations";
import type { PolicyUrlField } from "@/shared/organizations";
import { plainTextToRichText } from "@/shared/rich-text-plain-text";

function policyUrlInput(field: PolicyUrlField) {
  return z
    .string()
    .trim()
    .min(1, EMPTY_STRING_CLEARS_MESSAGE)
    .pipe(updateOrganizationSettingsArgs.shape[field].unwrap().unwrap())
    .nullable()
    .optional()
    .describe("https URL.");
}

const updateOrganizationTool = defineMcpTool({
  name: "update_organization",
  title: "Update organisation",
  description:
    "Update Organisation settings. Omit a field to leave it unchanged; null clears publicDescription or a Policy link.",
  scope: "manage",
  permission: "org:manage",
  annotations: WRITE_DELETE_ANNOTATIONS,
  inputSchema: z.object({
    name: updateOrganizationSettingsArgs.shape.name,
    publicDescription: z
      .string()
      .min(1, EMPTY_STRING_CLEARS_MESSAGE)
      .nullable()
      .optional()
      .describe("Plain text; blank lines separate paragraphs."),
    timeZone: updateOrganizationSettingsArgs.shape.timeZone.describe(
      "IANA Time zone, e.g. Pacific/Auckland.",
    ),
    country: updateOrganizationSettingsArgs.shape.country.describe("ISO 3166-1 alpha-2, e.g. NZ."),
    accentColor: updateOrganizationSettingsArgs.shape.accentColor,
    termsUrl: policyUrlInput("termsUrl"),
    privacyUrl: policyUrlInput("privacyUrl"),
    refundPolicyUrl: policyUrlInput("refundPolicyUrl"),
    links: updateOrganizationSettingsArgs.shape.links.describe(
      "Ordered list replacing all links. Omit id to add; url is https, or email for platform email.",
    ),
  }),
  outputSchema: organizationOutputSchema,
  fallbackError:
    "Could not update the organisation. It may have changed; fetch the organisation before trying again.",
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
      return mcpToolError("Provide at least one organisation field to update.");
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
      links,
    });

    const updated = await convex.query(api.organizations.get, {});

    return mcpToolSuccess(organizationOutputFromDoc(updated));
  },
});

/** Returns the Organisation settings update MCP tool, gated by manage scope and org:manage. */
export function buildOrganizationMcpTools(): AnyMcpToolDefinition[] {
  return [updateOrganizationTool];
}
