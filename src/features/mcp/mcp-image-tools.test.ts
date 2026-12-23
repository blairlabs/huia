import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { insertEvent } from "@/convex/test/huiaFixtures";
import { createPngOfSize, TINY_JPEG, TINY_PNG, TINY_WEBP } from "@/shared/image-test-fixtures";
import { APP_URL, callerFor } from "@/convex/test/mcpOAuth";
import { createMcpTestHelper, preloadMcpTestModules } from "@/features/mcp/mcp-test-helper";
import { asId } from "@/lib/ids";
import { EVENT_IMAGE_MAX_BYTES, ICON_MAX_BYTES, LOGO_MAX_BYTES } from "@/shared/limits";
import { itemAt } from "@/shared/item-at-test-helper";

const EXPECTED_IMAGE_TOOL_ANNOTATIONS = {
  remove_event_image: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  remove_organization_icon: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  remove_organization_logo: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  set_event_image: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  set_organization_icon: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  set_organization_logo: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
} as const;

const textContentSchema = z.array(z.object({ type: z.literal("text"), text: z.string() })).min(1);

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function urlWithCredentials(baseUrl: string): string {
  const url = new URL(baseUrl);
  url.username = "reader";
  url.password = "demo";

  return url.href;
}

function assertStructuredAndJsonText(result: {
  readonly isError?: boolean;
  readonly content: unknown;
  readonly structuredContent?: unknown;
}) {
  expect(result.isError).not.toBe(true);
  const content = textContentSchema.parse(result.content);
  expect(result.structuredContent).toBeDefined();
  expect(JSON.parse(itemAt(content, 0).text)).toEqual(result.structuredContent);

  return result.structuredContent;
}

function assertIsErrorText(result: { readonly isError?: boolean; readonly content: unknown }) {
  expect(result.isError).toBe(true);

  return itemAt(textContentSchema.parse(result.content), 0).text;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("MCP image tools", () => {
  beforeAll(preloadMcpTestModules);

  it("gates all 6 image tools by Admin role and manage scope, declares annotations and outputSchema, and returns 403 insufficient_scope for read tokens", async () => {
    const helper = await createMcpTestHelper();
    const adminRead = await helper.connect({ role: "admin", scope: "read offline_access" });

    const adminManage = await helper.connect({
      role: "admin",
      scope: "read manage offline_access",
    });

    const helperManage = await helper.connect({
      role: "helper",
      scope: "read manage offline_access",
    });

    const httpHandler = helper.createHttpHandler();

    try {
      const adminReadNames = new Set(
        (await adminRead.client.listTools()).tools.map((tool) => tool.name),
      );

      for (const name of Object.keys(EXPECTED_IMAGE_TOOL_ANNOTATIONS)) {
        expect(adminReadNames.has(name), `${name} must not appear for read scope`).toBe(false);
      }

      const adminManageTools = (await adminManage.client.listTools()).tools;
      const adminManageByName = new Map(adminManageTools.map((tool) => [tool.name, tool]));

      for (const [name, expectedAnnotations] of Object.entries(EXPECTED_IMAGE_TOOL_ANNOTATIONS)) {
        const tool = adminManageByName.get(name);
        expect(tool, `missing tool ${name}`).toBeDefined();
        expect(tool?.annotations, `wrong annotations on ${name}`).toEqual(expectedAnnotations);
        expect(tool?.outputSchema, `missing outputSchema on ${name}`).toBeDefined();
      }

      const helperManageNames = new Set(
        (await helperManage.client.listTools()).tools.map((tool) => tool.name),
      );

      for (const name of Object.keys(EXPECTED_IMAGE_TOOL_ANNOTATIONS)) {
        expect(helperManageNames.has(name), `${name} must not appear for Helper`).toBe(false);
      }

      for (const toolName of [
        "set_event_image",
        "set_organization_icon",
        "remove_organization_logo",
      ]) {
        const response = await httpHandler(
          new Request(`${APP_URL}/mcp`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              accept: "application/json, text/event-stream",
              authorization: `Bearer ${adminRead.accessToken}`,
            },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "tools/call",
              params: { name: toolName, arguments: {} },
            }),
          }),
        );

        expect(response.status).toBe(403);
        expect(response.headers.get("www-authenticate")).toContain('error="insufficient_scope"');
        expect(response.headers.get("www-authenticate")).toContain('scope="manage"');
      }
    } finally {
      await adminRead.close();
      await adminManage.close();
      await helperManage.close();
    }
  });

  it("sets, replaces, preserves duplicated storage, removes, and audits Event images", async () => {
    const helper = await createMcpTestHelper();

    const eventId = await helper.t.run(async (ctx) => {
      const org = await ctx.db.query("organizations").first();

      if (!org) throw new Error("Organisation missing");

      const event = await insertEvent(ctx, { orgId: org._id, slug: "banner-gala" });

      return event._id;
    });

    const admin = await helper.connect({ role: "admin", scope: "read manage offline_access" });

    try {
      const setPng = z.object({ id: z.string(), imageUrl: z.string() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: { eventId, base64: toBase64(TINY_PNG), url: "" },
          }),
        ),
      );

      expect(setPng.id).toBe(eventId);
      expect(setPng.imageUrl.length).toBeGreaterThan(0);

      const firstStorage = await helper.t.run(async (ctx) => {
        const event = await ctx.db.get("events", eventId);

        if (!event?.bannerStorageId) return null;

        const metadata = await ctx.db.system.get("_storage", event.bannerStorageId);

        return { storageId: event.bannerStorageId, metadata };
      });

      expect(firstStorage?.metadata?.contentType).toBe("image/png");
      expect(firstStorage?.metadata?.size).toBe(TINY_PNG.byteLength);

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: {
              eventId,
              base64: toBase64(new TextEncoder().encode("<svg/>")),
            },
          }),
        ),
      ).toBe("Use a WebP, PNG or JPEG image.");

      const intactAfterInvalid = await helper.t.run(async (ctx) => {
        const event = await ctx.db.get("events", eventId);

        return {
          bannerStorageId: event?.bannerStorageId ?? null,
          stillExists: firstStorage
            ? Boolean(await ctx.storage.get(firstStorage.storageId))
            : false,
        };
      });

      expect(intactAfterInvalid.bannerStorageId).toBe(firstStorage?.storageId);
      expect(intactAfterInvalid.stillExists).toBe(true);

      const duplicated = z.object({ id: z.string() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "duplicate_event",
            arguments: { eventId, name: "Banner Gala Copy" },
          }),
        ),
      );

      const setWebp = z.object({ imageUrl: z.string() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: {
              eventId,
              base64: `data:image/webp;base64,${toBase64(TINY_WEBP)}`,
            },
          }),
        ),
      );

      expect(setWebp.imageUrl).not.toBe(setPng.imageUrl);

      const afterReplace = await helper.t.run(async (ctx) => {
        const event = await ctx.db.get("events", eventId);

        if (!event?.bannerStorageId || !firstStorage) throw new Error("Missing banner storage");

        return {
          secondStorageId: event.bannerStorageId,
          secondMetadata: await ctx.db.system.get("_storage", event.bannerStorageId),
          firstStillExists: Boolean(await ctx.storage.get(firstStorage.storageId)),
        };
      });

      expect(afterReplace.secondMetadata?.contentType).toBe("image/webp");
      expect(afterReplace.firstStillExists).toBe(true);

      const removed = z.object({ imageUrl: z.null() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "remove_event_image",
            arguments: { eventId },
          }),
        ),
      );

      expect(removed.imageUrl).toBeNull();

      const removedAgain = z.object({ imageUrl: z.null() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "remove_event_image",
            arguments: { eventId },
          }),
        ),
      );

      expect(removedAgain.imageUrl).toBeNull();

      const afterRemove = await helper.t.run(async (ctx) => ({
        secondDeleted: !(await ctx.storage.get(afterReplace.secondStorageId)),
        firstStillExistsForDuplicate: firstStorage
          ? Boolean(await ctx.storage.get(firstStorage.storageId))
          : false,
        duplicateStillHasImage: Boolean(
          (await ctx.db.get("events", asId<"events">(duplicated.id)))?.bannerStorageId,
        ),
        audits: await ctx.db.query("auditLog").collect(),
      }));

      expect(afterRemove.secondDeleted).toBe(true);
      expect(afterRemove.firstStillExistsForDuplicate).toBe(true);
      expect(afterRemove.duplicateStillHasImage).toBe(true);
      expect(afterRemove.audits).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            action: "Set event image",
            via: { kind: "mcp", clientName: "Test assistant" },
          }),
          expect.objectContaining({
            action: "Removed event image",
            via: { kind: "mcp", clientName: "Test assistant" },
          }),
        ]),
      );
    } finally {
      await admin.close();
    }
  });

  it("sets, replaces, removes, and audits Organisation icon and logo with size caps", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect({ role: "admin", scope: "read manage offline_access" });

    try {
      const iconAtLimit = createPngOfSize(ICON_MAX_BYTES);

      const setIcon = z.object({ iconUrl: z.string(), logoUrl: z.null() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "set_organization_icon",
            arguments: { base64: toBase64(iconAtLimit) },
          }),
        ),
      );

      expect(setIcon.iconUrl.length).toBeGreaterThan(0);

      const firstIconId = await helper.t.run(async (ctx) => {
        const org = await ctx.db.query("organizations").first();

        return org?.iconStorageId ?? null;
      });

      expect(firstIconId).not.toBeNull();

      const replacedIcon = z.object({ iconUrl: z.string() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "set_organization_icon",
            arguments: { base64: `data:image/jpeg;base64,${toBase64(TINY_JPEG)}` },
          }),
        ),
      );

      expect(replacedIcon.iconUrl).not.toBe(setIcon.iconUrl);

      const iconState = await helper.t.run(async (ctx) => {
        const org = await ctx.db.query("organizations").first();
        const secondId = org?.iconStorageId;

        return {
          secondId,
          secondMeta: secondId ? await ctx.db.system.get("_storage", secondId) : null,
          firstDeleted: firstIconId ? !(await ctx.storage.get(firstIconId)) : false,
        };
      });

      expect(iconState.secondMeta?.contentType).toBe("image/jpeg");
      expect(iconState.firstDeleted).toBe(true);

      const setLogo = z.object({ iconUrl: z.string(), logoUrl: z.string() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "set_organization_logo",
            arguments: { base64: toBase64(TINY_WEBP) },
          }),
        ),
      );

      expect(setLogo.logoUrl.length).toBeGreaterThan(0);

      const logoStorageId = await helper.t.run(async (ctx) => {
        const org = await ctx.db.query("organizations").first();

        return org?.logoStorageId ?? null;
      });

      expect(logoStorageId).not.toBeNull();

      const removedIcon = z.object({ iconUrl: z.null(), logoUrl: z.string() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "remove_organization_icon",
            arguments: {},
          }),
        ),
      );

      expect(removedIcon.iconUrl).toBeNull();

      const removedLogo = z.object({ iconUrl: z.null(), logoUrl: z.null() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "remove_organization_logo",
            arguments: {},
          }),
        ),
      );

      expect(removedLogo.logoUrl).toBeNull();

      const removedLogoAgain = z.object({ logoUrl: z.null() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "remove_organization_logo",
            arguments: {},
          }),
        ),
      );

      expect(removedLogoAgain.logoUrl).toBeNull();

      const afterCleanup = await helper.t.run(async (ctx) => ({
        iconDeleted: iconState.secondId ? !(await ctx.storage.get(iconState.secondId)) : false,
        logoDeleted: logoStorageId ? !(await ctx.storage.get(logoStorageId)) : false,
        audits: await ctx.db.query("auditLog").collect(),
      }));

      expect(afterCleanup.iconDeleted).toBe(true);
      expect(afterCleanup.logoDeleted).toBe(true);
      expect(afterCleanup.audits).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            action: "Set organisation icon",
            via: { kind: "mcp", clientName: "Test assistant" },
          }),
          expect.objectContaining({
            action: "Set organisation logo",
            via: { kind: "mcp", clientName: "Test assistant" },
          }),
          expect.objectContaining({
            action: "Removed organisation icon",
            via: { kind: "mcp", clientName: "Test assistant" },
          }),
          expect.objectContaining({
            action: "Removed organisation logo",
            via: { kind: "mcp", clientName: "Test assistant" },
          }),
        ]),
      );
    } finally {
      await admin.close();
    }
  });

  it("maps invalid sources, unsupported types, oversized images, private URLs, and missing events to isError without leaking storage", async () => {
    const helper = await createMcpTestHelper();

    const { eventId, deletedEventId } = await helper.t.run(async (ctx) => {
      const org = await ctx.db.query("organizations").first();

      if (!org) throw new Error("Organisation missing");

      const live = await insertEvent(ctx, { orgId: org._id, slug: "error-test-event" });
      const deleted = await insertEvent(ctx, { orgId: org._id, slug: "deleted-event" });
      await ctx.db.delete("events", deleted._id);

      return { eventId: live._id, deletedEventId: deleted._id };
    });

    const admin = await helper.connect({ role: "admin", scope: "read manage offline_access" });

    try {
      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: { eventId, base64: "", url: "" },
          }),
        ),
      ).toContain("Provide either base64 image data or an https url");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: {
              eventId,
              base64: toBase64(TINY_PNG),
              url: "https://cdn.example.com/banner.png",
            },
          }),
        ),
      ).toContain("not both");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: { eventId, base64: "%%%not-base64%%%" },
          }),
        ),
      ).toBe("The image data is not valid base64. Check it and try again.");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: { eventId, base64: `data:image/png,${toBase64(TINY_PNG)}` },
          }),
        ),
      ).toBe(
        "The image data URI is not base64-encoded. Send raw base64 or a data URI with ;base64.",
      );

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: { eventId, base64: "   " },
          }),
        ),
      ).toBe("The image is empty. Use another image.");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: {
              eventId,
              base64: toBase64(
                new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"),
              ),
            },
          }),
        ),
      ).toBe("Use a WebP, PNG or JPEG image.");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_organization_icon",
            arguments: { base64: toBase64(createPngOfSize(ICON_MAX_BYTES + 1)) },
          }),
        ),
      ).toBe("Organisation icon must be under 512 KB. Use a smaller image.");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_organization_logo",
            arguments: { base64: toBase64(createPngOfSize(LOGO_MAX_BYTES + 1)) },
          }),
        ),
      ).toBe("Organisation logo must be under 4 MB. Use a smaller image.");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: {
              eventId,
              base64: toBase64(createPngOfSize(EVENT_IMAGE_MAX_BYTES + 1)),
            },
          }),
        ),
      ).toBe("Event image must be under 4 MB. Use a smaller image.");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: { eventId, url: "http://cdn.example.com/banner.png" },
          }),
        ),
      ).toBe("Use an https image URL.");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: { eventId, url: "not a url" },
          }),
        ),
      ).toBe("The image URL is not a valid URL. Check it and try again.");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: { eventId, url: urlWithCredentials("https://cdn.example.com/banner.png") },
          }),
        ),
      ).toBe("Remove the username and password from the image URL.");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: { eventId, url: "https://10.0.0.1/banner.png" },
          }),
        ),
      ).toContain("public address");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_organization_icon",
            arguments: { url: "https://127.0.0.1/icon.png" },
          }),
        ),
      ).toContain("public address");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_organization_logo",
            arguments: { url: "https://169.254.169.254/logo.png" },
          }),
        ),
      ).toContain("public address");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_image",
            arguments: { eventId: deletedEventId, base64: toBase64(TINY_PNG) },
          }),
        ),
      ).toContain("Event not found");

      const leakedStorageCount = await helper.t.run(
        async (ctx) => (await ctx.db.system.query("_storage").collect()).length,
      );

      expect(leakedStorageCount).toBe(0);
    } finally {
      await admin.close();
    }
  });

  it("accepts an exact 4 MB base64-encoded image over POST /mcp whose JSON body exceeds 5 MB", async () => {
    const helper = await createMcpTestHelper();
    const conn = await helper.connect({ role: "admin", scope: "read manage offline_access" });
    await conn.close();

    const httpHandler = helper.createHttpHandler();
    const maxSizeLogo = createPngOfSize(LOGO_MAX_BYTES);
    const encoded = toBase64(maxSizeLogo);

    const requestBody = JSON.stringify({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "set_organization_logo", arguments: { base64: encoded } },
    });

    expect(requestBody.length).toBeGreaterThan(5 * 1024 * 1024);

    const response = await httpHandler(
      new Request(`${APP_URL}/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${conn.accessToken}`,
        },
        body: requestBody,
      }),
    );

    expect(response.status).toBe(200);

    const payload = z
      .object({
        result: z.object({
          isError: z.boolean().optional(),
          structuredContent: z.object({ logoUrl: z.string() }),
        }),
      })
      .parse(await response.json());

    expect(payload.result.isError).not.toBe(true);
    expect(payload.result.structuredContent.logoUrl.length).toBeGreaterThan(0);

    const storedMeta = await helper.t.run(async (ctx) => {
      const org = await ctx.db.query("organizations").first();

      return org?.logoStorageId ? await ctx.db.system.get("_storage", org.logoStorageId) : null;
    });

    expect(storedMeta?.size).toBe(maxSizeLogo.byteLength);
  });

  it("direct Convex action calls enforce manage scope and permissions", async () => {
    const helper = await createMcpTestHelper();
    const adminRead = await helper.connect({ role: "admin", scope: "read offline_access" });

    const helperManage = await helper.connect({
      role: "helper",
      scope: "read manage offline_access",
    });

    try {
      await expect(
        callerFor(helper.t, adminRead.accessToken).action(api.mcpImages.setOrganizationIcon, {
          source: { kind: "bytes", data: TINY_PNG.slice().buffer },
        }),
      ).rejects.toThrow("only given read access");

      await expect(
        callerFor(helper.t, helperManage.accessToken).action(api.mcpImages.setOrganizationIcon, {
          source: { kind: "bytes", data: TINY_PNG.slice().buffer },
        }),
      ).rejects.toThrow("do not have permission");
    } finally {
      await adminRead.close();
      await helperManage.close();
    }
  });
});
