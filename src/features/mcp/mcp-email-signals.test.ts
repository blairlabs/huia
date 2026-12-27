import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import type { Id } from "@/convex/_generated/dataModel";
import type { MutationCtx } from "@/convex/_generated/server";
import { addRegistrationCounts } from "@/convex/lib/registrationCounts";
import { personIndexFields } from "@/convex/lib/tablePages";
import { insertEvent, insertRegistration } from "@/convex/test/huiaFixtures.testHelper";
import { createMcpTestHelper, preloadMcpTestModules } from "@/features/mcp/mcp-test-helper";
import type { McpTestHelper } from "@/features/mcp/mcp-test-helper";

const textContentSchema = z.tuple([z.object({ type: z.literal("text"), text: z.string() })]);

function structuredResult(result: {
  readonly isError?: boolean;
  readonly content: unknown;
  readonly structuredContent?: unknown;
}) {
  expect(result.isError ? textContentSchema.parse(result.content)[0].text : null).toBeNull();

  return result.structuredContent;
}

async function insertWaitlistEntries(
  ctx: MutationCtx,
  eventId: Id<"events">,
  emails: readonly string[],
): Promise<Id<"waitlistEntries">[]> {
  const ids: Id<"waitlistEntries">[] = [];

  for (const email of emails) {
    ids.push(
      await ctx.db.insert("waitlistEntries", {
        eventId,
        name: email,
        email,
        ...personIndexFields(email, email),
        updatedAt: Date.now(),
      }),
    );
  }

  await addRegistrationCounts(ctx, eventId, { waitlistCount: emails.length });

  return ids;
}

async function seedEvent(
  helper: McpTestHelper,
  status: "open" | "closed",
  waitlistEmails: readonly string[] = [],
  registrations = 0,
) {
  return await helper.t.run(async (ctx) => {
    const org = await ctx.db.query("organizations").first();

    if (!org) throw new Error("Organisation missing");
    const event = await insertEvent(ctx, { orgId: org._id, status });

    for (let index = 0; index < registrations; index += 1) {
      await insertRegistration(ctx, { event, email: `participant${index}@example.com` });
    }

    const entryIds = await insertWaitlistEntries(ctx, event._id, waitlistEmails);

    return { eventId: event._id, entryIds };
  });
}

const emailsQueuedSchema = z.object({ emailsQueued: z.number() });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("MCP tools report the emails they queue", () => {
  beforeAll(preloadMcpTestModules);

  it("set_event_status to open reports the un-notified Waitlist entries it queued", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect();

    const seeded = await seedEvent(helper, "closed", [
      "a@example.com",
      "b@example.com",
      "c@example.com",
    ]);

    try {
      const opened = emailsQueuedSchema.extend({ status: z.literal("open") }).parse(
        structuredResult(
          await admin.client.callTool({
            name: "set_event_status",
            arguments: { eventId: seeded.eventId, from: "closed", status: "open" },
          }),
        ),
      );

      expect(opened.emailsQueued).toBe(3);

      const closed = emailsQueuedSchema.parse(
        structuredResult(
          await admin.client.callTool({
            name: "set_event_status",
            arguments: { eventId: seeded.eventId, from: "open", status: "closed" },
          }),
        ),
      );

      expect(closed.emailsQueued).toBe(0);
    } finally {
      await admin.close();
    }
  });

  it("update_waitlist_entry on an Open Event returns the entry already queued", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect();
    const seeded = await seedEvent(helper, "open", ["old@example.com"]);
    const [entryId] = seeded.entryIds;

    try {
      const updated = emailsQueuedSchema.extend({ notificationStatus: z.string() }).parse(
        structuredResult(
          await admin.client.callTool({
            name: "update_waitlist_entry",
            arguments: { entryId, email: "new@example.com" },
          }),
        ),
      );

      expect(updated).toMatchObject({ notificationStatus: "queued", emailsQueued: 1 });

      const renamed = emailsQueuedSchema.parse(
        structuredResult(
          await admin.client.callTool({
            name: "update_waitlist_entry",
            arguments: { entryId, name: "Renamed" },
          }),
        ),
      );

      expect(renamed.emailsQueued).toBe(0);
    } finally {
      await admin.close();
    }
  });

  it("import_waitlist on an Open Event queues every imported entry in the same call", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect();
    const seeded = await seedEvent(helper, "open");

    try {
      const imported = emailsQueuedSchema
        .extend({ created: z.array(z.object({ notificationStatus: z.string() })) })
        .parse(
          structuredResult(
            await admin.client.callTool({
              name: "import_waitlist",
              arguments: {
                eventId: seeded.eventId,
                rows: [
                  { name: "Ana", email: "ana@example.com" },
                  { name: "Bo", email: "bo@example.com" },
                ],
              },
            }),
          ),
        );

      expect(imported.emailsQueued).toBe(2);

      expect(imported.created.map((row) => row.notificationStatus)).toEqual(["queued", "queued"]);
    } finally {
      await admin.close();
    }
  });

  it("import_registrations reports one queued email per created Registration when sendConfirmationEmails is set", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect();
    const seeded = await seedEvent(helper, "open");

    try {
      const rows = [
        { attendeeName: "Ana", attendeeEmail: "ana@example.com" },
        { attendeeName: "Bo", attendeeEmail: "bo@example.com" },
      ];

      const sent = emailsQueuedSchema.parse(
        structuredResult(
          await admin.client.callTool({
            name: "import_registrations",
            arguments: { eventId: seeded.eventId, rows, sendConfirmationEmails: true },
          }),
        ),
      );

      expect(sent.emailsQueued).toBe(2);

      const silent = emailsQueuedSchema.parse(
        structuredResult(
          await admin.client.callTool({
            name: "import_registrations",
            arguments: {
              eventId: seeded.eventId,
              rows: [{ attendeeName: "Cy", attendeeEmail: "cy@example.com" }],
            },
          }),
        ),
      );

      expect(silent.emailsQueued).toBe(0);
    } finally {
      await admin.close();
    }
  });

  it("send_campaign reports the recipients of an immediate send and nothing for a scheduled one", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect();
    const seeded = await seedEvent(helper, "open", ["waiting@example.com"], 2);

    try {
      const immediate = emailsQueuedSchema
        .extend({ status: z.literal("sending"), recipientCount: z.number() })
        .parse(
          structuredResult(
            await admin.client.callTool({
              name: "send_campaign",
              arguments: { eventId: seeded.eventId, subject: "Hello", body: "Doors at 6pm." },
            }),
          ),
        );

      expect(immediate).toMatchObject({ recipientCount: 2, emailsQueued: 2 });

      const scheduled = emailsQueuedSchema.parse(
        structuredResult(
          await admin.client.callTool({
            name: "send_campaign",
            arguments: {
              eventId: seeded.eventId,
              subject: "Reminder",
              body: "Tomorrow.",
              scheduledFor: Date.now() + 3_600_000,
            },
          }),
        ),
      );

      expect(scheduled.emailsQueued).toBe(0);
    } finally {
      await admin.close();
    }
  });

  it("resend_confirmation reports queued for a queued email and sent for a dated Event's direct send, one email either way", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect();

    const registrationIds = await helper.t.run(async (ctx) => {
      const org = await ctx.db.query("organizations").first();

      if (!org) throw new Error("Organisation missing");
      const undated = await insertEvent(ctx, { orgId: org._id });
      const dated = await insertEvent(ctx, { orgId: org._id });

      await ctx.db.patch("events", dated._id, { startDate: Date.UTC(2027, 2, 20) });
      const datedEvent = await ctx.db.get("events", dated._id);

      if (!datedEvent) throw new Error("Event missing");

      return {
        undated: (await insertRegistration(ctx, { event: undated })).registration._id,
        dated: (await insertRegistration(ctx, { event: datedEvent })).registration._id,
      };
    });

    try {
      for (const [registrationId, status] of [
        [registrationIds.undated, "queued"],
        [registrationIds.dated, "sent"],
      ] as const) {
        expect(
          structuredResult(
            await admin.client.callTool({
              name: "resend_confirmation",
              arguments: { registrationId },
            }),
          ),
        ).toEqual({ registrationId, status, emailsQueued: 1 });
      }
    } finally {
      await admin.close();
    }
  });
});
