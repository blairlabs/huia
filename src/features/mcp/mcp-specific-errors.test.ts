import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { insertEvent, insertRegistration } from "@/convex/test/huiaFixtures.testHelper";
import { createMcpTestHelper, preloadMcpTestModules } from "@/features/mcp/mcp-test-helper";
import { McpConvexCallFailed } from "@/features/mcp/mcp-convex-client";
import { MAX_PARTICIPANT_FIELDS } from "@/shared/limits";
import {
  READ_TOOL_ANNOTATIONS,
  defineMcpTool,
  mcpId,
  mcpToolSuccess,
} from "@/features/mcp/mcp-tool-helpers";
import { serverLogLines } from "@/lib/server-log-test-helper";

const MALFORMED_ID = "doesnotexist123";

const failingTool = defineMcpTool({
  name: "fail_unexpectedly",
  title: "Fail unexpectedly",
  description: "Fails a Convex call without a ConvexError.",
  scope: "read",
  permission: "org:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({ eventId: mcpId() }),
  outputSchema: z.object({}),
  fallbackError: "Could not fail gracefully.",
  ids: { eventId: "events" },
  handler: () =>
    Promise.reject(
      new McpConvexCallFailed({
        operation: "mutation",
        functionName: "events:update",
        reason: "RequestFailed",
        message:
          "MCP Convex call failed without a message for the caller (mutation events:update). Inspect the cause in the server log, then retry the tool call.",
        cause: new Error("[CONVEX M(events:update)] [Request ID: 1a2b] Server Error"),
      }),
    ),
});

const defectTool = defineMcpTool({
  name: "hit_defect",
  title: "Hit defect",
  description: "Throws an error that did not come from a Convex call.",
  scope: "read",
  permission: "org:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({ eventId: mcpId() }),
  outputSchema: z.object({}),
  fallbackError: "Could not survive the defect.",
  ids: { eventId: "events" },
  handler: () => Promise.reject(new Error("Internal invariant violated")),
});

const invalidOutputTool = defineMcpTool({
  name: "answer_wrongly",
  title: "Answer wrongly",
  description: "Returns a result that does not match its output schema.",
  scope: "read",
  permission: "org:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({}),
  outputSchema: z.object({ event: z.object({ name: z.string() }) }),
  fallbackError: "Could not answer.",
  handler: () => Promise.resolve(mcpToolSuccess({ event: { name: 12 } })),
});

async function setUp() {
  const helper = await createMcpTestHelper();
  const admin = await helper.connect({ extraTools: [failingTool, defectTool, invalidOutputTool] });

  const seeded = await helper.t.run(async (ctx) => {
    const org = await ctx.db.query("organizations").first();

    if (!org) throw new Error("Organisation missing");

    const event = await insertEvent(ctx, { orgId: org._id, status: "open" });
    const { registration } = await insertRegistration(ctx, { event });

    return { eventId: event._id, registrationId: registration._id };
  });

  return { admin, ...seeded };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("MCP specific errors", () => {
  beforeAll(preloadMcpTestModules);

  it("names the missing entity and argument for each eval report §3.3 example", async () => {
    const { admin, registrationId } = await setUp();

    try {
      const cases = [
        [
          "update_event",
          { eventId: MALFORMED_ID, name: "Renamed" },
          "Event not found (eventId). Check the id and try again.",
        ],
        [
          "update_participant_field",
          { fieldId: MALFORMED_ID, label: "Size" },
          "Participant field not found (fieldId). Check the id and try again.",
        ],
        [
          "duplicate_event",
          { eventId: MALFORMED_ID, name: "Copy" },
          "Event not found (eventId). Check the id and try again.",
        ],
        [
          "delete_event",
          { eventId: MALFORMED_ID },
          "Event not found (eventId). Check the id and try again.",
        ],
        [
          "list_registrations",
          { eventId: MALFORMED_ID },
          "Event not found (eventId). Check the id and try again.",
        ],
        [
          "import_registrations",
          {
            eventId: MALFORMED_ID,
            rows: [{ attendeeName: "Ada", attendeeEmail: "a@example.com" }],
          },
          "Event not found (eventId). Check the id and try again.",
        ],
        [
          "resend_confirmation",
          { registrationId: MALFORMED_ID },
          "Registration not found (registrationId). Check the id and try again.",
        ],
        [
          "delete_registration",
          { registrationId: MALFORMED_ID },
          "Registration not found (registrationId). Check the id and try again.",
        ],
        [
          "decide_disputed_ticket",
          { ticketId: MALFORMED_ID, decision: "void" },
          "Ticket not found (ticketId). Check the id and try again.",
        ],
        [
          "set_discount_code_active",
          { discountCodeId: MALFORMED_ID, active: false },
          "Discount code not found (discountCodeId). Check the id and try again.",
        ],
        [
          "update_event",
          { eventId: registrationId, name: "Renamed" },
          "Event not found (eventId). Check the id and try again.",
        ],
        [
          "update_event",
          { eventId: "", name: "Renamed" },
          "Event not found (eventId). Check the id and try again.",
        ],
      ] as const;

      for (const [name, args, message] of cases) {
        expect(await admin.errorText(name, args)).toBe(message);
      }
    } finally {
      await admin.close();
    }
  });

  it("names the position of a missing id in a list", async () => {
    const { admin, eventId } = await setUp();

    try {
      const field = z
        .object({ id: z.string() })
        .parse(
          await admin.result("create_participant_field", { eventId, label: "Diet", type: "text" }),
        );

      expect(
        await admin.errorText("reorder_participant_fields", {
          eventId,
          fieldIds: [field.id, MALFORMED_ID],
        }),
      ).toBe("Participant field not found (fieldIds[1]). Check the id and try again.");

      expect(
        await admin.errorText("reorder_participant_fields", {
          eventId,
          fieldIds: Array.from({ length: MAX_PARTICIPANT_FIELDS + 1 }, () => field.id),
        }),
      ).toContain("fieldIds");
    } finally {
      await admin.close();
    }
  });

  it("keeps the fallback for an unexpected failure when every id resolves, and logs it once", async () => {
    const { admin, eventId } = await setUp();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      expect(await admin.errorText("fail_unexpectedly", { eventId })).toBe(
        "Could not fail gracefully.",
      );
      expect(await admin.errorText("fail_unexpectedly", { eventId: MALFORMED_ID })).toBe(
        "Event not found (eventId). Check the id and try again.",
      );
      expect(serverLogLines(logged)).toEqual([
        expect.objectContaining({
          message: "MCP tool Convex call failed",
          route: "/mcp",
          method: "POST",
          status: 200,
          tool: "fail_unexpectedly",
          functionName: "events:update",
          convexRequestId: "1a2b",
        }),
      ]);
    } finally {
      logged.mockRestore();
      await admin.close();
    }
  });

  it("logs a result that does not match the tool's output schema, without its values", async () => {
    const { admin } = await setUp();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      expect(await admin.errorText("answer_wrongly", {})).toContain("Output validation error");
      expect(serverLogLines(logged)).toEqual([
        {
          level: "error",
          severity: "ERROR",
          message: "MCP tool returned an invalid result",
          route: "/mcp",
          method: "POST",
          status: 200,
          tool: "answer_wrongly",
          issuePaths: ["event.name"],
        },
      ]);
    } finally {
      logged.mockRestore();
      await admin.close();
    }
  });

  it("logs a defect and shows the fallback without looking up ids", async () => {
    const { admin } = await setUp();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      expect(await admin.errorText("hit_defect", { eventId: MALFORMED_ID })).toBe(
        "Could not survive the defect.",
      );
      expect(serverLogLines(logged)).toEqual([
        expect.objectContaining({
          message: "MCP tool failed unexpectedly",
          route: "/mcp",
          method: "POST",
          status: 200,
          tool: "hit_defect",
          errorMessages: ["Internal invariant violated"],
        }),
      ]);
    } finally {
      logged.mockRestore();
      await admin.close();
    }
  });

  it("lists the missing and unexpected ids when a reorder doesn't match", async () => {
    const { admin, eventId } = await setUp();

    try {
      const session = z
        .object({ checkInSessions: z.array(z.object({ id: z.string() })) })
        .parse(await admin.result("create_check_in_session", { eventId, name: "Day 2" }));

      const [day1, day2] = session.checkInSessions.map(({ id }) => id);

      expect(
        await admin.errorText("reorder_check_in_sessions", {
          eventId,
          sessionIds: [day2, "gone"],
        }),
      ).toBe(
        `sessionIds must list every check-in session once: missing [${day1}]; unexpected [gone]`,
      );
    } finally {
      await admin.close();
    }
  });

  it("refuses an update that names no field to change", async () => {
    const { admin, registrationId } = await setUp();

    try {
      const refusals = {
        discountCode: await admin.errorText("update_discount_code", { discountCodeId: "code" }),
        organization: await admin.errorText("update_organization", {}),
        participantField: await admin.errorText("update_participant_field", {
          fieldId: "field",
          optionsRevision: 0,
        }),
        registration: await admin.errorText("update_registration", { registrationId }),
        waitlistEntry: await admin.errorText("update_waitlist_entry", { entryId: "entry" }),
      };

      expect(refusals).toEqual({
        discountCode: "Provide at least one discount code field to update.",
        organization: "Provide at least one organisation field to update.",
        participantField: "Provide at least one participant field property to update.",
        registration: "Provide at least one registration field to update.",
        waitlistEntry: "Provide name or email to update.",
      });
    } finally {
      await admin.close();
    }
  });

  it("refuses to page the targets of an audit entry that has none to page", async () => {
    const { admin, eventId } = await setUp();

    try {
      await admin.result("update_event", { eventId, name: "Renamed" });

      const entry = z
        .object({
          items: z.array(z.object({ id: z.string(), paginatedTargets: z.literal(false) })),
        })
        .parse(await admin.result("search_audit_log", { limit: 1 })).items[0];

      expect(await admin.errorText("list_audit_log_targets", { entryId: entry?.id })).toBe(
        "This audit entry has no paginated targets",
      );

      expect(await admin.errorText("fetch", { type: "event" })).toBe(
        "Provide an id to fetch an event.",
      );
    } finally {
      await admin.close();
    }
  });
});
