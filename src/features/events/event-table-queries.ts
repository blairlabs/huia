import { convexQuery } from "@convex-dev/react-query";
import type { FunctionArgs, PaginationOptions } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";

export const FIRST_TABLE_PAGE = { cursor: null, numItems: TABLE_PAGE_SIZE };
const INITIAL_TABLE_GC_TIME = 15000;
const DEFAULT_PARTICIPANTS = { sort: "registered", order: "desc" } as const;
const DEFAULT_PAYMENTS = { order: "desc" } as const;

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
