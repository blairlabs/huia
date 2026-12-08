import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { insertEvent, insertRegistration } from "@/convex/test/huiaFixtures";
import { APP_URL } from "@/convex/test/mcpOAuth";
import { createMcpTestHelper } from "@/features/mcp/mcp-test-helper";
import { DISCOUNT_CODE_PATTERN, DISCOUNT_VALUE_MESSAGE } from "@/shared/discount-codes";
import { googleCalendarUrl } from "@/shared/event-calendar-links";
import { eventSchedule, TIME_OF_DAY_MESSAGE } from "@/shared/event-schedule";
import { PAID_TICKET_PRICE_MESSAGE } from "@/shared/events";
import { MIN_CHARGE_CENTS } from "@/shared/limits";
import { PLACE_QUERY_TOO_SHORT_MESSAGE } from "@/shared/place-search";
import { plainTextToRichText, richTextToPlainText } from "@/shared/rich-text-plain-text";

const EXPECTED_ADMIN_WRITE_TOOL_ANNOTATIONS = {
  activate_check_in_session: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  archive_participant_field: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  cancel_scheduled_campaign: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  check_in: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
  create_check_in_session: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  create_discount_code: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  create_event: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  create_participant_field: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  decide_disputed_ticket: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  delete_check_in_session: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  delete_discount_code: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  delete_event: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  delete_registration: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  delete_waitlist_entry: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  duplicate_event: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  import_registrations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  import_waitlist: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  list_disputed_tickets: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  rename_check_in_session: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  reorder_check_in_sessions: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  reorder_participant_fields: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  resend_confirmation: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  restore_participant_field: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  search_door_list: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  send_campaign: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  set_discount_code_active: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  set_event_location: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  set_event_status: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  undo_check_in: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
  update_discount_code: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  update_event: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  update_organization: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  update_participant_field: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  update_registration: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  update_waitlist_entry: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
} as const;

const textContentSchema = z.array(z.object({ type: z.literal("text"), text: z.string() })).min(1);

const importRegistrationsResultSchema = z.object({
  imported: z.number(),
  failed: z.array(z.object({ rowNumber: z.number(), email: z.string(), reason: z.string() })),
  created: z.array(
    z.object({ rowNumber: z.number(), registrationId: z.string(), ticketId: z.string() }),
  ),
  updated: z.array(
    z.object({
      rowNumber: z.number(),
      registrationId: z.string(),
      ticketId: z.string().nullable(),
    }),
  ),
});

const importWaitlistResultSchema = z.object({
  imported: z.number(),
  failed: z.array(z.object({ rowNumber: z.number(), email: z.string(), reason: z.string() })),
  created: z.array(z.object({ rowNumber: z.number(), waitlistEntryId: z.string() })),
});

function assertStructuredAndJsonText(result: {
  readonly isError?: boolean;
  readonly content: unknown;
  readonly structuredContent?: unknown;
}) {
  expect(result.isError).not.toBe(true);
  const content = textContentSchema.parse(result.content);
  expect(result.structuredContent).toBeDefined();
  expect(JSON.parse(content[0].text)).toEqual(result.structuredContent);

  return result.structuredContent;
}

function assertIsErrorText(result: { readonly isError?: boolean; readonly content: unknown }) {
  expect(result.isError).toBe(true);

  return textContentSchema.parse(result.content)[0].text;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("plainTextToRichText", () => {
  it("converts paragraphs, single line breaks, and blank text into valid rich text documents", () => {
    const rich = plainTextToRichText("Line one\nLine two\n\nSecond paragraph");

    expect(rich).toEqual({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Line one" },
            { type: "hardBreak" },
            { type: "text", text: "Line two" },
          ],
        },
        {
          type: "paragraph",
          content: [{ type: "text", text: "Second paragraph" }],
        },
      ],
    });
    expect(richTextToPlainText(rich)).toBe("Line one\nLine two\n\nSecond paragraph");
    expect(plainTextToRichText("   \n\n  ")).toEqual({
      type: "doc",
      content: [{ type: "paragraph" }],
    });
  });
});

function usClockTower(city: string, longitude: number) {
  return {
    geometry: { coordinates: [longitude, 38] },
    properties: { name: "Clock Tower", city, country: "United States", countrycode: "US" },
  };
}

describe("MCP write tools", () => {
  it("gates write tools by role and scope, declares all annotations and output schemas, and enforces HTTP insufficient_scope", async () => {
    const helper = await createMcpTestHelper();
    const adminRead = await helper.connect({ role: "admin", scope: "read offline_access" });

    const adminManage = await helper.connect({
      role: "admin",
      scope: "read manage offline_access",
    });

    const helperRead = await helper.connect({ role: "helper", scope: "read offline_access" });

    const helperManage = await helper.connect({
      role: "helper",
      scope: "read manage offline_access",
    });

    const httpHandler = helper.createHttpHandler();

    try {
      const adminReadNames = new Set(
        (await adminRead.client.listTools()).tools.map((tool) => tool.name),
      );

      expect(adminReadNames.has("list_disputed_tickets")).toBe(true);
      expect(adminReadNames.has("search_door_list")).toBe(true);
      expect(adminReadNames.has("create_event")).toBe(false);
      expect(adminReadNames.has("check_in")).toBe(false);

      const adminManageTools = (await adminManage.client.listTools()).tools;
      const adminManageByName = new Map(adminManageTools.map((tool) => [tool.name, tool]));

      expect(JSON.stringify(adminManageTools)).not.toContain("phoneCountry");

      for (const [name, expectedAnnotations] of Object.entries(
        EXPECTED_ADMIN_WRITE_TOOL_ANNOTATIONS,
      )) {
        const tool = adminManageByName.get(name);
        expect(tool, `missing tool ${name}`).toBeDefined();
        expect(tool?.annotations, `wrong annotations on ${name}`).toEqual(expectedAnnotations);
        expect(tool?.outputSchema, `missing outputSchema on ${name}`).toBeDefined();
      }

      expect(
        z
          .object({ properties: z.object({ code: z.object({ pattern: z.string() }) }) })
          .parse(adminManageByName.get("create_discount_code")?.inputSchema).properties.code
          .pattern,
      ).toBe(DISCOUNT_CODE_PATTERN.source);

      expect(
        z
          .object({ properties: z.object({ ticketPriceCents: z.looseObject({}) }) })
          .parse(adminManageByName.get("update_event")?.inputSchema).properties.ticketPriceCents,
      ).toMatchObject({
        type: "integer",
        minimum: 0,
        anyOf: [{ const: 0 }, { minimum: MIN_CHARGE_CENTS }],
      });

      const helperReadNames = (await helperRead.client.listTools()).tools
        .map((tool) => tool.name)
        .toSorted();

      expect(helperReadNames).toEqual(["fetch", "list_events", "search_door_list"]);

      const helperManageNames = (await helperManage.client.listTools()).tools
        .map((tool) => tool.name)
        .toSorted();

      expect(helperManageNames).toEqual([
        "check_in",
        "fetch",
        "list_events",
        "search_door_list",
        "undo_check_in",
      ]);

      const adminReadWriteAttempt = await httpHandler(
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
            params: { name: "create_event", arguments: { name: "Blocked" } },
          }),
        }),
      );

      expect(adminReadWriteAttempt.status).toBe(403);
      expect(adminReadWriteAttempt.headers.get("www-authenticate")).toContain(
        'error="insufficient_scope"',
      );
      expect(adminReadWriteAttempt.headers.get("www-authenticate")).toContain('scope="manage"');

      const helperReadCheckInAttempt = await httpHandler(
        new Request(`${APP_URL}/mcp`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            authorization: `Bearer ${helperRead.accessToken}`,
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 2,
            method: "tools/call",
            params: { name: "check_in", arguments: { eventId: "e", ticketId: "t" } },
          }),
        }),
      );

      expect(helperReadCheckInAttempt.status).toBe(403);
      expect(helperReadCheckInAttempt.headers.get("www-authenticate")).toContain('scope="manage"');

      const helperReadAdminAttempt = await httpHandler(
        new Request(`${APP_URL}/mcp`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            authorization: `Bearer ${helperRead.accessToken}`,
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 3,
            method: "tools/call",
            params: { name: "create_event", arguments: { name: "Hidden" } },
          }),
        }),
      );

      expect(helperReadAdminAttempt.status).not.toBe(403);
    } finally {
      await adminRead.close();
      await adminManage.close();
      await helperRead.close();
      await helperManage.close();
    }
  });

  it("exercises Event lifecycle, update, duplicate, location search/set/clear, and Check-in session tools", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect({ role: "admin", scope: "read manage offline_access" });
    const originalFetch = globalThis.fetch;

    try {
      const created = z
        .object({
          id: z.string(),
          name: z.string(),
          status: z.literal("draft"),
          activeCheckInSessionId: z.string(),
          checkInSessions: z.array(z.object({ id: z.string(), name: z.string() })),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "create_event",
              arguments: { name: "Winter Meetup" },
            }),
          ),
        );

      expect(created.name).toBe("Winter Meetup");
      expect(created.checkInSessions).toHaveLength(1);

      expect(
        assertIsErrorText(
          await admin.client.callTool({ name: "create_event", arguments: { name: "   " } }),
        ),
      ).toContain("Name is required");

      expect(
        assertIsErrorText(
          await admin.client.callTool({ name: "update_event", arguments: { eventId: created.id } }),
        ),
      ).toContain("Provide at least one Event field");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_event",
            arguments: { eventId: created.id, name: "" },
          }),
        ),
      ).toContain("Name is required");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_event",
            arguments: { eventId: created.id, ticketPriceCents: MIN_CHARGE_CENTS - 1 },
          }),
        ),
      ).toContain(PAID_TICKET_PRICE_MESSAGE);

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_event",
            arguments: { eventId: created.id, slug: "" },
          }),
        ),
      ).toContain("URL slug is required");

      const updated = z
        .object({
          id: z.string(),
          name: z.string(),
          description: z.string().nullable(),
          ticketPriceCents: z.number(),
          capacity: z.number(),
          contactEmail: z.string().nullable(),
          waitlistConfirmationText: z.string().nullable(),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "update_event",
              arguments: {
                eventId: created.id,
                name: "Winter Meetup 2026",
                description: "Opening remarks\n\nLightning talks",
                ticketPriceCents: 2_000,
                capacity: 50,
                contactEmail: "events@wrenfield.example.org",
                waitlistConfirmationText: "We will notify you soon.",
              },
            }),
          ),
        );

      expect(updated.name).toBe("Winter Meetup 2026");
      expect(updated.description).toBe("Opening remarks\n\nLightning talks");
      expect(updated.ticketPriceCents).toBe(2_000);
      expect(updated.capacity).toBe(50);
      expect(updated.contactEmail).toBe("events@wrenfield.example.org");

      for (const field of ["description", "contactEmail", "waitlistConfirmationText"]) {
        expect(
          assertIsErrorText(
            await admin.client.callTool({
              name: "update_event",
              arguments: { eventId: created.id, [field]: "" },
            }),
          ),
        ).toContain("Pass null to clear this field");
      }

      const afterEmptyStrings = z
        .object({ item: z.object({ description: z.string(), contactEmail: z.string() }) })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "fetch",
              arguments: { type: "event", id: created.id },
            }),
          ),
        );

      expect(afterEmptyStrings.item).toEqual({
        description: "Opening remarks\n\nLightning talks",
        contactEmail: "events@wrenfield.example.org",
      });

      const clearedFields = z
        .object({
          description: z.string().nullable(),
          contactEmail: z.string().nullable(),
          waitlistConfirmationText: z.string().nullable(),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "update_event",
              arguments: {
                eventId: created.id,
                description: null,
                contactEmail: null,
                waitlistConfirmationText: null,
              },
            }),
          ),
        );

      expect(clearedFields).toEqual({
        description: null,
        contactEmail: null,
        waitlistConfirmationText: null,
      });

      const duplicated = z
        .object({ id: z.string(), name: z.string(), status: z.literal("draft") })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "duplicate_event",
              arguments: { eventId: created.id, name: "Winter Meetup Copy" },
            }),
          ),
        );

      expect(duplicated.id).not.toBe(created.id);
      expect(duplicated.name).toBe("Winter Meetup Copy");

      vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
        const url = input instanceof Request ? input.url : String(input);

        if (url.startsWith("https://photon.komoot.io/api/")) {
          if (url.includes("Nowhere+Land")) {
            return new Response(JSON.stringify({ features: [] }), { status: 200 });
          }

          if (url.includes("Clock+Tower")) {
            return new Response(
              JSON.stringify({
                features: [
                  usClockTower("Charlottesville", -78.5),
                  usClockTower("Boston", -71.06),
                  usClockTower("Denver", -104.99),
                  {
                    geometry: { coordinates: [174.7689, -36.8509] },
                    properties: {
                      name: "Clock Tower",
                      city: "Auckland",
                      country: "New Zealand",
                      countrycode: "NZ",
                    },
                  },
                ],
              }),
              { status: 200 },
            );
          }

          return new Response(
            JSON.stringify({
              features: [
                {
                  geometry: { coordinates: [174.7772, -41.2889] },
                  properties: { name: "Town Hall", city: "Wellington", country: "New Zealand" },
                },
                {
                  geometry: { coordinates: [174.7633, -36.8485] },
                  properties: { name: "Town Hall", city: "Auckland", country: "New Zealand" },
                },
              ],
            }),
            { status: 200 },
          );
        }

        return await originalFetch(input, init);
      });

      const searchedLocation = z
        .object({
          event: z.object({
            location: z.string().nullable(),
            latitude: z.number().nullable(),
            longitude: z.number().nullable(),
          }),
          matchedPlace: z.object({ label: z.string() }).nullable(),
          alternatives: z.array(z.object({ label: z.string() })),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "set_event_location",
              arguments: { eventId: created.id, query: "Town Hall", resultIndex: 1 },
            }),
          ),
        );

      expect(searchedLocation.matchedPlace?.label).toBe("Town Hall, Auckland, New Zealand");
      expect(searchedLocation.alternatives).toHaveLength(2);
      expect(searchedLocation.event.latitude).toBeCloseTo(-36.8485, 4);

      const clockTower = z
        .object({
          matchedPlace: z.object({ label: z.string() }),
          alternatives: z.array(z.object({ label: z.string() })),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "set_event_location",
              arguments: { eventId: created.id, query: "Clock Tower" },
            }),
          ),
        );

      expect(clockTower.matchedPlace.label).toBe("Clock Tower, Auckland, New Zealand");
      expect(clockTower.alternatives.map((place) => place.label)).toEqual([
        "Clock Tower, Auckland, New Zealand",
        "Clock Tower, Charlottesville, United States",
        "Clock Tower, Boston, United States",
      ]);

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_location",
            arguments: { eventId: created.id, query: "Clock Tower", resultIndex: 3 },
          }),
        ),
      ).toContain("resultIndex 3 is out of range for 3 location match(es).");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_location",
            arguments: { eventId: created.id, query: "Nowhere Land" },
          }),
        ),
      ).toContain("No matching locations found");

      const directLocation = z
        .object({
          event: z.object({
            location: z.string().nullable(),
            latitude: z.number().nullable(),
            longitude: z.number().nullable(),
          }),
          matchedPlace: z.null(),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "set_event_location",
              arguments: {
                eventId: created.id,
                location: "Wrenfield Community Hall",
                latitude: -41.29,
                longitude: 174.78,
              },
            }),
          ),
        );

      expect(directLocation.event.location).toBe("Wrenfield Community Hall");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_location",
            arguments: { eventId: created.id, query: "", location: "Wrenfield Community Hall" },
          }),
        ),
      ).toContain(PLACE_QUERY_TOO_SHORT_MESSAGE);
      expect(directLocation.event.latitude).toBe(-41.29);

      const clearedLocation = z
        .object({
          event: z.object({
            location: z.null(),
            latitude: z.null(),
            longitude: z.null(),
          }),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "set_event_location",
              arguments: { eventId: created.id, clear: true },
            }),
          ),
        );

      expect(clearedLocation.event.location).toBeNull();

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_location",
            arguments: { eventId: created.id, location: "" },
          }),
        ),
      ).toContain("Use clear: true to remove the Location");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_location",
            arguments: { eventId: created.id, clear: true, location: "Conflict" },
          }),
        ),
      ).toContain("Do not combine clear");

      const toWaitlist = z.object({ status: z.literal("waitlist") }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "set_event_status",
            arguments: { eventId: created.id, from: "draft", status: "waitlist" },
          }),
        ),
      );

      expect(toWaitlist.status).toBe("waitlist");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_status",
            arguments: { eventId: created.id, from: "draft", status: "open" },
          }),
        ),
      ).toContain("status has changed");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_status",
            arguments: { eventId: created.id, from: "waitlist", status: "closed" },
          }),
        ),
      ).toContain("Cannot change event status");

      const toOpen = z.object({ status: z.literal("open") }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "set_event_status",
            arguments: { eventId: created.id, from: "waitlist", status: "open" },
          }),
        ),
      );

      expect(toOpen.status).toBe("open");

      const addedSession = z
        .object({
          sessionId: z.string(),
          checkInSessions: z.array(z.object({ id: z.string(), name: z.string() })),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "create_check_in_session",
              arguments: { eventId: created.id, name: "Day 2" },
            }),
          ),
        );

      expect(addedSession.checkInSessions).toHaveLength(2);

      const renamedSession = z
        .object({
          checkInSessions: z.array(z.object({ id: z.string(), name: z.string() })),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "rename_check_in_session",
              arguments: {
                eventId: created.id,
                sessionId: addedSession.sessionId,
                name: "Sunday Morning",
              },
            }),
          ),
        );

      expect(
        renamedSession.checkInSessions.find((session) => session.id === addedSession.sessionId)
          ?.name,
      ).toBe("Sunday Morning");

      const reorderedSessions = z
        .object({
          checkInSessions: z.array(z.object({ id: z.string() })),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "reorder_check_in_sessions",
              arguments: {
                eventId: created.id,
                sessionIds: [addedSession.sessionId, created.activeCheckInSessionId],
              },
            }),
          ),
        );

      expect(reorderedSessions.checkInSessions[0]?.id).toBe(addedSession.sessionId);

      const activatedSession = z.object({ activeCheckInSessionId: z.string() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "activate_check_in_session",
            arguments: { eventId: created.id, sessionId: addedSession.sessionId },
          }),
        ),
      );

      expect(activatedSession.activeCheckInSessionId).toBe(addedSession.sessionId);

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "delete_check_in_session",
            arguments: {
              eventId: created.id,
              sessionId: addedSession.sessionId,
              expectedCheckedInCount: 5,
            },
          }),
        ),
      ).toContain("Check-in count changed");

      const deletedSession = z
        .object({
          activeCheckInSessionId: z.string(),
          checkInSessions: z.array(z.object({ id: z.string() })),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "delete_check_in_session",
              arguments: {
                eventId: created.id,
                sessionId: addedSession.sessionId,
                expectedCheckedInCount: 0,
              },
            }),
          ),
        );

      expect(deletedSession.checkInSessions).toHaveLength(1);
      expect(deletedSession.activeCheckInSessionId).toBe(created.activeCheckInSessionId);

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "delete_check_in_session",
            arguments: {
              eventId: created.id,
              sessionId: created.activeCheckInSessionId,
              expectedCheckedInCount: 0,
            },
          }),
        ),
      ).toContain("Cannot delete the only check-in session");

      const deletedDup = z.object({ eventId: z.string(), deleting: z.literal(true) }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "delete_event",
            arguments: { eventId: duplicated.id },
          }),
        ),
      );

      expect(deletedDup.deleting).toBe(true);

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "delete_event",
            arguments: { eventId: "invalid-id" },
          }),
        ),
      ).toBe("Could not delete the event.");
    } finally {
      await admin.close();
    }
  });

  it("rejects an Event slug another Event uses and names a free slug", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect({ role: "admin", scope: "read manage offline_access" });

    try {
      const createEvent = async (name: string) =>
        z
          .object({ id: z.string() })
          .parse(
            assertStructuredAndJsonText(
              await admin.client.callTool({ name: "create_event", arguments: { name } }),
            ),
          );

      await createEvent("Launch Night");
      const second = await createEvent("Summer Meetup");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_event",
            arguments: { eventId: second.id, slug: "launch-night" },
          }),
        ),
      ).toBe("launch-night is taken by another Event; launch-night-2 is free");
    } finally {
      await admin.close();
    }
  });

  it("narrows set_event_status to reachable target statuses and rejects same-status moves", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect({ role: "admin", scope: "read manage offline_access" });

    try {
      const { tools } = await admin.client.listTools();
      const setStatusTool = tools.find((tool) => tool.name === "set_event_status");

      const statusProperties = z
        .object({
          from: z.object({ enum: z.array(z.string()) }),
          status: z.object({ enum: z.array(z.string()) }),
        })
        .parse(setStatusTool?.inputSchema.properties);

      expect(statusProperties.from.enum).toEqual(["draft", "waitlist", "open", "closed"]);
      expect(statusProperties.status.enum).toEqual(["waitlist", "open", "closed"]);

      const created = z.object({ id: z.string() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "create_event",
            arguments: { name: "Spring Launch" },
          }),
        ),
      );

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_status",
            arguments: { eventId: created.id, from: "draft", status: "draft" },
          }),
        ),
      ).toMatch(/Invalid input|Invalid option|expected one of/i);

      assertStructuredAndJsonText(
        await admin.client.callTool({
          name: "set_event_status",
          arguments: { eventId: created.id, from: "draft", status: "open" },
        }),
      );

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "set_event_status",
            arguments: { eventId: created.id, from: "open", status: "open" },
          }),
        ),
      ).toBe("Event is already open");
    } finally {
      await admin.close();
    }
  });

  it("takes and returns Event dates as YYYY-MM-DD and times as HH:mm in the Organisation's Time zone", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect({ role: "admin", scope: "read manage offline_access" });

    await helper.t.run(async (ctx) => {
      const org = await ctx.db.query("organizations").first();

      if (!org) throw new Error("Organisation not found");

      await ctx.db.patch("organizations", org._id, { timeZone: "Pacific/Auckland" });
    });

    const scheduleSchema = z.object({
      id: z.string(),
      startDate: z.string().nullable(),
      endDate: z.string().nullable(),
      startTime: z.string().nullable(),
      endTime: z.string().nullable(),
    });

    type ScheduleArguments = Partial<
      Record<"startDate" | "endDate" | "startTime" | "endTime", string | number | null>
    >;

    const updateEvent = async (eventId: string, schedule: ScheduleArguments) =>
      await admin.client.callTool({ name: "update_event", arguments: { eventId, ...schedule } });

    const updatedSchedule = async (eventId: string, schedule: ScheduleArguments) =>
      scheduleSchema.parse(assertStructuredAndJsonText(await updateEvent(eventId, schedule)));

    const storedSchedule = async (eventId: string) =>
      await helper.t.run(async (ctx) => {
        const id = ctx.db.normalizeId("events", eventId);
        const event = id ? await ctx.db.get("events", id) : null;

        if (!event) throw new Error("Event not found");

        return eventSchedule(event);
      });

    try {
      const created = scheduleSchema.parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "create_event",
            arguments: { name: "Launch Night" },
          }),
        ),
      );

      const friday = await updatedSchedule(created.id, {
        startDate: "2027-03-20",
        startTime: "18:00",
        endTime: "21:30",
      });

      expect(friday).toEqual({
        id: created.id,
        startDate: "2027-03-20",
        endDate: null,
        startTime: "18:00",
        endTime: "21:30",
      });

      const stored = {
        startDate: 1_805_500_800_000,
        endDate: undefined,
        startTime: 1080,
        endTime: 1290,
      };

      expect(await storedSchedule(created.id)).toEqual(stored);

      expect(
        new URL(
          googleCalendarUrl({
            title: "Launch Night",
            schedule: stored,
            timeZone: "Pacific/Auckland",
          }),
        ).searchParams.get("dates"),
      ).toBe("20270320T050000Z/20270320T083000Z");

      const fetched = z.object({ item: scheduleSchema }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "fetch",
            arguments: { type: "event", id: created.id },
          }),
        ),
      );

      expect(fetched.item).toEqual(friday);

      const listed = z
        .object({ items: z.array(scheduleSchema) })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({ name: "list_events", arguments: {} }),
          ),
        );

      expect(listed.items.find((event) => event.id === created.id)).toEqual(friday);

      for (const [field, value, message] of [
        ["startDate", 1_805_544_000_000, "expected string"],
        ["startDate", "2027-02-30", "Enter a real date as YYYY-MM-DD"],
        ["endDate", "20-03-2027", "Enter a real date as YYYY-MM-DD"],
        ["startTime", "25:00", TIME_OF_DAY_MESSAGE],
        ["endTime", 1260, "expected string"],
      ] as const) {
        expect(assertIsErrorText(await updateEvent(created.id, { [field]: value }))).toContain(
          message,
        );
      }

      expect(await storedSchedule(created.id)).toEqual(stored);

      expect(await updatedSchedule(created.id, { endTime: null })).toEqual({
        ...friday,
        endTime: null,
      });

      expect(await updatedSchedule(created.id, { startDate: null })).toEqual({
        id: created.id,
        startDate: null,
        endDate: null,
        startTime: null,
        endTime: null,
      });

      for (const [day, storedDay] of [
        ["1970-01-01", 0],
        ["0050-06-01", -60_576_249_600_000],
      ] as const) {
        expect(await updatedSchedule(created.id, { startDate: day })).toEqual({
          id: created.id,
          startDate: day,
          endDate: null,
          startTime: null,
          endTime: null,
        });

        expect(await storedSchedule(created.id)).toEqual({
          startDate: storedDay,
          endDate: undefined,
          startTime: undefined,
          endTime: undefined,
        });
      }

      expect(await updatedSchedule(created.id, { startDate: "2028-02-29" })).toEqual({
        id: created.id,
        startDate: "2028-02-29",
        endDate: null,
        startTime: null,
        endTime: null,
      });

      expect(await storedSchedule(created.id)).toEqual({
        startDate: Date.UTC(2028, 1, 29),
        endDate: undefined,
        startTime: undefined,
        endTime: undefined,
      });

      await helper.t.run(async (ctx) => {
        const id = ctx.db.normalizeId("events", created.id);

        if (!id) throw new Error("Event not found");

        await ctx.db.patch("events", id, {
          startDate: 1_805_544_000_000,
          startTime: 1080,
          endTime: 1290,
        });
      });

      const legacy = z.object({ item: scheduleSchema }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "fetch",
            arguments: { type: "event", id: created.id },
          }),
        ),
      );

      expect(legacy.item).toEqual({
        id: created.id,
        startDate: "2027-03-21",
        endDate: null,
        startTime: "06:00",
        endTime: "09:30",
      });
    } finally {
      await admin.close();
    }
  });

  it("exercises Participant Field, Registration, Waitlist, and Disputed Ticket tools", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect({ role: "admin", scope: "read manage offline_access" });

    const seeded = await helper.t.run(async (ctx) => {
      const org = await ctx.db.query("organizations").first();

      if (!org) throw new Error("Organisation missing");

      const event = await insertEvent(ctx, {
        orgId: org._id,
        slug: "community-workshop",
        status: "open",
        ticketPriceCents: 2_500,
        capacity: 10,
      });

      const suppressedEmail = "bounced@example.com";

      await ctx.db.insert("emailSuppressions", {
        address: suppressedEmail,
        reason: "hard_bounce",
      });

      const suppressedReg = await insertRegistration(ctx, {
        event,
        name: "Bounced User",
        email: suppressedEmail,
      });

      const disputedOpenReg = await insertRegistration(ctx, {
        event,
        name: "Open Dispute",
        email: "open-dispute@example.com",
      });

      const openCheckoutId = await ctx.db.insert("checkoutSessions", {
        eventId: event._id,
        attendeeName: disputedOpenReg.registration.attendeeName,
        attendeeEmail: disputedOpenReg.registration.attendeeEmail,
        searchText: "open dispute open-dispute@example.com",
        fieldValues: {},
        amountCents: 2_500,
        status: "completed",
        detail: {
          kind: "completed",
          registrationId: disputedOpenReg.registration._id,
          completedAt: Date.now(),
          ticketHandoffOpen: false,
        },
        disputed: true,
        submissionKey: "sub-open-dispute",
        stripeExpiresAt: Math.floor(Date.now() / 1_000) + 1_800,
        expiresAt: Date.now() + 1_800_000,
        updatedAt: Date.now(),
      });

      await ctx.db.insert("paymentDisputes", {
        stripeDisputeId: "dp_open_1",
        checkoutId: openCheckoutId,
        status: "needs_response",
        amountCents: 2_500,
        updatedAt: Date.now(),
      });

      const secondaryWonDisputeId = await ctx.db.insert("paymentDisputes", {
        stripeDisputeId: "dp_won_secondary",
        checkoutId: openCheckoutId,
        status: "won",
        amountCents: 2_500,
        updatedAt: Date.now() + 1,
      });

      await ctx.db.patch("tickets", disputedOpenReg.ticket._id, {
        restriction: { kind: "suspended", disputeId: secondaryWonDisputeId },
      });

      const disputedWonReg = await insertRegistration(ctx, {
        event,
        name: "Won Dispute",
        email: "won-dispute@example.com",
      });

      const wonCheckoutId = await ctx.db.insert("checkoutSessions", {
        eventId: event._id,
        attendeeName: disputedWonReg.registration.attendeeName,
        attendeeEmail: disputedWonReg.registration.attendeeEmail,
        searchText: "won dispute won-dispute@example.com",
        fieldValues: {},
        amountCents: 2_500,
        status: "completed",
        detail: {
          kind: "completed",
          registrationId: disputedWonReg.registration._id,
          completedAt: Date.now(),
          ticketHandoffOpen: false,
        },
        disputed: true,
        submissionKey: "sub-won-dispute",
        stripeExpiresAt: Math.floor(Date.now() / 1_000) + 1_800,
        expiresAt: Date.now() + 1_800_000,
        updatedAt: Date.now() + 1,
      });

      const wonDisputeId = await ctx.db.insert("paymentDisputes", {
        stripeDisputeId: "dp_won_1",
        checkoutId: wonCheckoutId,
        status: "won",
        amountCents: 2_500,
        updatedAt: Date.now() + 1,
      });

      await ctx.db.patch("tickets", disputedWonReg.ticket._id, {
        restriction: { kind: "suspended", disputeId: wonDisputeId },
      });

      return {
        eventId: event._id,
        suppressedRegId: suppressedReg.registration._id,
        openDisputeTicketId: disputedOpenReg.ticket._id,
        wonDisputeTicketId: disputedWonReg.ticket._id,
      };
    });

    try {
      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "create_participant_field",
            arguments: { eventId: seeded.eventId, label: "Shirt size", type: "select" },
          }),
        ),
      ).toContain("Add at least one option");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "create_participant_field",
            arguments: {
              eventId: seeded.eventId,
              label: "Shirt size",
              type: "select",
              options: [{ label: "Small" }, { label: "" }],
            },
          }),
        ),
      ).toContain("Enter an option label, or leave the option out to remove it");

      const selectField = z
        .object({
          id: z.string(),
          optionsRevision: z.number(),
          options: z.array(z.object({ id: z.string(), label: z.string() })),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "create_participant_field",
              arguments: {
                eventId: seeded.eventId,
                label: "Shirt size",
                type: "select",
                required: false,
                options: [{ label: "Small" }, { id: "med", label: "Medium" }],
              },
            }),
          ),
        );

      expect(selectField.options).toHaveLength(2);
      expect(selectField.options[1]?.id).toBe("med");

      const phoneField = z.object({ id: z.string(), type: z.literal("phone") }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "create_participant_field",
            arguments: {
              eventId: seeded.eventId,
              label: "Mobile",
              type: "phone",
              required: false,
            },
          }),
        ),
      );

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_participant_field",
            arguments: {
              fieldId: selectField.id,
              options: [{ id: "med", label: "Medium" }],
              optionsRevision: 99,
            },
          }),
        ),
      ).toContain("options changed");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_participant_field",
            arguments: {
              fieldId: selectField.id,
              options: selectField.options.map((option) =>
                option.id === "med" ? { id: option.id, label: "" } : option,
              ),
              optionsRevision: selectField.optionsRevision,
            },
          }),
        ),
      ).toContain("Enter an option label, or leave the option out to remove it");

      const updatedField = z
        .object({
          label: z.string(),
          optionsRevision: z.number(),
          options: z.array(z.object({ id: z.string(), label: z.string() })),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "update_participant_field",
              arguments: {
                fieldId: selectField.id,
                label: "T-shirt size",
                options: [...selectField.options, { id: "lg", label: "Large" }],
                optionsRevision: selectField.optionsRevision,
              },
            }),
          ),
        );

      expect(updatedField.label).toBe("T-shirt size");
      expect(updatedField.optionsRevision).toBe(selectField.optionsRevision + 1);
      expect(updatedField.options).toHaveLength(3);

      const reordered = z.object({ fieldIds: z.array(z.string()) }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "reorder_participant_fields",
            arguments: { eventId: seeded.eventId, fieldIds: [phoneField.id, selectField.id] },
          }),
        ),
      );

      expect(reordered.fieldIds).toEqual([phoneField.id, selectField.id]);

      const archived = z.object({ archivedAt: z.number().nullable() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "archive_participant_field",
            arguments: { fieldId: selectField.id },
          }),
        ),
      );

      expect(archived.archivedAt).not.toBeNull();

      const restored = z.object({ archivedAt: z.null() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "restore_participant_field",
            arguments: { fieldId: selectField.id },
          }),
        ),
      );

      expect(restored.archivedAt).toBeNull();

      const importResult = importRegistrationsResultSchema.parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "import_registrations",
            arguments: {
              eventId: seeded.eventId,
              rows: [
                {
                  attendeeName: "Ada Lovelace",
                  attendeeEmail: "ada-guest@example.com",
                  answers: {
                    [phoneField.id]: { country: "NZ", text: "021 123 4567" },
                    [selectField.id]: { optionId: "med", label: "Medium" },
                  },
                },
                {
                  attendeeName: "Bad Email",
                  attendeeEmail: "not-an-email",
                },
                {
                  attendeeName: "",
                  attendeeEmail: "blank-name@example.com",
                },
              ],
              sendConfirmationEmails: false,
            },
          }),
        ),
      );

      expect(importResult.imported).toBe(1);
      expect(importResult.failed).toHaveLength(2);
      expect(importResult.failed[0]?.rowNumber).toBe(2);
      expect(importResult.failed[1]?.rowNumber).toBe(3);
      expect(importResult.created).toHaveLength(1);
      expect(importResult.created[0]?.rowNumber).toBe(1);
      expect(importResult.updated).toEqual([]);

      const requiredField = z.object({ id: z.string(), required: z.literal(true) }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "create_participant_field",
            arguments: {
              eventId: seeded.eventId,
              label: "Emergency contact",
              type: "text",
              required: true,
            },
          }),
        ),
      );

      expect(requiredField.required).toBe(true);

      const archivedExtraField = z.object({ id: z.string() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "create_participant_field",
            arguments: {
              eventId: seeded.eventId,
              label: "Old note",
              type: "text",
              required: false,
            },
          }),
        ),
      );

      assertStructuredAndJsonText(
        await admin.client.callTool({
          name: "archive_participant_field",
          arguments: { fieldId: archivedExtraField.id },
        }),
      );

      const unsupportedImport = importRegistrationsResultSchema.parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "import_registrations",
            arguments: {
              eventId: seeded.eventId,
              rows: [
                {
                  attendeeName: "Archived New",
                  attendeeEmail: "archived-new@example.com",
                  answers: { [archivedExtraField.id]: "dropped?" },
                },
                {
                  attendeeName: "Ada Lovelace",
                  attendeeEmail: "ada-guest@example.com",
                  answers: { [archivedExtraField.id]: "dropped-upsert?" },
                },
              ],
              sendConfirmationEmails: false,
            },
          }),
        ),
      );

      expect(unsupportedImport.imported).toBe(0);
      expect(unsupportedImport.failed).toHaveLength(2);
      expect(unsupportedImport.failed[0]?.reason).toContain("archived field");
      expect(unsupportedImport.failed[1]?.reason).toContain("archived field");
      expect(unsupportedImport.created).toEqual([]);
      expect(unsupportedImport.updated).toEqual([]);

      const listedRegs = z
        .object({ items: z.array(z.object({ id: z.string(), attendeeEmail: z.string() })) })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "search_registrations",
              arguments: { eventId: seeded.eventId, query: "ada-guest@example.com" },
            }),
          ),
        );

      const adaRegId = listedRegs.items[0]?.id;
      expect(adaRegId).toBeDefined();

      if (!adaRegId) throw new Error("Imported registration missing");

      expect(importResult.created[0]?.registrationId).toBe(adaRegId);

      const updatedReg = z
        .object({
          attendeeName: z.string(),
          attendeeEmail: z.string(),
          answers: z.record(z.string(), z.unknown()),
          ticket: z.object({ id: z.string(), hasCheckIn: z.boolean() }).nullable(),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "update_registration",
              arguments: {
                registrationId: adaRegId,
                attendeeName: "Ada Byron",
                checkedIn: true,
              },
            }),
          ),
        );

      expect(updatedReg.attendeeName).toBe("Ada Byron");
      expect(updatedReg.attendeeEmail).toBe("ada-guest@example.com");
      expect(updatedReg.answers).toEqual({ mobile: "+64 21 123 4567", "shirt-size": "Medium" });
      expect(updatedReg.ticket?.id).toBe(importResult.created[0]?.ticketId);
      expect(updatedReg.ticket?.hasCheckIn).toBe(true);

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_registration",
            arguments: {
              registrationId: adaRegId,
              checkedIn: true,
              sessionCheckIns: { s: true },
            },
          }),
        ),
      ).toContain("either checkedIn or sessionCheckIns");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_registration",
            arguments: {
              registrationId: adaRegId,
              answers: { "nonexistent-field": "oops" },
            },
          }),
        ),
      ).toContain('Unknown Participant Field "nonexistent-field". Valid keys: ');

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_registration",
            arguments: {
              registrationId: adaRegId,
              answers: { [archivedExtraField.id]: "cannot add" },
            },
          }),
        ),
      ).toContain("archived field");

      const resent = z.object({ registrationId: z.string(), status: z.literal("sent") }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "resend_confirmation",
            arguments: { registrationId: adaRegId },
          }),
        ),
      );

      expect(resent.status).toBe("sent");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "resend_confirmation",
            arguments: { registrationId: seeded.suppressedRegId },
          }),
        ),
      ).toContain("bounced");

      const deletedReg = z.object({ registrationId: z.string(), deleted: z.literal(true) }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "delete_registration",
            arguments: { registrationId: adaRegId },
          }),
        ),
      );

      expect(deletedReg.deleted).toBe(true);

      const waitlistImported = importWaitlistResultSchema.parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "import_waitlist",
            arguments: {
              eventId: seeded.eventId,
              rows: [
                { name: "Wanda Waiter", email: "wanda@example.com" },
                { name: "Dup Wanda", email: "wanda@example.com" },
                { name: "", email: "blank-waitlist@example.com" },
              ],
            },
          }),
        ),
      );

      expect(waitlistImported.imported).toBe(1);
      expect(waitlistImported.failed).toHaveLength(2);
      expect(waitlistImported.created).toHaveLength(1);
      expect(waitlistImported.created[0]?.rowNumber).toBe(1);

      const waitlistPage = z
        .object({ items: z.array(z.object({ id: z.string(), email: z.string() })) })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "list_waitlist",
              arguments: { eventId: seeded.eventId },
            }),
          ),
        );

      const wandaId = waitlistPage.items[0]?.id;

      if (!wandaId) throw new Error("Waitlist entry missing");

      expect(waitlistImported.created[0]?.waitlistEntryId).toBe(wandaId);

      const updatedWaitlist = z.object({ name: z.string(), email: z.string() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "update_waitlist_entry",
            arguments: { entryId: wandaId, name: "Wanda Updated" },
          }),
        ),
      );

      expect(updatedWaitlist.name).toBe("Wanda Updated");
      expect(updatedWaitlist.email).toBe("wanda@example.com");

      const deletedWaitlist = z.object({ entryId: z.string(), deleted: z.literal(true) }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "delete_waitlist_entry",
            arguments: { entryId: wandaId },
          }),
        ),
      );

      expect(deletedWaitlist.deleted).toBe(true);

      const disputedPage1 = z
        .object({
          items: z.array(
            z.object({
              ticketId: z.string().nullable(),
              canDecide: z.boolean(),
              disputeStatus: z.string().nullable(),
              stripeDisputeId: z.string().nullable(),
              ticketRestriction: z.enum(["suspended", "void"]).nullable(),
            }),
          ),
          nextCursor: z.string().nullable(),
          isDone: z.boolean(),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "list_disputed_tickets",
              arguments: { eventId: seeded.eventId, limit: 1 },
            }),
          ),
        );

      expect(disputedPage1.items).toHaveLength(1);
      expect(disputedPage1.isDone).toBe(false);
      expect(disputedPage1.nextCursor).not.toBeNull();

      const disputedPage2 = z
        .object({
          items: z.array(
            z.object({
              ticketId: z.string().nullable(),
              canDecide: z.boolean(),
              disputeStatus: z.string().nullable(),
              stripeDisputeId: z.string().nullable(),
            }),
          ),
          isDone: z.boolean(),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "list_disputed_tickets",
              arguments: {
                eventId: seeded.eventId,
                limit: 1,
                cursor: disputedPage1.nextCursor ?? undefined,
              },
            }),
          ),
        );

      const allDisputes = [...disputedPage1.items, ...disputedPage2.items];
      expect(disputedPage2.isDone).toBe(true);
      expect(
        allDisputes.find((item) => item.ticketId === seeded.wonDisputeTicketId)?.canDecide,
      ).toBe(true);

      const openDisputeRow = allDisputes.find(
        (item) => item.ticketId === seeded.openDisputeTicketId,
      );

      expect(openDisputeRow?.canDecide).toBe(false);
      expect(openDisputeRow?.disputeStatus).toBe("needs_response");
      expect(openDisputeRow?.stripeDisputeId).toBe("dp_open_1");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "decide_disputed_ticket",
            arguments: { ticketId: seeded.openDisputeTicketId, decision: "restore" },
          }),
        ),
      ).toContain("close in the organiser's favour");

      const decided = z
        .object({
          ticketId: z.string(),
          decision: z.literal("restore"),
          ticketStatus: z.literal("active"),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "decide_disputed_ticket",
              arguments: { ticketId: seeded.wonDisputeTicketId, decision: "restore" },
            }),
          ),
        );

      expect(decided.ticketStatus).toBe("active");
    } finally {
      await admin.close();
    }
  });

  it("imports Registrations with plain-string select and phone answers", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect({ role: "admin", scope: "read manage offline_access" });

    const seeded = await helper.t.run(async (ctx) => {
      const org = await ctx.db.query("organizations").first();

      if (!org) throw new Error("Organisation missing");

      const event = await insertEvent(ctx, {
        orgId: org._id,
        slug: "plain-answers",
        status: "open",
      });

      return { eventId: event._id };
    });

    try {
      const selectField = z
        .object({
          id: z.string(),
          options: z.array(z.object({ id: z.string(), label: z.string() })),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "create_participant_field",
              arguments: {
                eventId: seeded.eventId,
                label: "Shirt size",
                type: "select",
                required: false,
                options: [
                  { id: "s", label: "Small" },
                  { id: "m", label: "Medium" },
                ],
              },
            }),
          ),
        );

      const phoneField = z.object({ id: z.string() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "create_participant_field",
            arguments: { eventId: seeded.eventId, label: "Mobile", type: "phone", required: false },
          }),
        ),
      );

      const importResult = importRegistrationsResultSchema.parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "import_registrations",
            arguments: {
              eventId: seeded.eventId,
              rows: [
                {
                  attendeeName: "Pania's Assistant",
                  attendeeEmail: "plain-answers@example.com",
                  answers: {
                    [selectField.id]: "Small",
                    [phoneField.id]: "021 123 4567",
                  },
                },
              ],
              sendConfirmationEmails: false,
            },
          }),
        ),
      );

      expect(importResult.imported).toBe(1);
      expect(importResult.failed).toEqual([]);
      expect(importResult.created).toHaveLength(1);
      expect(importResult.created[0]?.rowNumber).toBe(1);
      expect(importResult.updated).toEqual([]);

      const listed = z
        .object({ items: z.array(z.object({ id: z.string(), attendeeEmail: z.string() })) })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "search_registrations",
              arguments: { eventId: seeded.eventId, query: "plain-answers@example.com" },
            }),
          ),
        );

      const registrationId = listed.items[0]?.id;

      if (!registrationId) throw new Error("Imported registration missing");

      expect(importResult.created[0]?.registrationId).toBe(registrationId);

      const updated = z.object({ answers: z.record(z.string(), z.unknown()) }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "update_registration",
            arguments: {
              registrationId,
              answers: { [phoneField.id]: "+61 412 345 678" },
            },
          }),
        ),
      );

      expect(updated.answers).toEqual({ "shirt-size": "Small", mobile: "+61 412 345 678" });

      const upserted = importRegistrationsResultSchema.parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "import_registrations",
            arguments: {
              eventId: seeded.eventId,
              rows: [
                {
                  attendeeName: "Pania's Executive Assistant",
                  attendeeEmail: "plain-answers@example.com",
                },
              ],
              sendConfirmationEmails: false,
            },
          }),
        ),
      );

      expect(upserted.imported).toBe(1);
      expect(upserted.failed).toEqual([]);
      expect(upserted.created).toEqual([]);
      expect(upserted.updated).toHaveLength(1);
      expect(upserted.updated[0]?.rowNumber).toBe(1);
      expect(upserted.updated[0]?.registrationId).toBe(registrationId);
      expect(upserted.updated[0]?.ticketId).toBe(importResult.created[0]?.ticketId);
    } finally {
      await admin.close();
    }
  });

  it("reads and writes Registration answers by Participant Field key", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect({ role: "admin", scope: "read manage offline_access" });

    const seeded = await helper.t.run(async (ctx) => {
      const org = await ctx.db.query("organizations").first();

      if (!org) throw new Error("Organisation missing");

      const event = await insertEvent(ctx, { orgId: org._id, slug: "answer-keys", status: "open" });

      const manyFieldsEvent = await insertEvent(ctx, {
        orgId: org._id,
        slug: "many-fields",
        status: "open",
      });

      const fieldIds: Record<string, string> = {};

      const fields = [
        { key: "shirt-size", type: "select", options: [{ id: "s", label: "Small" }] },
        { key: "dietary", type: "text" },
        { key: "mobile", type: "phone" },
        { key: "photo-consent", type: "checkbox" },
        { key: "notes", type: "textarea" },
        { key: "old-question", type: "text" },
      ] as const;

      for (const [order, field] of fields.entries()) {
        fieldIds[field.key] = await ctx.db.insert("participantFields", {
          eventId: event._id,
          key: field.key,
          label: field.key,
          type: field.type,
          required: false,
          options: "options" in field ? [...field.options] : undefined,
          order,
          answerCount: 0,
          optionAnswerCounts: {},
          optionsRevision: 0,
          updatedAt: Date.now(),
        });
      }

      for (let order = 0; order < 12; order += 1) {
        await ctx.db.insert("participantFields", {
          eventId: manyFieldsEvent._id,
          key: `question-${order + 1}`,
          label: `Question ${order + 1}`,
          type: "text",
          required: false,
          order,
          answerCount: 0,
          optionAnswerCounts: {},
          optionsRevision: 0,
          updatedAt: Date.now(),
        });
      }

      const collisionEvent = await insertEvent(ctx, {
        orgId: org._id,
        slug: "key-collision",
        status: "open",
      });

      const collisionFieldDefaults = {
        eventId: collisionEvent._id,
        type: "text",
        required: false,
        answerCount: 0,
        optionAnswerCounts: {},
        optionsRevision: 0,
        updatedAt: Date.now(),
      } as const;

      const idField = await ctx.db.insert("participantFields", {
        ...collisionFieldDefaults,
        key: "first",
        label: "First",
        order: 0,
      });

      const keyField = await ctx.db.insert("participantFields", {
        ...collisionFieldDefaults,
        key: idField,
        label: "Second",
        order: 1,
      });

      return {
        eventId: event._id,
        manyFieldsEventId: manyFieldsEvent._id,
        collisionEventId: collisionEvent._id,
        collisionIdFieldId: idField,
        collisionKeyFieldId: keyField,
        fieldIds,
      };
    });

    const registrationRow = z.object({
      id: z.string(),
      answers: z.record(z.string(), z.union([z.string(), z.boolean()])),
    });

    try {
      const importResult = z.object({ imported: z.number(), failed: z.array(z.unknown()) }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "import_registrations",
            arguments: {
              eventId: seeded.eventId,
              rows: [
                {
                  attendeeName: "Keyed Answers",
                  attendeeEmail: "keyed@example.com",
                  answers: { "shirt-size": "Small", dietary: "Vegan" },
                },
              ],
            },
          }),
        ),
      );

      expect(importResult).toEqual({ imported: 1, failed: [] });

      const listResult = await admin.client.callTool({
        name: "list_registrations",
        arguments: { eventId: seeded.eventId },
      });

      const listed = z
        .object({ items: z.array(registrationRow) })
        .parse(assertStructuredAndJsonText(listResult));

      const registration = listed.items[0];

      if (!registration) throw new Error("Imported registration missing");

      expect(registration.answers).toEqual({ "shirt-size": "Small", dietary: "Vegan" });
      expect(JSON.stringify(listResult.content)).not.toMatch(/Snapshot|fieldValues/);

      const mobileFieldId = seeded.fieldIds["mobile"];

      if (!mobileFieldId) throw new Error("Mobile field missing");

      assertStructuredAndJsonText(
        await admin.client.callTool({
          name: "update_registration",
          arguments: {
            registrationId: registration.id,
            answers: {
              dietary: null,
              "old-question": "Kept after archiving",
              "photo-consent": true,
              [mobileFieldId]: "021 123 4567",
            },
          },
        }),
      );

      assertStructuredAndJsonText(
        await admin.client.callTool({
          name: "archive_participant_field",
          arguments: { fieldId: seeded.fieldIds["old-question"] },
        }),
      );

      const fetched = z.object({ item: registrationRow }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "fetch",
            arguments: { type: "registration", id: registration.id },
          }),
        ),
      );

      expect(fetched.item.answers).toEqual({
        "shirt-size": "Small",
        mobile: "+64 21 123 4567",
        "photo-consent": true,
        "old-question": "Kept after archiving",
      });

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "import_registrations",
            arguments: {
              eventId: seeded.eventId,
              rows: [
                {
                  attendeeName: "Typo",
                  attendeeEmail: "typo@example.com",
                  answers: { shirt_size: "Small" },
                },
              ],
            },
          }),
        ),
      ).toBe(
        'Row 1: Unknown Participant Field "shirt_size". Valid keys: shirt-size, dietary, mobile, photo-consent, notes',
      );

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_registration",
            arguments: { registrationId: registration.id, answers: { shirt_size: "Small" } },
          }),
        ),
      ).toContain('Unknown Participant Field "shirt_size"');

      const shirtFieldId = seeded.fieldIds["shirt-size"];

      if (!shirtFieldId) throw new Error("Shirt size field missing");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_registration",
            arguments: {
              registrationId: registration.id,
              answers: { "shirt-size": "Small", [shirtFieldId]: "Small" },
            },
          }),
        ),
      ).toBe(
        `Participant Field "shirt-size" is answered twice, as "shirt-size" and "${shirtFieldId}"`,
      );

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "import_registrations",
            arguments: {
              eventId: seeded.collisionEventId,
              rows: [
                {
                  attendeeName: "Collision",
                  attendeeEmail: "collision@example.com",
                  answers: { [seeded.collisionIdFieldId]: "Which field?" },
                },
              ],
            },
          }),
        ),
      ).toBe(
        `Row 1: "${seeded.collisionIdFieldId}" is the key of one Participant Field and the id of "first": answer by "${seeded.collisionKeyFieldId}" for the first or "first" for the second`,
      );

      const checkoutId = await helper.t.run(
        async (ctx) =>
          await ctx.db.insert("checkoutSessions", {
            eventId: seeded.eventId,
            attendeeName: "Old Checkout",
            attendeeEmail: "old-checkout@example.com",
            searchText: "old checkout old-checkout@example.com",
            fieldValues: {
              [shirtFieldId]: {
                labelSnapshot: "shirt-size",
                typeSnapshot: "select",
                value: { optionId: "s", label: "Removed small" },
              },
            },
            amountCents: 2_500,
            status: "pending",
            detail: { kind: "pending", seatHeld: false, discountReserved: false },
            submissionKey: "sub-old-checkout",
            stripeExpiresAt: Math.floor(Date.now() / 1_000) + 1_800,
            expiresAt: Date.now() + 1_800_000,
            updatedAt: Date.now(),
          }),
      );

      const fetchedCheckout = z
        .object({ item: z.object({ answers: z.record(z.string(), z.unknown()) }) })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "fetch",
              arguments: { type: "checkout", id: checkoutId },
            }),
          ),
        );

      expect(fetchedCheckout.item.answers).toEqual({ "shirt-size": "Removed small" });

      assertStructuredAndJsonText(
        await admin.client.callTool({
          name: "update_participant_field",
          arguments: {
            fieldId: shirtFieldId,
            options: [{ id: "m", label: "Medium" }],
            optionsRevision: 0,
          },
        }),
      );

      const beforeRoundTrip = z.object({ item: registrationRow }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "fetch",
            arguments: { type: "registration", id: registration.id },
          }),
        ),
      );

      expect(beforeRoundTrip.item.answers["shirt-size"]).toBe("Small");

      const afterRoundTrip = registrationRow.parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "update_registration",
            arguments: {
              registrationId: registration.id,
              answers: { "shirt-size": beforeRoundTrip.item.answers["shirt-size"] },
            },
          }),
        ),
      );

      expect(afterRoundTrip.answers).toEqual(beforeRoundTrip.item.answers);

      const storedShirtAnswer = await helper.t.run(async (ctx) => {
        const registrationId = ctx.db.normalizeId("registrations", registration.id);
        const stored = registrationId ? await ctx.db.get("registrations", registrationId) : null;

        return stored?.fieldValues[shirtFieldId]?.value;
      });

      expect(storedShirtAnswer).toEqual({ optionId: "s", label: "Small" });

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "import_registrations",
            arguments: {
              eventId: seeded.manyFieldsEventId,
              rows: [
                { attendeeName: "Many", attendeeEmail: "many@example.com", answers: { x: "y" } },
              ],
            },
          }),
        ),
      ).toBe(
        'Row 1: Unknown Participant Field "x". Valid keys: question-1, question-2, question-3, question-4, question-5, question-6, question-7, question-8, question-9, question-10, …',
      );
    } finally {
      await admin.close();
    }
  });

  it("exercises Discount Code, Campaign, Check-in (Admin and Helper), and Organisation tools", async () => {
    const helper = await createMcpTestHelper();
    const admin = await helper.connect({ role: "admin", scope: "read manage offline_access" });
    const helperRead = await helper.connect({ role: "helper", scope: "read offline_access" });

    const helperManage = await helper.connect({
      role: "helper",
      scope: "read manage offline_access",
    });

    const seeded = await helper.t.run(async (ctx) => {
      const org = await ctx.db.query("organizations").first();

      if (!org) throw new Error("Organisation missing");

      const openEvent = await insertEvent(ctx, {
        orgId: org._id,
        slug: "door-night",
        status: "open",
        ticketPriceCents: 3_000,
        capacity: 50,
      });

      const draftEvent = await insertEvent(ctx, {
        orgId: org._id,
        slug: "hidden-draft",
        status: "draft",
      });

      const participant = await insertRegistration(ctx, {
        event: openEvent,
        name: "Grace Hopper",
        email: "grace@example.com",
      });

      return {
        openEventId: openEvent._id,
        draftEventId: draftEvent._id,
        activeSessionId: openEvent.activeCheckInSessionId,
        ticketId: participant.ticket._id,
      };
    });

    try {
      const createdCode = z
        .object({
          id: z.string(),
          code: z.string(),
          type: z.literal("percent"),
          value: z.number(),
          active: z.boolean(),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "create_discount_code",
              arguments: {
                eventId: seeded.openEventId,
                code: "earlybird20",
                type: "percent",
                value: 20,
                maxUses: 10,
              },
            }),
          ),
        );

      expect(createdCode.code).toBe("EARLYBIRD20");
      expect(createdCode.active).toBe(true);

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "create_discount_code",
            arguments: {
              eventId: seeded.openEventId,
              code: "SHORT",
              type: "percent",
              value: 10,
            },
          }),
        ),
      ).toContain("at least 8 characters");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "create_discount_code",
            arguments: {
              eventId: seeded.openEventId,
              code: "mcp space code",
              type: "percent",
              value: 10,
            },
          }),
        ),
      ).toContain("Code can only use letters, numbers, - and _");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "create_discount_code",
            arguments: {
              eventId: seeded.openEventId,
              code: "FREE_ENTRY",
              type: "free",
              value: 5,
            },
          }),
        ),
      ).toContain("Free tickets don't take a value; omit it or pass 0");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "create_discount_code",
            arguments: {
              eventId: seeded.openEventId,
              code: "HALF_PERCENT",
              type: "percent",
              value: 12.5,
            },
          }),
        ),
      ).toContain(
        `Invalid arguments for tool create_discount_code: value: ${DISCOUNT_VALUE_MESSAGE}`,
      );

      const freeCode = z
        .object({ code: z.string(), type: z.literal("free"), value: z.number() })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "create_discount_code",
              arguments: {
                eventId: seeded.openEventId,
                code: "FREE_ENTRY",
                type: "free",
                maxUses: 5,
              },
            }),
          ),
        );

      expect(freeCode.code).toBe("FREE_ENTRY");
      expect(freeCode.value).toBe(0);

      const trimmedCode = z.object({ code: z.string() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "create_discount_code",
            arguments: {
              eventId: seeded.openEventId,
              code: " SAVE_2026 ",
              type: "percent",
              value: 10,
            },
          }),
        ),
      );

      expect(trimmedCode.code).toBe("SAVE_2026");

      const updatedCode = z.object({ value: z.number(), maxUses: z.null() }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "update_discount_code",
            arguments: {
              discountCodeId: createdCode.id,
              value: 25,
              maxUses: null,
            },
          }),
        ),
      );

      expect(updatedCode.value).toBe(25);
      expect(updatedCode.maxUses).toBeNull();

      const deactivatedCode = z.object({ active: z.literal(false) }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "set_discount_code_active",
            arguments: { discountCodeId: createdCode.id, active: false },
          }),
        ),
      );

      expect(deactivatedCode.active).toBe(false);

      const deletedCode = z.object({ discountCodeId: z.string(), deleted: z.literal(true) }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "delete_discount_code",
            arguments: { discountCodeId: createdCode.id },
          }),
        ),
      );

      expect(deletedCode.deleted).toBe(true);

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "send_campaign",
            arguments: {
              eventId: seeded.draftEventId,
              subject: "Draft note",
              body: "Should fail",
            },
          }),
        ),
      ).toContain("Publish the event");

      const futureTime = Date.now() + 3_600_000;

      const scheduledCampaign = z
        .object({
          id: z.string(),
          status: z.literal("scheduled"),
          bodyText: z.string(),
          scheduledFor: z.number().nullable(),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "send_campaign",
              arguments: {
                eventId: seeded.openEventId,
                subject: "Reminder for {{ name }}",
                body: "See you tonight!\n\nDoors open at 6pm.",
                scheduledFor: futureTime,
              },
            }),
          ),
        );

      expect(scheduledCampaign.scheduledFor).toBe(futureTime);
      expect(scheduledCampaign.bodyText).toBe("See you tonight!\n\nDoors open at 6pm.");

      const canceledCampaign = z.object({ id: z.string(), status: z.literal("canceled") }).parse(
        assertStructuredAndJsonText(
          await admin.client.callTool({
            name: "cancel_scheduled_campaign",
            arguments: { campaignId: scheduledCampaign.id },
          }),
        ),
      );

      expect(canceledCampaign.status).toBe("canceled");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "cancel_scheduled_campaign",
            arguments: { campaignId: scheduledCampaign.id },
          }),
        ),
      ).toContain("Only a scheduled campaign");

      const doorMatches = z
        .object({
          items: z.array(
            z.object({
              attendeeName: z.string(),
              ticket: z
                .object({
                  id: z.string(),
                  activeSessionCheckedIn: z.boolean(),
                })
                .nullable(),
            }),
          ),
        })
        .parse(
          assertStructuredAndJsonText(
            await helperRead.client.callTool({
              name: "search_door_list",
              arguments: { eventId: seeded.openEventId, query: "Grace" },
            }),
          ),
        );

      expect(doorMatches.items).toHaveLength(1);
      expect(doorMatches.items[0]?.ticket?.id).toBe(seeded.ticketId);
      expect(doorMatches.items[0]?.ticket?.activeSessionCheckedIn).toBe(false);

      expect(
        assertIsErrorText(
          await helperRead.client.callTool({
            name: "search_door_list",
            arguments: { eventId: seeded.draftEventId, query: "Grace" },
          }),
        ),
      ).toContain("Event not found");

      const checkedIn = z
        .object({
          ticketId: z.string(),
          alreadyCheckedIn: z.literal(false),
          sessionId: z.string(),
        })
        .parse(
          assertStructuredAndJsonText(
            await helperManage.client.callTool({
              name: "check_in",
              arguments: {
                eventId: seeded.openEventId,
                ticketId: seeded.ticketId,
                expectedSessionId: seeded.activeSessionId,
              },
            }),
          ),
        );

      expect(checkedIn.sessionId).toBe(seeded.activeSessionId);

      const repeatCheckIn = z.object({ alreadyCheckedIn: z.literal(true) }).parse(
        assertStructuredAndJsonText(
          await helperManage.client.callTool({
            name: "check_in",
            arguments: {
              eventId: seeded.openEventId,
              ticketId: seeded.ticketId,
              expectedSessionId: "",
            },
          }),
        ),
      );

      expect(repeatCheckIn.alreadyCheckedIn).toBe(true);

      expect(
        assertIsErrorText(
          await helperManage.client.callTool({
            name: "check_in",
            arguments: {
              eventId: seeded.openEventId,
              ticketId: seeded.ticketId,
              expectedSessionId: "wrong-session",
            },
          }),
        ),
      ).toContain("active check-in session changed");

      const undone = z.object({ ticketId: z.string(), undone: z.literal(true) }).parse(
        assertStructuredAndJsonText(
          await helperManage.client.callTool({
            name: "undo_check_in",
            arguments: {
              ticketId: seeded.ticketId,
              expectedSessionId: seeded.activeSessionId,
            },
          }),
        ),
      );

      expect(undone.undone).toBe(true);

      const afterUndoMatches = z
        .object({
          items: z.array(
            z.object({
              ticket: z.object({ activeSessionCheckedIn: z.boolean() }).nullable(),
            }),
          ),
        })
        .parse(
          assertStructuredAndJsonText(
            await helperRead.client.callTool({
              name: "search_door_list",
              arguments: { eventId: seeded.openEventId, query: "Grace" },
            }),
          ),
        );

      expect(afterUndoMatches.items[0]?.ticket?.activeSessionCheckedIn).toBe(false);

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_organization",
            arguments: { name: "Should Not Save", timeZone: "Invalid/Zone" },
          }),
        ),
      ).toContain("time zone");

      expect(
        assertIsErrorText(
          await admin.client.callTool({ name: "update_organization", arguments: { name: "" } }),
        ),
      ).toContain("Organisation name is required");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_organization",
            arguments: { publicDescription: "" },
          }),
        ),
      ).toContain("Pass null to clear this field");

      const orgBefore = await helper.t.run(
        async (ctx) => await ctx.db.query("organizations").first(),
      );

      expect(orgBefore?.name).toBe("Organisation");

      const updatedOrg = z
        .object({
          name: z.string(),
          publicDescription: z.string().nullable(),
          timeZone: z.string(),
          country: z.string(),
          accentColor: z.string().nullable(),
          termsUrl: z.string().nullable(),
          privacyUrl: z.string().nullable(),
          refundPolicyUrl: z.string().nullable(),
          links: z.array(z.object({ id: z.string(), platform: z.string(), url: z.string() })),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "update_organization",
              arguments: {
                name: "Wrenfield Commons",
                publicDescription: "Local workshops\n\nAll welcome.",
                timeZone: "Australia/Sydney",
                country: "AU",
                accentColor: "#225588",
                termsUrl: "https://wrenfield.example.org/terms",
                privacyUrl: "https://wrenfield.example.org/privacy",
                refundPolicyUrl: "https://wrenfield.example.org/refunds",
                links: [
                  { platform: "website", url: "https://wrenfield.example.org" },
                  { platform: "email", url: "hello@wrenfield.example.org" },
                ],
              },
            }),
          ),
        );

      expect(updatedOrg.name).toBe("Wrenfield Commons");
      expect(updatedOrg.publicDescription).toBe("Local workshops\n\nAll welcome.");
      expect(updatedOrg.timeZone).toBe("Australia/Sydney");
      expect(updatedOrg.country).toBe("AU");
      expect(updatedOrg.accentColor).toBe("#225588");
      expect(updatedOrg.termsUrl).toBe("https://wrenfield.example.org/terms");
      expect(updatedOrg.links).toHaveLength(2);
      const [webLink, mailLink] = updatedOrg.links;

      if (!webLink || !mailLink) throw new Error("Expected server-generated links");

      expect(webLink.id).toBeTruthy();
      expect(mailLink.id).toBeTruthy();
      expect(webLink.id).not.toBe(mailLink.id);
      expect(updatedOrg.links).toEqual([
        { id: webLink.id, platform: "website", url: "https://wrenfield.example.org/" },
        { id: mailLink.id, platform: "email", url: "hello@wrenfield.example.org" },
      ]);

      const reorderedOrg = z
        .object({
          publicDescription: z.null(),
          termsUrl: z.null(),
          links: z.array(z.object({ id: z.string(), platform: z.string(), url: z.string() })),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "update_organization",
              arguments: {
                publicDescription: null,
                termsUrl: null,
                links: [
                  { id: mailLink.id, platform: "email", url: "hello@wrenfield.example.org" },
                  {
                    id: webLink.id,
                    platform: "website",
                    url: "https://wrenfield.example.org/about",
                  },
                ],
              },
            }),
          ),
        );

      expect(reorderedOrg.publicDescription).toBeNull();
      expect(reorderedOrg.termsUrl).toBeNull();
      expect(reorderedOrg.links.map((link) => link.id)).toEqual([mailLink.id, webLink.id]);
      expect(reorderedOrg.links[1]?.url).toBe("https://wrenfield.example.org/about");

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_organization",
            arguments: {
              name: "Unknown Link With Existing Rollback",
              links: [{ id: "does-not-exist", platform: "website", url: "https://huia.app/" }],
            },
          }),
        ),
      ).toContain(
        `Unknown link id "does-not-exist"; current link ids: ${mailLink.id}, ${webLink.id}`,
      );

      expect(
        assertIsErrorText(
          await admin.client.callTool({
            name: "update_organization",
            arguments: {
              name: "Duplicate Links Rollback",
              links: [
                { id: mailLink.id, platform: "website", url: "https://wrenfield.example.org" },
                { id: mailLink.id, platform: "email", url: "hello@wrenfield.example.org" },
              ],
            },
          }),
        ),
      ).toContain("unique ids");

      const clearedLinksOrg = z
        .object({
          name: z.string(),
          links: z.array(z.unknown()),
        })
        .parse(
          assertStructuredAndJsonText(
            await admin.client.callTool({
              name: "update_organization",
              arguments: { links: [] },
            }),
          ),
        );

      expect(clearedLinksOrg.name).toBe("Wrenfield Commons");
      expect(clearedLinksOrg.links).toEqual([]);

      const auditEntries = await helper.t.run(
        async (ctx) => await ctx.db.query("auditLog").order("desc").take(10),
      );

      expect(auditEntries.some((entry) => entry.via?.kind === "mcp")).toBe(true);
    } finally {
      await admin.close();
      await helperRead.close();
      await helperManage.close();
    }
  });
});
