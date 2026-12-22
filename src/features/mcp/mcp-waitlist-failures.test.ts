import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { api, internal } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { personIndexFields } from "@/convex/lib/tablePages";
import { insertEvent } from "@/convex/test/huiaFixtures";
import { createMcpTestHelper, preloadMcpTestModules } from "@/features/mcp/mcp-test-helper";
import type { ConnectedMcpClient, McpTestHelper } from "@/features/mcp/mcp-test-helper";
import { buildWaitlistCsv } from "@/features/waitlist/waitlist-csv";

const EMAIL = "ana@example.com";
const QUEUED_AT = 2_000;

const failureOutputSchema = z.object({
  notificationStatus: z.string(),
  notificationError: z.string().nullable(),
});

async function seedEntry(
  helper: McpTestHelper,
  notification: Partial<Pick<Doc<"waitlistEntries">, "notificationQueuedAt" | "notificationError">>,
) {
  return await helper.t.run(async (ctx) => {
    const org = await ctx.db.query("organizations").first();
    const admin = await ctx.db.query("users").first();

    if (!org || !admin) throw new Error("Organisation or Admin missing");
    const event = await insertEvent(ctx, { orgId: org._id, status: "open" });

    const entryId = await ctx.db.insert("waitlistEntries", {
      eventId: event._id,
      name: "Ana",
      email: EMAIL,
      ...personIndexFields("Ana", EMAIL),
      ...notification,
      updatedAt: 1_000,
    });

    await ctx.db.patch("events", event._id, { waitlistCount: 1 });

    return { eventId: event._id, entryId, identity: { subject: admin.subject } };
  });
}

/** Read the entry's failure from the CSV export and from both MCP tools that return Waitlist Entries. */
async function readFailure(
  helper: McpTestHelper,
  admin: ConnectedMcpClient,
  seeded: Awaited<ReturnType<typeof seedEntry>>,
) {
  const exported = await helper.t.withIdentity(seeded.identity).query(api.waitlist.exportPage, {
    eventId: seeded.eventId,
    paginationOpts: { numItems: 10, cursor: null },
  });

  const listed = await admin.client.callTool({
    name: "list_waitlist",
    arguments: { eventId: seeded.eventId },
  });

  const fetched = await admin.client.callTool({
    name: "fetch",
    arguments: { type: "waitlist_entry", id: seeded.entryId },
  });

  return {
    csvError: buildWaitlistCsv(exported.page, "UTC", { includeHeader: false }).split(",").at(-1),
    listed: z.object({ items: z.array(failureOutputSchema) }).parse(listed.structuredContent).items,
    fetched: z.object({ item: failureOutputSchema }).parse(fetched.structuredContent).item,
  };
}

function failedOutput(message: string) {
  const output = { notificationStatus: "failed", notificationError: message };

  return { csvError: message, listed: [output], fetched: output };
}

async function storedEntry(helper: McpTestHelper, entryId: Id<"waitlistEntries">) {
  return await helper.t.run(async (ctx) => await ctx.db.get("waitlistEntries", entryId));
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("Waitlist notification failures", () => {
  beforeAll(preloadMcpTestModules, 30_000);

  it.each([
    {
      reason: "email-not-configured",
      message: "Email delivery is not configured",
      apiKey: "",
      cloudUrl: "https://example.convex.cloud",
      suppression: null,
      sendStatus: "fulfilled",
    },
    {
      reason: "email-not-queued",
      message: "Email could not be queued",
      apiKey: "re_test",
      cloudUrl: "https://example.convex.cloud",
      suppression: null,
      sendStatus: "rejected",
    },
    {
      reason: "email-suppressed-bounce",
      message: "Email not sent: this address bounced permanently",
      apiKey: "",
      cloudUrl: "http://127.0.0.1:3210",
      suppression: "hard_bounce",
      sendStatus: "fulfilled",
    },
    {
      reason: "email-suppressed-complaint",
      message: "Email not sent: this address marked an earlier email as spam",
      apiKey: "",
      cloudUrl: "http://127.0.0.1:3210",
      suppression: "complaint",
      sendStatus: "fulfilled",
    },
  ] as const)(
    "stores $reason when the send fails and explains it in the CSV and MCP",
    async ({ reason, message, apiKey, cloudUrl, suppression, sendStatus }) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const helper = await createMcpTestHelper();
      const admin = await helper.connect();
      const seeded = await seedEntry(helper, { notificationQueuedAt: QUEUED_AT });

      if (suppression !== null) {
        await helper.t.run(
          async (ctx) =>
            await ctx.db.insert("emailSuppressions", { address: EMAIL, reason: suppression }),
        );
      }

      vi.stubEnv("CONVEX_CLOUD_URL", cloudUrl);
      vi.stubEnv("RESEND_API_KEY", apiKey);

      try {
        const [send] = await Promise.allSettled([
          helper.t.action(internal.communications.emails.sendWaitlistOpen, {
            entryId: seeded.entryId,
            reason: "registration-opened",
            notificationQueuedAt: QUEUED_AT,
          }),
        ]);

        expect(send.status).toBe(sendStatus);

        const stored = await storedEntry(helper, seeded.entryId);

        expect(stored?.notificationFailure).toEqual({ reason });
        expect(stored).not.toHaveProperty("notificationError");
        expect(await readFailure(helper, admin, seeded)).toEqual(failedOutput(message));
      } finally {
        await admin.close();
      }
    },
  );

  it("reads an entry with only the legacy error as not queued, then clears it when the email changes", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect();
    const seeded = await seedEntry(helper, { notificationError: "Old stored text" });

    try {
      expect(await readFailure(helper, admin, seeded)).toEqual(
        failedOutput("Email could not be queued"),
      );

      await helper.t
        .withIdentity(seeded.identity)
        .mutation(api.waitlist.update, { entryId: seeded.entryId, email: "new@example.com" });

      const stored = await storedEntry(helper, seeded.entryId);

      expect(stored?.notificationQueuedAt).toBeTypeOf("number");
      expect(stored).not.toHaveProperty("notificationError");
      expect(stored).not.toHaveProperty("notificationFailure");
    } finally {
      await admin.close();
    }
  });
});
