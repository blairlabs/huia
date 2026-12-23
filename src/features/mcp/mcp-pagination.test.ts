import type { Client } from "@modelcontextprotocol/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { insertDiscountCode, insertEvent, insertRegistration } from "@/convex/test/huiaFixtures";
import { createMcpTestHelper, preloadMcpTestModules } from "@/features/mcp/mcp-test-helper";
import { MCP_CURSOR_INVALID_MESSAGE, mcpPageResult } from "@/features/mcp/mcp-tool-helpers";
import { itemAt } from "@/shared/item-at-test-helper";

const pageSchema = z.object({
  items: z.array(z.object({ id: z.string() })),
  nextCursor: z.string().nullable(),
  isDone: z.boolean(),
});

type Page = z.infer<typeof pageSchema>;

type ToolArgs = Readonly<Record<string, string | number | boolean | null>>;

const textContentSchema = z.array(z.object({ type: z.literal("text"), text: z.string() })).min(1);

const MAX_PAGES = 5;

async function callPage(client: Client, name: string, args: ToolArgs): Promise<Page> {
  const result = await client.callTool({ name, arguments: args });

  expect(result.isError).not.toBe(true);

  return pageSchema.parse(result.structuredContent);
}

async function callError(client: Client, name: string, args: ToolArgs): Promise<string> {
  const result = await client.callTool({ name, arguments: args });

  expect(result.isError).toBe(true);

  return itemAt(textContentSchema.parse(result.content), 0).text;
}

async function pageThrough(client: Client, name: string, args: ToolArgs): Promise<Page[]> {
  const pages = [await callPage(client, name, { ...args, limit: 1 })];

  while (pages.length < MAX_PAGES) {
    const cursor = pages.at(-1)?.nextCursor;

    if (!cursor) break;

    pages.push(await callPage(client, name, { ...args, limit: 1, cursor }));
  }

  return pages;
}

const productionSearchPages = new Map([
  ["start", { page: ["Sam Alpha"], continueCursor: "after-alpha", isDone: false }],
  ["after-alpha", { page: ["Sam Beta"], continueCursor: "after-beta", isDone: false }],
  ["after-beta", { page: [], continueCursor: "after-beta", isDone: true }],
]);

async function fetchProductionSearchPage({ cursor }: { readonly cursor: string | null }) {
  const page = productionSearchPages.get(cursor ?? "start");

  if (!page) throw new Error(`Unexpected cursor ${cursor}`);

  return await Promise.resolve(page);
}

async function seedPagingEvent() {
  const helper = await createMcpTestHelper();

  const eventId = await helper.t.run(async (ctx) => {
    const org = await ctx.db.query("organizations").first();

    if (!org) throw new Error("Organisation missing");

    const event = await insertEvent(ctx, { orgId: org._id, slug: "paging-night", status: "open" });

    for (const name of ["Sam Alpha", "Sam Beta", "Kit Gamma"]) {
      const { registration } = await insertRegistration(ctx, {
        event,
        name,
        email: `${name.replace(" ", ".").toLowerCase()}@example.com`,
      });

      await ctx.db.insert("waitlistEntries", {
        eventId: event._id,
        name,
        email: registration.attendeeEmail,
        nameSortKey: name.toLowerCase(),
        searchText: `${name.toLowerCase()} ${registration.attendeeEmail}`,
        updatedAt: Date.now(),
      });

      await ctx.db.insert("checkoutSessions", {
        eventId: event._id,
        attendeeName: name,
        attendeeEmail: registration.attendeeEmail,
        searchText: `${name.toLowerCase()} ${registration.attendeeEmail}`,
        fieldValues: {},
        amountCents: 2_000,
        status: "completed",
        detail: {
          kind: "completed",
          registrationId: registration._id,
          completedAt: Date.now(),
          ticketHandoffOpen: false,
        },
        submissionKey: `sub-${name}`,
        stripeExpiresAt: Math.floor(Date.now() / 1_000) + 1_800,
        expiresAt: Date.now() + 1_800_000,
        updatedAt: Date.now(),
      });
    }

    await insertDiscountCode(ctx, { event, code: "EARLY" });
    await insertDiscountCode(ctx, { event, code: "LATE" });

    for (const [order, label] of ["Dietary needs", "T-shirt size", "Pronouns"].entries()) {
      await ctx.db.insert("participantFields", {
        eventId: event._id,
        key: `field-${order}`,
        label,
        type: "text",
        filledBy: "participant",
        required: false,
        order,
        answerCount: 0,
        optionAnswerCounts: {},
        optionsRevision: 0,
        updatedAt: Date.now(),
      });
    }

    return event._id;
  });

  const connection = await helper.connect();

  return { client: connection.client, close: connection.close, eventId };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("MCP pagination cursors", () => {
  beforeAll(preloadMcpTestModules);

  it("rejects a garbage cursor on list_participant_fields and list_registrations", async () => {
    const { client, close, eventId } = await seedPagingEvent();

    try {
      for (const name of ["list_participant_fields", "list_registrations"]) {
        expect(await callError(client, name, { eventId, cursor: "garbage" })).toBe(
          MCP_CURSOR_INVALID_MESSAGE,
        );
      }
    } finally {
      await close();
    }
  });

  it("rejects a cursor reused with a different order or includeArchived", async () => {
    const { client, close, eventId } = await seedPagingEvent();

    try {
      const ascPage = await callPage(client, "list_registrations", {
        eventId,
        order: "asc",
        limit: 1,
      });

      expect(ascPage.nextCursor).not.toBeNull();

      expect(
        await callError(client, "list_registrations", {
          eventId,
          order: "desc",
          limit: 1,
          cursor: ascPage.nextCursor,
        }),
      ).toBe(MCP_CURSOR_INVALID_MESSAGE);

      const fieldsPage = await callPage(client, "list_participant_fields", { eventId, limit: 1 });

      expect(
        await callError(client, "list_participant_fields", {
          eventId,
          includeArchived: false,
          limit: 1,
          cursor: fieldsPage.nextCursor,
        }),
      ).toBe(MCP_CURSOR_INVALID_MESSAGE);
    } finally {
      await close();
    }
  });

  it("rejects a tampered Convex cursor and a cursor from another tool", async () => {
    const { client, close, eventId } = await seedPagingEvent();

    try {
      const fieldsPage = await callPage(client, "list_participant_fields", { eventId, limit: 1 });
      const hash = fieldsPage.nextCursor?.split(".")[0];

      expect(
        await callError(client, "list_participant_fields", {
          eventId,
          limit: 1,
          cursor: `${hash}.abc`,
        }),
      ).toBe(MCP_CURSOR_INVALID_MESSAGE);

      const codesPage = await callPage(client, "list_discount_codes", { eventId, limit: 1 });

      expect(codesPage.nextCursor).not.toBeNull();

      expect(
        await callError(client, "list_campaigns", {
          eventId,
          limit: 1,
          cursor: codesPage.nextCursor,
        }),
      ).toBe(MCP_CURSOR_INVALID_MESSAGE);
    } finally {
      await close();
    }
  });

  it("continues with a different limit or a default passed explicitly", async () => {
    const { client, close, eventId } = await seedPagingEvent();

    try {
      const firstPage = await callPage(client, "list_registrations", { eventId, limit: 1 });

      const restPage = await callPage(client, "list_registrations", {
        eventId,
        sort: "registered",
        order: "desc",
        limit: 2,
        cursor: firstPage.nextCursor,
      });

      expect(restPage.items).toHaveLength(2);
      expect(restPage.isDone).toBe(true);
    } finally {
      await close();
    }
  });

  it("pages through three items in exactly three pages", async () => {
    const { client, close, eventId } = await seedPagingEvent();

    try {
      for (const name of ["list_registrations", "list_participant_fields", "list_waitlist"]) {
        const pages = await pageThrough(client, name, { eventId });

        expect(pages.map((page) => page.items.length)).toEqual([1, 1, 1]);
        expect(new Set(pages.flatMap((page) => page.items.map((item) => item.id))).size).toBe(3);
        expect(pages.map((page) => page.isDone)).toEqual([false, false, true]);
        expect(pages.at(-1)?.nextCursor).toBeNull();
      }
    } finally {
      await close();
    }
  });

  it("ends a search with two matches on the second page", async () => {
    const { client, close, eventId } = await seedPagingEvent();

    try {
      for (const name of ["search_registrations", "list_waitlist", "list_checkouts"]) {
        const pages = await pageThrough(client, name, { eventId, query: "Sam" });

        expect(pages.map((page) => page.items.length)).toEqual([1, 1]);
        expect(pages.map((page) => page.isDone)).toEqual([false, true]);
        expect(pages.at(-1)?.nextCursor).toBeNull();
      }
    } finally {
      await close();
    }
  });

  it("peeks past a full search page so the last match ends the search", async () => {
    const searchArgs = { eventId: "event-1", query: "Sam", limit: 1 };
    const fetchPage = vi.fn<typeof fetchProductionSearchPage>(fetchProductionSearchPage);

    const firstResult = await mcpPageResult(
      "search_registrations",
      searchArgs,
      fetchPage,
      (name) => name,
      {
        peekPastFullPage: true,
      },
    );

    const first = pageSchema.omit({ items: true }).parse(firstResult.structuredContent);

    expect(first.isDone).toBe(false);

    const lastResult = await mcpPageResult(
      "search_registrations",
      { ...searchArgs, cursor: first.nextCursor ?? undefined },
      fetchPage,
      (name) => name,
      { peekPastFullPage: true },
    );

    expect(lastResult.structuredContent).toEqual({
      items: ["Sam Beta"],
      nextCursor: null,
      isDone: true,
    });
    expect(fetchPage).toHaveBeenLastCalledWith({ numItems: 1, cursor: "after-beta" });
  });
});
