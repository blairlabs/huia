import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import type { McpCallerContext } from "@/features/mcp/mcp-convex-client";
import {
  defineMcpTool,
  emptyStringAsUndefined,
  mcpPaginationInputFields,
  mcpToolError,
  mcpToolSuccess,
  optionalStringInput,
  paginatedOutputSchema,
  READ_TOOL_ANNOTATIONS,
  toPaginatedOutput,
  type AnyMcpToolDefinition,
} from "@/features/mcp/mcp-tool-helpers";
import { asId } from "@/lib/ids";
import { discountCodeTypeSchema } from "@/shared/discount-codes";
import { EVENT_STATUSES, PUBLIC_EVENT_STATUSES } from "@/shared/event-status";
import { CURRENCY_CODE } from "@/shared/money";
import { organizationLinkPlatformSchema } from "@/shared/organizations";
import { participantAnswerValueSchema } from "@/shared/participant-answers";
import { participantFieldTypeSchema } from "@/shared/participant-fields";
import { disputeStatusSchema } from "@/shared/payment-disputes";
import { PAYMENT_STATES, paymentFilterSchema } from "@/shared/payments";
import { hasPermission, type Permission } from "@/shared/permissions";
import { phoneCountryOrDefault } from "@/shared/phone";
import { richTextToPlainText } from "@/shared/rich-text-plain-text";
import { spotsRemaining } from "@/shared/seats";
import {
  checkInFilterSchema,
  participantSortSchema,
  sortOrderSchema,
  waitlistSortSchema,
} from "@/shared/table-page";

const eventStatusSchema = z.enum(EVENT_STATUSES);

const paymentStateSchema = z.enum(PAYMENT_STATES);

const campaignStatusSchema = z.enum(["scheduled", "sending", "sent", "canceled"]);

const waitlistNotificationStatusSchema = z.enum(["idle", "queued", "notified", "failed"]);

const fieldValueEntrySchema = z.object({
  labelSnapshot: z.string(),
  typeSnapshot: participantFieldTypeSchema,
  value: participantAnswerValueSchema,
});

const fieldValuesOutputSchema = z.record(z.string(), fieldValueEntrySchema);

const checkInSessionSchema = z.object({
  id: z.string(),
  name: z.string(),
  checkedInCount: z.number(),
  deletingAt: z.number().nullable(),
});

const organizationOutputSchema = z.object({
  id: z.string(),
  name: z.string(),
  timeZone: z.string(),
  phoneCountry: z.string(),
  currency: z.string(),
  accentColor: z.string().nullable(),
  publicDescription: z.string().nullable(),
  termsUrl: z.string().nullable(),
  privacyUrl: z.string().nullable(),
  refundPolicyUrl: z.string().nullable(),
  allowAiAssistants: z.boolean(),
  links: z.array(
    z.object({
      id: z.string(),
      platform: organizationLinkPlatformSchema,
      url: z.string(),
    }),
  ),
  iconUrl: z.string().nullable(),
  logoUrl: z.string().nullable(),
  updatedAt: z.number(),
});

const eventSummaryOutputSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  status: eventStatusSchema,
  isPublic: z.boolean(),
  publishedAt: z.number().nullable(),
  location: z.string().nullable(),
  startDate: z.number().nullable(),
  endDate: z.number().nullable(),
  startTime: z.number().nullable(),
  endTime: z.number().nullable(),
  ticketPriceCents: z.number(),
  currency: z.string(),
  capacity: z.number(),
  spotsRemaining: z.number().nullable(),
  registeredCount: z.number(),
  checkedInCount: z.number(),
  waitlistCount: z.number(),
  heldCount: z.number(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const eventDetailOutputSchema = eventSummaryOutputSchema.extend({
  description: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  contactEmail: z.string().nullable(),
  allowMultipleRegistrationsPerEmail: z.boolean(),
  allowlistOnly: z.boolean(),
  waitlistConfirmationText: z.string().nullable(),
  imageUrl: z.string().nullable(),
  checkInSessions: z.array(checkInSessionSchema),
  activeCheckInSessionId: z.string(),
});

const safeTicketOutputSchema = z.object({
  id: z.string(),
  hasCheckIn: z.boolean(),
  checkIns: z.record(z.string(), z.object({ at: z.number(), by: z.string() })),
  restriction: z.object({ kind: z.enum(["suspended", "void"]) }).nullable(),
  updatedAt: z.number(),
});

const registrationOutputSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  attendeeName: z.string(),
  attendeeEmail: z.string(),
  fieldValues: fieldValuesOutputSchema,
  capacityReleasedAt: z.number().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
  ticket: safeTicketOutputSchema.nullable(),
});

const waitlistEntryOutputSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  name: z.string(),
  email: z.string(),
  notificationStatus: waitlistNotificationStatusSchema,
  notificationQueuedAt: z.number().nullable(),
  notifiedAt: z.number().nullable(),
  notificationError: z.string().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const checkoutSummaryOutputSchema = z.object({
  id: z.string(),
  attendeeName: z.string(),
  attendeeEmail: z.string(),
  amountCents: z.number(),
  currency: z.string(),
  discount: z.object({ code: z.string(), amountCents: z.number() }).nullable(),
  state: paymentStateSchema,
  disputeStatus: disputeStatusSchema.nullable(),
  completedAt: z.number().nullable(),
  stripePaymentIntentId: z.string().nullable(),
  stripeUrl: z.string().nullable(),
  createdAt: z.number(),
});

const checkoutDetailOutputSchema = checkoutSummaryOutputSchema.extend({
  eventId: z.string(),
  registrationId: z.string().nullable(),
  fieldValues: fieldValuesOutputSchema,
  expiresAt: z.number(),
  updatedAt: z.number(),
});

const discountCodeOutputSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  code: z.string(),
  type: discountCodeTypeSchema,
  value: z.number(),
  maxUses: z.number().nullable(),
  usedCount: z.number(),
  active: z.boolean(),
  validFrom: z.number().nullable(),
  validUntil: z.number().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const campaignSummaryOutputSchema = z.object({
  id: z.string(),
  subject: z.string(),
  status: campaignStatusSchema,
  recipientCount: z.number(),
  scheduledFor: z.number().nullable(),
  sentAt: z.number().nullable(),
  createdAt: z.number(),
});

const campaignDetailOutputSchema = campaignSummaryOutputSchema.extend({
  eventId: z.string(),
  bodyText: z.string(),
  problemCount: z.number(),
  problemCountCapped: z.boolean(),
  updatedAt: z.number(),
});

const participantFieldOutputSchema = z.object({
  id: z.string(),
  eventId: z.string(),
  key: z.string(),
  label: z.string(),
  type: participantFieldTypeSchema,
  filledBy: z.enum(["participant", "admin"]),
  required: z.boolean(),
  options: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      removedAt: z.number().nullable(),
    }),
  ),
  order: z.number(),
  answerCount: z.number(),
  hasAnswers: z.boolean(),
  optionsRevision: z.number(),
  archivedAt: z.number().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const auditLogTargetOutputSchema = z.object({
  id: z.string(),
  registrationId: z.string().nullable(),
  label: z.string(),
  changes: z.array(
    z.object({
      field: z.string(),
      before: z.string().nullable(),
      after: z.string().nullable(),
    }),
  ),
});

const auditLogEntryOutputSchema = z.object({
  id: z.string(),
  actorId: z.string(),
  actorName: z.string(),
  actorRole: z.enum(["admin", "helper"]),
  via: z.object({ kind: z.literal("mcp"), clientName: z.string() }).nullable(),
  action: z.string(),
  eventId: z.string().nullable(),
  eventName: z.string().nullable(),
  targets: z.array(auditLogTargetOutputSchema),
  paginatedTargets: z.boolean(),
  createdAt: z.number(),
});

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

function eventSummaryFromDoc(event: Doc<"events">) {
  return {
    id: event._id,
    slug: event.slug,
    name: event.name,
    status: event.status,
    isPublic: event.isPublic,
    publishedAt: event.publishedAt ?? null,
    location: event.location ?? null,
    startDate: event.startDate ?? null,
    endDate: event.endDate ?? null,
    startTime: event.startTime ?? null,
    endTime: event.endTime ?? null,
    ticketPriceCents: event.ticketPriceCents,
    currency: CURRENCY_CODE,
    capacity: event.capacity,
    spotsRemaining: spotsRemaining(event),
    registeredCount: event.registeredCount,
    checkedInCount: event.checkedInCount,
    waitlistCount: event.waitlistCount,
    heldCount: event.heldCount,
    createdAt: event._creationTime,
    updatedAt: event.updatedAt,
  };
}

function registrationFromRow(row: Doc<"registrations"> & { ticket: Doc<"tickets"> | null }) {
  return {
    id: row._id,
    eventId: row.eventId,
    attendeeName: row.attendeeName,
    attendeeEmail: row.attendeeEmail,
    fieldValues: row.fieldValues,
    capacityReleasedAt: row.capacityReleasedAt ?? null,
    createdAt: row._creationTime,
    updatedAt: row.updatedAt,
    ticket: row.ticket
      ? {
          id: row.ticket._id,
          hasCheckIn: row.ticket.hasCheckIn,
          checkIns: row.ticket.checkIns,
          restriction: row.ticket.restriction ? { kind: row.ticket.restriction.kind } : null,
          updatedAt: row.ticket.updatedAt,
        }
      : null,
  };
}

function waitlistNotificationStatus(
  entry: Pick<Doc<"waitlistEntries">, "notificationQueuedAt" | "notifiedAt" | "notificationError">,
): z.output<typeof waitlistNotificationStatusSchema> {
  if (entry.notifiedAt !== undefined) return "notified";

  if (entry.notificationQueuedAt !== undefined) return "queued";

  if (entry.notificationError !== undefined) return "failed";

  return "idle";
}

function waitlistEntryFromDoc(entry: Doc<"waitlistEntries">) {
  return {
    id: entry._id,
    eventId: entry.eventId,
    name: entry.name,
    email: entry.email,
    notificationStatus: waitlistNotificationStatus(entry),
    notificationQueuedAt: entry.notificationQueuedAt ?? null,
    notifiedAt: entry.notifiedAt ?? null,
    notificationError: entry.notificationError ?? null,
    createdAt: entry._creationTime,
    updatedAt: entry.updatedAt,
  };
}

function discountCodeFromDoc(code: Doc<"discountCodes">) {
  return {
    id: code._id,
    eventId: code.eventId,
    code: code.code,
    type: code.type,
    value: code.value,
    maxUses: code.maxUses ?? null,
    usedCount: code.usedCount,
    active: code.active,
    validFrom: code.validFrom ?? null,
    validUntil: code.validUntil ?? null,
    createdAt: code._creationTime,
    updatedAt: code.updatedAt,
  };
}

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
      type: typeEnum.describe("Record type to fetch."),
      id: optionalStringInput(
        "Record id. Optional for organization; required for all other types.",
      ),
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
    fallbackError: "Could not fetch the requested record.",
    handler: async ({ type, id }, { convex }) => {
      if (type === "organization") {
        const org = await convex.query(api.organizations.get, {});

        if (id !== undefined && id !== org._id) {
          return mcpToolError("Organisation not found");
        }

        return mcpToolSuccess({
          type: "organization",
          item: {
            id: org._id,
            name: org.name,
            timeZone: org.timeZone,
            phoneCountry: phoneCountryOrDefault(org.phoneCountry),
            currency: CURRENCY_CODE,
            accentColor: org.accentColor ?? null,
            publicDescription: richTextToPlainText(org.publicDescription) || null,
            termsUrl: org.termsUrl ?? null,
            privacyUrl: org.privacyUrl ?? null,
            refundPolicyUrl: org.refundPolicyUrl ?? null,
            allowAiAssistants: org.allowAiAssistants !== false,
            links: org.links,
            iconUrl: org.iconUrl,
            logoUrl: org.logoUrl,
            updatedAt: org.updatedAt,
          },
        });
      }

      if (!id) return mcpToolError(`Provide an id to fetch a ${type}.`);

      switch (type) {
        case "event": {
          const event = await convex.query(api.mcp.getEvent, { id });

          return event ? mcpToolSuccess({ type, item: event }) : mcpToolError("Event not found");
        }

        case "registration": {
          const registration = await convex.query(api.mcp.getRegistration, { id });

          return registration
            ? mcpToolSuccess({ type, item: registration })
            : mcpToolError("Registration not found");
        }

        case "waitlist_entry": {
          const entry = await convex.query(api.mcp.getWaitlistEntry, { id });

          return entry
            ? mcpToolSuccess({ type, item: entry })
            : mcpToolError("Waitlist entry not found");
        }

        case "checkout": {
          const checkout = await convex.query(api.mcp.getCheckout, { id });

          return checkout
            ? mcpToolSuccess({ type, item: checkout })
            : mcpToolError("Checkout not found");
        }

        case "discount_code": {
          const discountCode = await convex.query(api.mcp.getDiscountCode, { id });

          return discountCode
            ? mcpToolSuccess({ type, item: discountCode })
            : mcpToolError("Discount code not found");
        }

        case "campaign": {
          const campaign = await convex.query(api.mcp.getCampaign, { id });

          return campaign
            ? mcpToolSuccess({ type, item: campaign })
            : mcpToolError("Campaign not found");
        }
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
    description:
      "List Events in the Organisation with cursor pagination and an optional status filter.",
    scope: "read",
    permission: "events:read",
    annotations: READ_TOOL_ANNOTATIONS,
    inputSchema: z.object({
      status: emptyStringAsUndefined(
        z.enum(statusValues).optional().describe("Optional Event status filter."),
      ),
      order: emptyStringAsUndefined(
        sortOrderSchema.default("desc").describe("Sort direction (asc or desc)."),
      ),
      ...mcpPaginationInputFields,
    }),
    outputSchema: paginatedOutputSchema(eventSummaryOutputSchema),
    fallbackError: "Could not list events.",
    handler: async ({ status, order, limit, cursor }, { convex }) => {
      const page = await convex.query(api.events.queries.listPage, {
        status,
        order,
        paginationOpts: { numItems: limit, cursor: cursor ?? null },
      });

      return mcpToolSuccess(
        toPaginatedOutput({
          ...page,
          page: page.page.map(eventSummaryFromDoc),
        }),
      );
    },
  });
}

const listRegistrationsTool = defineMcpTool({
  name: "list_registrations",
  title: "List registrations",
  description:
    "List Registrations for an Event with cursor pagination, sorting, and optional Check-in filtering.",
  scope: "read",
  permission: "participants:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    sort: emptyStringAsUndefined(
      participantSortSchema
        .default("registered")
        .describe("Sort column: name, email, or registered."),
    ),
    order: emptyStringAsUndefined(
      sortOrderSchema.default("desc").describe("Sort direction (asc or desc)."),
    ),
    checkIn: emptyStringAsUndefined(
      checkInFilterSchema
        .optional()
        .describe(
          "Optional Check-in filter (checked-in or not-checked-in). Requires sort=registered.",
        ),
    ),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(registrationOutputSchema),
  fallbackError: "Event not found",
  handler: async ({ eventId, sort, order, checkIn, limit, cursor }, { convex }) => {
    const page = await convex.query(api.registrations.listPage, {
      eventId: asId<"events">(eventId),
      sort,
      order,
      checkIn,
      paginationOpts: { numItems: limit, cursor: cursor ?? null },
    });

    return mcpToolSuccess(
      toPaginatedOutput({
        ...page,
        page: page.page.map(registrationFromRow),
      }),
    );
  },
});

const searchRegistrationsTool = defineMcpTool({
  name: "search_registrations",
  title: "Search registrations",
  description:
    "Search Registrations for an Event by Participant name, email, phone number, or select answer with cursor pagination.",
  scope: "read",
  permission: "participants:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    query: z.string().min(1).describe("Search term to match against Participant details."),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(registrationOutputSchema),
  fallbackError: "Event not found",
  handler: async ({ eventId, query, limit, cursor }, { convex }) => {
    const page = await convex.query(api.registrations.searchPage, {
      eventId: asId<"events">(eventId),
      term: query,
      paginationOpts: { numItems: limit, cursor: cursor ?? null },
    });

    return mcpToolSuccess(
      toPaginatedOutput({
        ...page,
        page: page.page.map(registrationFromRow),
      }),
    );
  },
});

const listWaitlistTool = defineMcpTool({
  name: "list_waitlist",
  title: "List waitlist entries",
  description:
    "List or search Waitlist Entries for an Event with cursor pagination. Pass query to search by name or email.",
  scope: "read",
  permission: "waitlist:manage",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    query: optionalStringInput("Optional search term to match Waitlist Entry names or emails."),
    sort: emptyStringAsUndefined(
      waitlistSortSchema
        .default("joined")
        .describe("Sort column when query is omitted: name, email, or joined."),
    ),
    order: emptyStringAsUndefined(
      sortOrderSchema
        .default("desc")
        .describe("Sort direction when query is omitted (asc or desc)."),
    ),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(waitlistEntryOutputSchema),
  fallbackError: "Event not found",
  handler: async ({ eventId, query, sort, order, limit, cursor }, { convex }) => {
    const paginationOpts = { numItems: limit, cursor: cursor ?? null };

    const page = query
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
        });

    return mcpToolSuccess(
      toPaginatedOutput({
        ...page,
        page: page.page.map(waitlistEntryFromDoc),
      }),
    );
  },
});

const listCheckoutsTool = defineMcpTool({
  name: "list_checkouts",
  title: "List checkouts",
  description:
    "List or search paid Checkouts for an Event with cursor pagination. Filter by payment state or disputed, or search by query.",
  scope: "read",
  permission: "payments:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    query: optionalStringInput("Optional search term to match Participant name or email."),
    filter: emptyStringAsUndefined(
      paymentFilterSchema
        .optional()
        .describe("Optional Checkout state filter (cannot be combined with query)."),
    ),
    order: emptyStringAsUndefined(
      sortOrderSchema
        .default("desc")
        .describe("Sort direction when query is omitted (asc or desc)."),
    ),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(checkoutSummaryOutputSchema),
  fallbackError: "Event not found",
  handler: async ({ eventId, query, filter, order, limit, cursor }, { convex }) => {
    if (query && filter) {
      return mcpToolError("Use either query or filter when listing checkouts, not both.");
    }

    const paginationOpts = { numItems: limit, cursor: cursor ?? null };

    const page = query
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
        });

    return mcpToolSuccess(
      toPaginatedOutput({
        ...page,
        page: page.page.map((row) => ({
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
        })),
      }),
    );
  },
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
    eventId: z.string().min(1).describe("The Event id."),
  }),
  outputSchema: z.object({
    eventId: z.string(),
    paidCents: z.number(),
    currency: z.string(),
    capped: z.boolean(),
  }),
  fallbackError: "Event not found",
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
    eventId: z.string().min(1).describe("The Event id."),
  }),
  outputSchema: z.object({
    eventId: z.string(),
    registrations: z.number(),
    checkedIn: z.number(),
    attendanceRate: z.number(),
  }),
  fallbackError: "Event not found",
  handler: async ({ eventId }, { convex }) => {
    const stats = await convex.query(api.analytics.forEvent, {
      eventId: asId<"events">(eventId),
    });

    if (!stats) return mcpToolError("Event not found");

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
  description: "List Participant Fields for an Event in display order with cursor pagination.",
  scope: "read",
  permission: "participants:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    includeArchived: emptyStringAsUndefined(
      z.boolean().default(true).describe("Whether to include archived Participant Fields."),
    ),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(participantFieldOutputSchema),
  fallbackError: "Event not found",
  handler: async ({ eventId, includeArchived, limit, cursor }, { convex }) => {
    const page = await convex.query(api.participantFields.listPage, {
      eventId: asId<"events">(eventId),
      includeArchived,
      cursor: cursor ?? null,
      limit,
    });

    return mcpToolSuccess(
      toPaginatedOutput({
        ...page,
        page: page.page.map((field) => ({
          id: field._id,
          eventId: field.eventId,
          key: field.key,
          label: field.label,
          type: field.type,
          filledBy: field.filledBy ?? "participant",
          required: field.required,
          options: (field.options ?? []).map((option) => ({
            id: option.id,
            label: option.label,
            removedAt: option.removedAt ?? null,
          })),
          order: field.order,
          answerCount: field.answerCount,
          hasAnswers: field.hasAnswers,
          optionsRevision: field.optionsRevision,
          archivedAt: field.archivedAt ?? null,
          createdAt: field._creationTime,
          updatedAt: field.updatedAt,
        })),
      }),
    );
  },
});

const listDiscountCodesTool = defineMcpTool({
  name: "list_discount_codes",
  title: "List discount codes",
  description: "List Discount Codes for an Event with cursor pagination.",
  scope: "read",
  permission: "discounts:manage",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    order: emptyStringAsUndefined(
      sortOrderSchema.default("desc").describe("Sort direction (asc or desc)."),
    ),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(discountCodeOutputSchema),
  fallbackError: "Event not found",
  handler: async ({ eventId, order, limit, cursor }, { convex }) => {
    const page = await convex.query(api.discountCodes.listPage, {
      eventId: asId<"events">(eventId),
      order,
      paginationOpts: { numItems: limit, cursor: cursor ?? null },
    });

    return mcpToolSuccess(
      toPaginatedOutput({
        ...page,
        page: page.page.map(discountCodeFromDoc),
      }),
    );
  },
});

const listCampaignsTool = defineMcpTool({
  name: "list_campaigns",
  title: "List campaigns",
  description: "List Campaigns for an Event with cursor pagination.",
  scope: "read",
  permission: "campaigns:manage",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    eventId: z.string().min(1).describe("The Event id."),
    order: emptyStringAsUndefined(
      sortOrderSchema.default("desc").describe("Sort direction (asc or desc)."),
    ),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(campaignSummaryOutputSchema),
  fallbackError: "Event not found",
  handler: async ({ eventId, order, limit, cursor }, { convex }) => {
    const page = await convex.query(api.communications.campaigns.listPage, {
      eventId: asId<"events">(eventId),
      order,
      paginationOpts: { numItems: limit, cursor: cursor ?? null },
    });

    return mcpToolSuccess(
      toPaginatedOutput({
        ...page,
        page: page.page.map((campaign) => ({
          id: campaign._id,
          subject: campaign.subject,
          status: campaign.status,
          recipientCount: campaign.recipientCount,
          scheduledFor: campaign.scheduledFor ?? null,
          sentAt: campaign.sentAt ?? null,
          createdAt: campaign._creationTime,
        })),
      }),
    );
  },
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
    "Search and filter the Organisation's audit log with cursor pagination. Filter by text or record id (query), actor user id, action label, Event id, and time range (epoch ms). When an entry has paginatedTargets: true, call list_audit_log_targets with its id to read the affected targets.",
  scope: "read",
  permission: "audit-log:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    query: optionalStringInput("Optional search text or record id."),
    actor: optionalStringInput("Optional actor user id."),
    action: optionalStringInput("Optional exact action label."),
    eventId: optionalStringInput("Optional Event id."),
    from: emptyStringAsUndefined(
      z.number().optional().describe("Optional inclusive start timestamp in epoch ms."),
    ),
    until: emptyStringAsUndefined(
      z.number().optional().describe("Optional exclusive end timestamp in epoch ms."),
    ),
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
  fallbackError: "Could not search the audit log.",
  handler: async (
    { query, actor, action, eventId, from, until, order, limit, cursor },
    { convex },
  ) => {
    const page = await convex.query(api.auditLog.listPage, {
      filters: {
        term: query,
        actor,
        action,
        event: eventId,
        from,
        until,
        order,
      },
      paginationOpts: { numItems: limit, cursor: cursor ?? null },
    });

    return mcpToolSuccess(
      toPaginatedOutput({
        ...page,
        page: page.page.map((entry) => ({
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
        })),
      }),
    );
  },
});

const listAuditLogTargetsTool = defineMcpTool({
  name: "list_audit_log_targets",
  title: "List audit log targets",
  description:
    "List affected target records for a bulk audit log entry (where search_audit_log returned paginatedTargets: true) with cursor pagination.",
  scope: "read",
  permission: "audit-log:read",
  annotations: READ_TOOL_ANNOTATIONS,
  inputSchema: z.object({
    entryId: z.string().min(1).describe("The audit log entry id."),
    ...mcpPaginationInputFields,
  }),
  outputSchema: paginatedOutputSchema(auditLogTargetOutputSchema),
  fallbackError: "Audit log entry not found",
  handler: async ({ entryId, limit, cursor }, { convex }) => {
    const page = await convex.query(api.auditLog.listTargets, {
      entryId: asId<"auditLog">(entryId),
      paginationOpts: { numItems: limit, cursor: cursor ?? null },
    });

    return mcpToolSuccess(
      toPaginatedOutput({
        ...page,
        page: page.page.map((row) => auditLogTargetOutput(row.target)),
      }),
    );
  },
});

export function buildReadMcpTools(caller: McpCallerContext): AnyMcpToolDefinition[] {
  return [
    buildFetchTool(caller),
    buildListEventsTool(caller),
    listRegistrationsTool,
    searchRegistrationsTool,
    listWaitlistTool,
    listCheckoutsTool,
    getEventRevenueTool,
    getEventAnalyticsTool,
    listParticipantFieldsTool,
    listDiscountCodesTool,
    listCampaignsTool,
    searchAuditLogTool,
    listAuditLogTargetsTool,
  ];
}
