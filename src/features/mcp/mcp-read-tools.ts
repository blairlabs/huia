import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { McpCallerContext } from "@/features/mcp/mcp-convex-client";
import {
  auditLogEntryOutputSchema,
  auditLogTargetOutputSchema,
  campaignDetailOutputSchema,
  campaignSummaryOutputSchema,
  checkoutDetailOutputSchema,
  checkoutSummaryOutputSchema,
  discountCodeFromDoc,
  discountCodeOutputSchema,
  eventDetailOutputSchema,
  eventSummaryFromDoc,
  eventSummaryOutputSchema,
  organizationOutputFromDoc,
  organizationOutputSchema,
  participantFieldOutputFromDoc,
  participantFieldOutputSchema,
  registrationFromRow,
  registrationOutputSchema,
  waitlistEntryFromDoc,
  waitlistEntryOutputSchema,
} from "@/features/mcp/mcp-schemas";
import {
  defineMcpTool,
  emptyStringAsUndefined,
  mcpPageResult,
  mcpPaginationInputFields,
  mcpToolError,
  mcpToolSuccess,
  optionalStringInput,
  paginatedOutputSchema,
  READ_TOOL_ANNOTATIONS,
  mcpId,
} from "@/features/mcp/mcp-tool-helpers";
import type { AnyMcpToolDefinition } from "@/features/mcp/mcp-tool-helpers";
import { asId } from "@/lib/ids";
import { EVENT_STATUSES, PUBLIC_EVENT_STATUSES } from "@/shared/event-status";
import { CURRENCY_CODE } from "@/shared/money";
import { disputeStatusSchema } from "@/shared/payment-disputes";
import { paymentFilterSchema } from "@/shared/payments";
import { hasPermission } from "@/shared/permissions";
import type { Permission } from "@/shared/permissions";
import {
  checkInFilterSchema,
  participantSortSchema,
  sortOrderSchema,
  waitlistSortSchema,
} from "@/shared/table-page";
import { casesHandled } from "@/shared/defects";

const FETCH_TYPES = [
  { type: "organization", permission: "org:read" },
  { type: "event", permission: "events:read" },
  { type: "registration", permission: "participants:read" },
  { type: "waitlist_entry", permission: "waitlist:manage" },
  { type: "checkout", permission: "payments:read" },
  { type: "discount_code", permission: "discounts:manage" },
  { type: "campaign", permission: "campaigns:manage" },
] as const satisfies readonly { readonly type: string; readonly permission: Permission }[];

type FetchType = (typeof FETCH_TYPES)[number]["type"];

function allowedFetchTypes(caller: McpCallerContext): [FetchType, ...FetchType[]] {
  const allowed: FetchType[] = [];

  for (const entry of FETCH_TYPES) {
    if (hasPermission(caller.role, entry.permission)) allowed.push(entry.type);
  }

  if (allowed.length === 0) return ["organization"];

  // SAFETY: Non-empty array checked immediately above; TypeScript cannot narrow array.length > 0 to a tuple.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- Non-empty tuple after length guard.
  return allowed as [FetchType, ...FetchType[]];
}

function buildFetchTool(caller: McpCallerContext): AnyMcpToolDefinition {
  const types = allowedFetchTypes(caller);
  const typeEnum = z.enum(types);

  return defineMcpTool({
    name: "fetch",
    title: "Fetch record",
    description: `Fetch a single Huia record by type and id. Supported types for your role: ${types.join(", ")}. Omit id only when fetching the single organization.`,
    scope: "read",
    permission: "org:read",
    annotations: READ_TOOL_ANNOTATIONS,
    inputSchema: z.object({
      type: typeEnum,
      id: optionalStringInput(),
    }),
    outputSchema: z.object({
      type: typeEnum,
      item: z.union([
        organizationOutputSchema,
        eventDetailOutputSchema,
        registrationOutputSchema,
        waitlistEntryOutputSchema,
        checkoutDetailOutputSchema,
        discountCodeOutputSchema,
        campaignDetailOutputSchema,
      ]),
    }),
    fallbackError: "Could not fetch the requested record. Try again.",
    handler: async ({ type, id }, { convex }) => {
      if (type === "organization") {
        const org = await convex.query(api.organizations.get, {});

        if (id !== undefined && id !== org._id) {
          return mcpToolError("Organisation not found. Omit id to fetch the organisation.");
        }

        return mcpToolSuccess({
          type: "organization",
          item: organizationOutputFromDoc(org),
        });
      }

      if (!id)
        return mcpToolError(`Provide an id to fetch ${type === "event" ? "an" : "a"} ${type}.`);

      switch (type) {
        case "event": {
          const event = await convex.query(api.mcp.getEvent, { id });

          return event
            ? mcpToolSuccess({ type, item: event })
            : mcpToolError("Event not found. Check the id with list_events.");
        }

        case "registration": {
          const registration = await convex.query(api.mcp.getRegistration, { id });

          return registration
            ? mcpToolSuccess({ type, item: registration })
            : mcpToolError("Registration not found. Check the id with list_registrations.");
        }

        case "waitlist_entry": {
          const entry = await convex.query(api.mcp.getWaitlistEntry, { id });

          return entry
            ? mcpToolSuccess({ type, item: entry })
            : mcpToolError("Waitlist entry not found. Check the id with list_waitlist.");
        }

        case "checkout": {
          const checkout = await convex.query(api.mcp.getCheckout, { id });

          return checkout
            ? mcpToolSuccess({ type, item: checkout })
            : mcpToolError("Checkout not found. Check the id with list_checkouts.");
        }

        case "discount_code": {
          const discountCode = await convex.query(api.mcp.getDiscountCode, { id });

          return discountCode
            ? mcpToolSuccess({ type, item: discountCode })
            : mcpToolError("Discount code not found. Check the id with list_discount_codes.");
        }

        case "campaign": {
          const campaign = await convex.query(api.mcp.getCampaign, { id });

          return campaign
            ? mcpToolSuccess({ type, item: campaign })
            : mcpToolError("Campaign not found. Check the id with list_campaigns.");
        }

        default:
          return casesHandled(type);
      }
    },
  });
}

function buildListEventsTool(caller: McpCallerContext): AnyMcpToolDefinition {
  const canReadDrafts = hasPermission(caller.role, "events:read-drafts");
  const statusValues = canReadDrafts ? EVENT_STATUSES : PUBLIC_EVENT_STATUSES;

  return defineMcpTool({
    name: "list_events",
    title: "List events",
    description: "List the Organisation's Events, optionally by status.",
    scope: "read",
    permission: "events:read",
    annotations: READ_TOOL_ANNOTATIONS,
    inputSchema: z.object({
      status: emptyStringAsUndefined(z.enum(statusValues).optional()),
      order: emptyStringAsUndefined(sortOrderSchema.default("desc")),
      ...mcpPaginationInputFields,
    }),
    outputSchema: paginatedOutputSchema(eventSummaryOutputSchema),
    fallbackError: "Could not list events. Try again.",
    handler: async (args, { convex }) =>
      await mcpPageResult(
        "list_events",
        args,
        async (paginationOpts) =>
          await convex.query(api.events.queries.listPage, {
            status: args.status,
            order: args.order,
            paginationOpts,
          }),
        eventSummaryFromDoc,
      ),
  });
}

const listRegistrationsTool = defineMcpTool({
  name: "list_registrations",
  title: "List registrations",
  description: "List an Event's Registrations, with sorting and a Check-in filter.",
  scope: "read",
  permission: "participants:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    sort: emptyStringAsUndefined(participantSortSchema.default("registered")),
    order: emptyStringAsUndefined(sortOrderSchema.default("desc")),
    checkIn: emptyStringAsUndefined(
      checkInFilterSchema.optional().describe("Requires sort=registered."),
    ),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(registrationOutputSchema),
  fallbackError: "Could not list registrations. Try again.",
  ids: { eventId: "events" },
  handler: async (args, { convex }) => {
    if (args.checkIn !== undefined && args.sort !== "registered") {
      return mcpToolError(
        "checkIn requires sort=registered (the default); omit sort or set it to registered.",
      );
    }

    const fields = await convex.query(api.mcp.participantFieldKeysForEvent, {
      eventId: args.eventId,
    });

    return await mcpPageResult(
      "list_registrations",
      args,
      async (paginationOpts) =>
        await convex.query(api.registrations.listPage, {
          eventId: asId<"events">(args.eventId),
          sort: args.sort,
          order: args.order,
          checkIn: args.checkIn,
          paginationOpts,
        }),
      (row) => registrationFromRow(row, fields ?? []),
    );
  },
});

const searchRegistrationsTool = defineMcpTool({
  name: "search_registrations",
  title: "Search registrations",
  description:
    "Search an Event's Registrations by Participant name, email, phone number or select answer.",
  scope: "read",
  permission: "participants:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    query: z.string().min(1),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(registrationOutputSchema),
  fallbackError: "Could not search registrations. Try again.",
  ids: { eventId: "events" },
  handler: async (args, { convex }) => {
    const fields = await convex.query(api.mcp.participantFieldKeysForEvent, {
      eventId: args.eventId,
    });

    return await mcpPageResult(
      "search_registrations",
      args,
      async (paginationOpts) =>
        await convex.query(api.registrations.searchPage, {
          eventId: asId<"events">(args.eventId),
          term: args.query,
          paginationOpts,
        }),
      (row) => registrationFromRow(row, fields ?? []),
      { peekPastFullPage: true },
    );
  },
});

const listWaitlistTool = defineMcpTool({
  name: "list_waitlist",
  title: "List waitlist entries",
  description: "List an Event's Waitlist Entries, or search them by name or email.",
  scope: "read",
  permission: "waitlist:manage",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    query: optionalStringInput(),
    sort: emptyStringAsUndefined(
      waitlistSortSchema.default("joined").describe("Ignored with query."),
    ),
    order: emptyStringAsUndefined(sortOrderSchema.default("desc").describe("Ignored with query.")),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(waitlistEntryOutputSchema),
  fallbackError: "Could not list waitlist entries. Try again.",
  ids: { eventId: "events" },
  handler: async (args, { convex }) => {
    const { eventId, query, sort, order } = args;

    return await mcpPageResult(
      "list_waitlist",
      args,
      async (paginationOpts) =>
        query
          ? await convex.query(api.waitlist.searchPage, {
              eventId: asId<"events">(eventId),
              term: query,
              paginationOpts,
            })
          : await convex.query(api.waitlist.listPage, {
              eventId: asId<"events">(eventId),
              sort,
              order,
              paginationOpts,
            }),
      waitlistEntryFromDoc,
      { peekPastFullPage: query !== undefined },
    );
  },
});

const listCheckoutsTool = defineMcpTool({
  name: "list_checkouts",
  title: "List checkouts",
  description: "List or search an Event's paid Checkouts. Use filter or query, not both.",
  scope: "read",
  permission: "payments:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    query: optionalStringInput("Participant name or email."),
    filter: emptyStringAsUndefined(paymentFilterSchema.optional()),
    order: emptyStringAsUndefined(sortOrderSchema.default("desc").describe("Ignored with query.")),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(checkoutSummaryOutputSchema),
  fallbackError: "Could not list checkouts. Try again.",
  ids: { eventId: "events" },
  handler: async (args, { convex }) => {
    const { eventId, query, filter, order } = args;

    if (query && filter) {
      return mcpToolError("Use either query or filter when listing checkouts, not both.");
    }

    return await mcpPageResult(
      "list_checkouts",
      args,
      async (paginationOpts) =>
        query
          ? await convex.query(api.payments.searchPage, {
              eventId: asId<"events">(eventId),
              term: query,
              paginationOpts,
            })
          : await convex.query(api.payments.listPage, {
              eventId: asId<"events">(eventId),
              filter,
              order,
              paginationOpts,
            }),
      (row) => ({
        id: row._id,
        attendeeName: row.attendeeName,
        attendeeEmail: row.attendeeEmail,
        amountCents: row.amountCents,
        currency: CURRENCY_CODE,
        discount: row.discount,
        state: row.state,
        disputeStatus: row.disputeStatus,
        completedAt: row.completedAt,
        stripePaymentIntentId: row.stripePaymentIntentId,
        stripeUrl: row.stripeUrl,
        createdAt: row._creationTime,
      }),
      { peekPastFullPage: query !== undefined },
    );
  },
});

const disputedTicketOutputSchema = z.object({
  checkoutId: z.string(),
  registrationId: z.string().nullable(),
  ticketId: z.string().nullable(),
  attendeeName: z.string(),
  attendeeEmail: z.string(),
  amountCents: z.number(),
  currency: z.string(),
  ticketRestriction: z.enum(["suspended", "void"]).nullable(),
  disputeStatus: disputeStatusSchema.nullable(),
  stripeDisputeId: z.string().nullable(),
  canDecide: z.boolean(),
  updatedAt: z.number(),
});

const listDisputedTicketsTool = defineMcpTool({
  name: "list_disputed_tickets",
  title: "List disputed tickets",
  description:
    "List an Event's disputed Checkouts and their Tickets, and whether decide_disputed_ticket can restore or void each Suspended Ticket yet.",
  scope: "read",
  permission: "participants:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    order: emptyStringAsUndefined(sortOrderSchema.default("desc")),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(disputedTicketOutputSchema),
  fallbackError: "Could not list disputed tickets. Try again.",
  ids: { eventId: "events" },
  handler: async (args, { convex }) =>
    await mcpPageResult(
      "list_disputed_tickets",
      args,
      async (paginationOpts) =>
        await convex.query(api.checkouts.disputes.listPage, {
          eventId: asId<"events">(args.eventId),
          order: args.order,
          paginationOpts,
        }),
      (row) => row,
    ),
});

const getEventRevenueTool = defineMcpTool({
  name: "get_event_revenue",
  title: "Get event revenue",
  description:
    "Get total completed Checkout revenue in cents for an Event, plus whether the read cap was reached.",
  scope: "read",
  permission: "payments:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
  }),
  outputSchema: z.object({
    eventId: z.string(),
    paidCents: z.number(),
    currency: z.string(),
    capped: z.boolean(),
  }),
  fallbackError: "Could not get event revenue. Try again.",
  ids: { eventId: "events" },
  handler: async ({ eventId }, { convex }) => {
    const revenue = await convex.query(api.payments.revenueForEvent, {
      eventId: asId<"events">(eventId),
    });

    return mcpToolSuccess({
      eventId,
      paidCents: revenue.paidCents,
      currency: CURRENCY_CODE,
      capped: revenue.capped,
    });
  },
});

const getEventAnalyticsTool = defineMcpTool({
  name: "get_event_analytics",
  title: "Get event analytics",
  description: "Get registration count, checked-in count, and attendance rate for an Event.",
  scope: "read",
  permission: "analytics:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
  }),
  outputSchema: z.object({
    eventId: z.string(),
    registrations: z.number(),
    checkedIn: z.number(),
    attendanceRate: z.number(),
  }),
  fallbackError: "Could not get event analytics. Try again.",
  ids: { eventId: "events" },
  handler: async ({ eventId }, { convex }) => {
    const stats = await convex.query(api.analytics.forEvent, {
      eventId: asId<"events">(eventId),
    });

    if (!stats) return mcpToolError("Event not found. Check the id with list_events.");

    return mcpToolSuccess({
      eventId,
      registrations: stats.registrations,
      checkedIn: stats.checkedIn,
      attendanceRate: stats.attendanceRate,
    });
  },
});

const listParticipantFieldsTool = defineMcpTool({
  name: "list_participant_fields",
  title: "List participant fields",
  description: "List an Event's Participant Fields in display order.",
  scope: "read",
  permission: "participants:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    includeArchived: emptyStringAsUndefined(z.boolean().default(true)),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(participantFieldOutputSchema),
  fallbackError: "Could not list participant fields. Try again.",
  ids: { eventId: "events" },
  handler: async (args, { convex }) =>
    await mcpPageResult(
      "list_participant_fields",
      args,
      async ({ numItems, cursor }) =>
        await convex.query(api.participantFields.listPage, {
          eventId: asId<"events">(args.eventId),
          includeArchived: args.includeArchived,
          cursor,
          limit: numItems,
        }),
      participantFieldOutputFromDoc,
    ),
});

const listDiscountCodesTool = defineMcpTool({
  name: "list_discount_codes",
  title: "List discount codes",
  description: "List an Event's Discount Codes.",
  scope: "read",
  permission: "discounts:manage",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    order: emptyStringAsUndefined(sortOrderSchema.default("desc")),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(discountCodeOutputSchema),
  fallbackError: "Could not list discount codes. Try again.",
  ids: { eventId: "events" },
  handler: async (args, { convex }) =>
    await mcpPageResult(
      "list_discount_codes",
      args,
      async (paginationOpts) =>
        await convex.query(api.discountCodes.listPage, {
          eventId: asId<"events">(args.eventId),
          order: args.order,
          paginationOpts,
        }),
      discountCodeFromDoc,
    ),
});

const listCampaignsTool = defineMcpTool({
  name: "list_campaigns",
  title: "List campaigns",
  description: "List an Event's Campaigns.",
  scope: "read",
  permission: "campaigns:manage",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: mcpId(),
    order: emptyStringAsUndefined(sortOrderSchema.default("desc")),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(campaignSummaryOutputSchema),
  fallbackError: "Could not list campaigns. Try again.",
  ids: { eventId: "events" },
  handler: async (args, { convex }) =>
    await mcpPageResult(
      "list_campaigns",
      args,
      async (paginationOpts) =>
        await convex.query(api.communications.campaigns.listPage, {
          eventId: asId<"events">(args.eventId),
          order: args.order,
          paginationOpts,
        }),
      (campaign) => ({
        id: campaign._id,
        subject: campaign.subject,
        status: campaign.status,
        recipientCount: campaign.recipientCount,
        scheduledFor: campaign.scheduledFor ?? null,
        sentAt: campaign.sentAt ?? null,
        createdAt: campaign._creationTime,
      }),
    ),
});

function auditLogTargetOutput(target: {
  readonly id: string;
  readonly registrationId?: string;
  readonly label: string;
  readonly changes: readonly {
    readonly field: string;
    readonly before?: string;
    readonly after?: string;
  }[];
}) {
  return {
    id: target.id,
    registrationId: target.registrationId ?? null,
    label: target.label,
    changes: target.changes.map((change) => ({
      field: change.field,
      before: change.before ?? null,
      after: change.after ?? null,
    })),
  };
}

const searchAuditLogTool = defineMcpTool({
  name: "search_audit_log",
  title: "Search audit log",
  description:
    "Search the audit log by text or record id, actor user id, action, Event and time range. For an entry with paginatedTargets: true, read its targets with list_audit_log_targets.",
  scope: "read",
  permission: "audit-log:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    query: optionalStringInput("Search text or record id."),
    actor: optionalStringInput("Actor user id."),
    action: optionalStringInput("Exact action label."),
    eventId: optionalStringInput(),
    from: emptyStringAsUndefined(z.number().optional().describe("Inclusive, epoch ms.")),
    until: emptyStringAsUndefined(z.number().optional().describe("Exclusive, epoch ms.")),
    order: emptyStringAsUndefined(
      sortOrderSchema
        .default("desc")
        .describe(
          "Sort direction (asc or desc). Applies when query is omitted, is a record id, or when from or until is set; plain text search without a date bound returns relevance order.",
        ),
    ),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(auditLogEntryOutputSchema),
  fallbackError: "Could not search the audit log. Try again.",
  handler: async (args, { convex }) =>
    await mcpPageResult(
      "search_audit_log",
      args,
      async (paginationOpts) =>
        await convex.query(api.auditLog.listPage, {
          filters: {
            term: args.query,
            actor: args.actor,
            action: args.action,
            event: args.eventId,
            from: args.from,
            until: args.until,
            order: args.order,
          },
          paginationOpts,
        }),
      (entry) => ({
        id: entry._id,
        actorId: entry.actorId,
        actorName: entry.actorName,
        actorRole: entry.actorRole,
        via: entry.via ?? null,
        action: entry.action,
        eventId: entry.eventId ?? null,
        eventName: entry.eventName ?? null,
        targets: entry.targets.map(auditLogTargetOutput),
        paginatedTargets: entry.paginatedTargets === true,
        createdAt: entry._creationTime,
      }),
    ),
});

const listAuditLogTargetsTool = defineMcpTool({
  name: "list_audit_log_targets",
  title: "List audit log targets",
  description: "List the targets of a bulk audit log entry (one with paginatedTargets: true).",
  scope: "read",
  permission: "audit-log:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    entryId: mcpId(),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(auditLogTargetOutputSchema),
  fallbackError: "Could not list audit log targets. Try again.",
  ids: { entryId: "auditLog" },
  handler: async (args, { convex }) =>
    await mcpPageResult(
      "list_audit_log_targets",
      args,
      async (paginationOpts) =>
        await convex.query(api.auditLog.listTargets, {
          entryId: asId<"auditLog">(args.entryId),
          paginationOpts,
        }),
      (row) => auditLogTargetOutput(row.target),
    ),
});

/**
 * Build the MCP read tools, with the fetch schema narrowed to record types and the event-list schema narrowed to Event statuses the caller's role can read.
 */
export function buildReadMcpTools(caller: McpCallerContext): AnyMcpToolDefinition[] {
  return [
    buildFetchTool(caller),
    buildListEventsTool(caller),
    listRegistrationsTool,
    searchRegistrationsTool,
    listWaitlistTool,
    listCheckoutsTool,
    listDisputedTicketsTool,
    getEventRevenueTool,
    getEventAnalyticsTool,
    listParticipantFieldsTool,
    listDiscountCodesTool,
    listCampaignsTool,
    searchAuditLogTool,
    listAuditLogTargetsTool,
  ];
}
