import { convexQuery } from "@convex-dev/react-query";
import type { FunctionArgs, PaginationOptions } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";

/** Standard first-page pagination arguments for dashboard table queries. */
export const FIRST_TABLE_PAGE = { cursor: null, numItems: TABLE_PAGE_SIZE };
const INITIAL_TABLE_GC_TIME = 60_000;
const DEFAULT_PARTICIPANTS = { sort: "registered", order: "desc" } as const;
const DEFAULT_PAYMENTS = { order: "desc" } as const;
const DEFAULT_WAITLIST = { sort: "joined", order: "desc" } as const;

/** Unfiltered default audit log query criteria. */
export const DEFAULT_AUDIT_LOG_FILTERS: FunctionArgs<typeof api.auditLog.listPage>["filters"] = {
  actor: undefined,
  action: undefined,
  event: undefined,
  term: undefined,
  from: undefined,
  until: undefined,
  order: "desc",
};

/** Builds query options for an Event's unique Check-in count and per-session Check-in counts. */
export function checkInCountsQuery(eventId: Id<"events">) {
  return convexQuery(api.events.queries.checkInCounts, { eventId });
}

/** Builds query options for a paginated Participants list, defaulting to newest Registrations; only the default unfiltered first page is retained for dashboard reuse. */
export function participantsListQuery(
  eventId: Id<"events">,
  paginationOpts: PaginationOptions,
  {
    sort,
    order,
    checkIn,
    sessionCheckIn,
  }: Omit<
    FunctionArgs<typeof api.registrations.listPage>,
    "eventId" | "paginationOpts"
  > = DEFAULT_PARTICIPANTS,
) {
  const initial =
    paginationOpts.cursor === null &&
    sort === "registered" &&
    order === "desc" &&
    !checkIn &&
    !sessionCheckIn;

  return {
    ...convexQuery(api.registrations.listPage, {
      eventId,
      sort,
      order,
      checkIn,
      sessionCheckIn,
      paginationOpts,
    }),
    gcTime: initial ? INITIAL_TABLE_GC_TIME : 0,
  };
}

/** Builds query options for a paginated Payments list, defaulting to newest first; only the unfiltered, newest-first first page is retained for dashboard reuse. */
export function paymentsListQuery(
  eventId: Id<"events">,
  paginationOpts: PaginationOptions,
  {
    filter,
    order,
  }: Omit<
    FunctionArgs<typeof api.payments.listPage>,
    "eventId" | "paginationOpts"
  > = DEFAULT_PAYMENTS,
) {
  return {
    ...convexQuery(api.payments.listPage, { eventId, filter, order, paginationOpts }),
    gcTime:
      paginationOpts.cursor === null && !filter && order === "desc" ? INITIAL_TABLE_GC_TIME : 0,
  };
}

/** Builds query options for a paginated Waitlist list, defaulting to most recently joined first; only the default first page is retained for dashboard reuse. */
export function waitlistListQuery(
  eventId: Id<"events">,
  paginationOpts: PaginationOptions,
  {
    sort,
    order,
  }: Omit<
    FunctionArgs<typeof api.waitlist.listPage>,
    "eventId" | "paginationOpts"
  > = DEFAULT_WAITLIST,
) {
  const initial = paginationOpts.cursor === null && sort === "joined" && order === "desc";

  return {
    ...convexQuery(api.waitlist.listPage, { eventId, sort, order, paginationOpts }),
    gcTime: initial ? INITIAL_TABLE_GC_TIME : 0,
  };
}

/** Builds query options for a paginated audit log; only the unfiltered, newest-first first page is retained for dashboard reuse. */
export function auditLogListQuery(
  filters: FunctionArgs<typeof api.auditLog.listPage>["filters"],
  paginationOpts: PaginationOptions,
) {
  const initial =
    paginationOpts.cursor === null &&
    !filters.actor &&
    !filters.action &&
    !filters.event &&
    !filters.term &&
    filters.from === undefined &&
    filters.until === undefined &&
    filters.order === "desc";

  return {
    ...convexQuery(api.auditLog.listPage, { filters, paginationOpts }),
    gcTime: initial ? INITIAL_TABLE_GC_TIME : 0,
  };
}
