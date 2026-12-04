import { z } from "zod";
import { api } from "@/convex/_generated/api";
import {
  eventDetailOutputSchema,
  organizationOutputFromDoc,
  organizationOutputSchema,
} from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  mcpToolError,
  mcpToolSuccess,
  optionalStringInput,
  type AnyMcpToolDefinition,
  type RequiredToolAnnotations,
} from "@/features/mcp/mcp-tool-helpers";
import { asId } from "@/lib/ids";
import {
  formatImageByteLimit,
  parseBase64Image,
  parseHttpsImageUrl,
  toExactArrayBuffer,
} from "@/shared/image-bytes";
import { EVENT_IMAGE_MAX_BYTES, ICON_MAX_BYTES, LOGO_MAX_BYTES } from "@/shared/limits";

const IMAGE_SET_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
};

const IMAGE_REMOVE_ANNOTATIONS: RequiredToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false,
};

type ParsedImageToolSource =
  | { readonly ok: true; readonly source: { readonly kind: "url"; readonly url: string } }
  | { readonly ok: true; readonly source: { readonly kind: "bytes"; readonly data: ArrayBuffer } }
  | { readonly ok: false; readonly message: string };

function imageSourceInputFields(maxBytes: number) {
  const limit = formatImageByteLimit(maxBytes);

  return {
    base64: optionalStringInput(
      `Base64-encoded WebP, PNG, or JPEG image (raw base64 or data:image/...;base64,... URI, up to ${limit}). Provide either base64 or url, not both.`,
    ),
    url: optionalStringInput(
      `Direct https URL to a WebP, PNG, or JPEG image (up to ${limit}; redirects and private addresses are rejected). Provide either base64 or url, not both.`,
    ),
  };
}

function parseImageToolSource(input: {
  readonly base64?: string;
  readonly url?: string;
  readonly maxBytes: number;
  readonly label: string;
}): ParsedImageToolSource {
  if (input.base64 !== undefined && input.url !== undefined) {
    return { ok: false, message: "Provide either base64 or url, not both." };
  }

  if (input.base64 === undefined && input.url === undefined) {
    return { ok: false, message: "Provide either base64 image data or an https url." };
  }

  if (input.base64 !== undefined) {
    const parsed = parseBase64Image(input.base64, {
      maxBytes: input.maxBytes,
      label: input.label,
    });

    if (!parsed.ok) return parsed;

    return {
      ok: true,
      source: { kind: "bytes", data: toExactArrayBuffer(parsed.image.bytes) },
    };
  }

  const parsedUrl = parseHttpsImageUrl(input.url ?? "");

  if (!parsedUrl.ok) return parsedUrl;

  return { ok: true, source: { kind: "url", url: parsedUrl.url } };
}

const setEventImageTool = defineMcpTool({
  name: "set_event_image",
  title: "Set event image",
  description:
    "Set or replace an Event's image from base64-encoded WebP, PNG, or JPEG data or a direct https URL (up to 4 MB; redirects and private addresses are rejected).",
  scope: "manage",
  permission: "events:manage",
  annotations: IMAGE_SET_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    ...imageSourceInputFields(EVENT_IMAGE_MAX_BYTES),
  }),
  outputSchema: eventDetailOutputSchema,
  fallbackError: "Could not set the event image.",
  handler: async ({ eventId, base64, url }, { convex }) => {
    const parsed = parseImageToolSource({
      base64,
      url,
      maxBytes: EVENT_IMAGE_MAX_BYTES,
      label: "Event image",
    });

    if (!parsed.ok) return mcpToolError(parsed.message);

    await convex.action(api.mcpImages.setEventImage, {
      eventId: asId<"events">(eventId),
      source: parsed.source,
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    return event ? mcpToolSuccess(event) : mcpToolError("Event not found");
  },
});

const removeEventImageTool = defineMcpTool({
  name: "remove_event_image",
  title: "Remove event image",
  description: "Remove an Event's image.",
  scope: "manage",
  permission: "events:manage",
  annotations: IMAGE_REMOVE_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
  }),
  outputSchema: eventDetailOutputSchema,
  fallbackError: "Could not remove the event image.",
  handler: async ({ eventId }, { convex }) => {
    await convex.mutation(api.events.images.removeImage, {
      eventId: asId<"events">(eventId),
    });

    const event = await convex.query(api.mcp.getEvent, { id: eventId });

    return event ? mcpToolSuccess(event) : mcpToolError("Event not found");
  },
});

const setOrganizationIconTool = defineMcpTool({
  name: "set_organization_icon",
  title: "Set organisation icon",
  description:
    "Set or replace the Organisation icon from base64-encoded WebP, PNG, or JPEG data or a direct https URL (up to 512 KB; redirects and private addresses are rejected).",
  scope: "manage",
  permission: "org:manage",
  annotations: IMAGE_SET_ANNOTATIONS,
  inputSchema: z.object(imageSourceInputFields(ICON_MAX_BYTES)),
  outputSchema: organizationOutputSchema,
  fallbackError: "Could not set the organisation icon.",
  handler: async ({ base64, url }, { convex }) => {
    const parsed = parseImageToolSource({
      base64,
      url,
      maxBytes: ICON_MAX_BYTES,
      label: "Organisation icon",
    });

    if (!parsed.ok) return mcpToolError(parsed.message);

    await convex.action(api.mcpImages.setOrganizationIcon, { source: parsed.source });

    const org = await convex.query(api.organizations.get, {});

    return mcpToolSuccess(organizationOutputFromDoc(org));
  },
});

const removeOrganizationIconTool = defineMcpTool({
  name: "remove_organization_icon",
  title: "Remove organisation icon",
  description: "Remove the Organisation icon.",
  scope: "manage",
  permission: "org:manage",
  annotations: IMAGE_REMOVE_ANNOTATIONS,
  inputSchema: z.object({}),
  outputSchema: organizationOutputSchema,
  fallbackError: "Could not remove the organisation icon.",
  handler: async (_args, { convex }) => {
    await convex.mutation(api.organizations.removeIcon, {});

    const org = await convex.query(api.organizations.get, {});

    return mcpToolSuccess(organizationOutputFromDoc(org));
  },
});

const setOrganizationLogoTool = defineMcpTool({
  name: "set_organization_logo",
  title: "Set organisation logo",
  description:
    "Set or replace the Organisation logo from base64-encoded WebP, PNG, or JPEG data or a direct https URL (up to 4 MB; redirects and private addresses are rejected).",
  scope: "manage",
  permission: "org:manage",
  annotations: IMAGE_SET_ANNOTATIONS,
  inputSchema: z.object(imageSourceInputFields(LOGO_MAX_BYTES)),
  outputSchema: organizationOutputSchema,
  fallbackError: "Could not set the organisation logo.",
  handler: async ({ base64, url }, { convex }) => {
    const parsed = parseImageToolSource({
      base64,
      url,
      maxBytes: LOGO_MAX_BYTES,
      label: "Organisation logo",
    });

    if (!parsed.ok) return mcpToolError(parsed.message);

    await convex.action(api.mcpImages.setOrganizationLogo, { source: parsed.source });

    const org = await convex.query(api.organizations.get, {});

    return mcpToolSuccess(organizationOutputFromDoc(org));
  },
});

const removeOrganizationLogoTool = defineMcpTool({
  name: "remove_organization_logo",
  title: "Remove organisation logo",
  description: "Remove the Organisation logo.",
  scope: "manage",
  permission: "org:manage",
  annotations: IMAGE_REMOVE_ANNOTATIONS,
  inputSchema: z.object({}),
  outputSchema: organizationOutputSchema,
  fallbackError: "Could not remove the organisation logo.",
  handler: async (_args, { convex }) => {
    await convex.mutation(api.organizations.removeLogo, {});

    const org = await convex.query(api.organizations.get, {});

    return mcpToolSuccess(organizationOutputFromDoc(org));
  },
});

export function buildImageMcpTools(): AnyMcpToolDefinition[] {
  return [
    setEventImageTool,
    removeEventImageTool,
    setOrganizationIconTool,
    removeOrganizationIconTool,
    setOrganizationLogoTool,
    removeOrganizationLogoTool,
  ];
}
