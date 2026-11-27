import { convexQuery } from "@convex-dev/react-query";
import type { QueryExecuteOptions, QueryKey } from "@tanstack/react-query";
import { getFunctionName } from "convex/server";
import { api } from "@/convex/_generated/api";
import { dashboardRedirectForAccess } from "@/components/shell/dashboard-route-guard";
import { eventByIdQuery } from "@/lib/convex-queries";
import { asId } from "@/lib/ids";
import type { RouterContext } from "@/lib/router-context";
import type { CurrentAccess } from "@/shared/permissions";
import {
  FIRST_TABLE_PAGE,
  participantsListQuery,
  paymentsListQuery,
} from "@/features/events/event-table-queries";

const scopedQueries = new Set<unknown>(
  [
    api.events.queries.getById,
    api.participantFields.listForParticipantTable,
    api.registrations.listPage,
    api.payments.listPage,
    api.analytics.forEvent,
    api.payments.revenueForEvent,
  ].map((ref) => getFunctionName(ref)),
);

const accessQuery = convexQuery(api.memberships.current);

export function startAdminEventLoads(context: RouterContext) {
  const session = new AbortController();
  context.adminEventLoads.session = session.signal;

  return () => {
    delete context.adminEventLoads.session;
    session.abort();
    context.queryClient.removeQueries({
      predicate: ({ queryKey }) => queryKey[0] === "convexQuery" && scopedQueries.has(queryKey[1]),
    });
  };
}

export async function loadAdminEvent(
  {
    context,
    params,
    location,
    abortController,
  }: {
    context: RouterContext;
    params: { event: string };
    location: { pathname: string };
    abortController: AbortController;
  },
  view: "overview" | "participants" | "payments",
  initialTable = true,
) {
  const { queryClient, adminEventLoads } = context;
  const access = queryClient.getQueryData<CurrentAccess>(accessQuery.queryKey);
  const session = adminEventLoads.session;

  if (
    !session ||
    session.aborted ||
    abortController.signal.aborted ||
    access?.kind !== "member" ||
    dashboardRedirectForAccess(location.pathname, access)
  ) {
    return;
  }

  const eventId = asId<"events">(params.event);
  const cancelled = AbortSignal.any([session, abortController.signal]);
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), 8000);
  const stop = AbortSignal.any([cancelled, deadline.signal]);
  const keys: QueryKey[] = [];
  let onAbort: (() => void) | undefined;

  function query<TData, TKey extends QueryKey>(
    options: QueryExecuteOptions<TData, Error, TData, TData, TKey>,
  ) {
    keys.push(options.queryKey);

    return queryClient.query(options);
  }

  try {
    const event = query(eventByIdQuery(eventId));

    const primary = async () => {
      if (view === "participants") {
        await Promise.all([
          event,
          query(convexQuery(api.participantFields.listForParticipantTable, { eventId })),
          initialTable ? query(participantsListQuery(eventId, FIRST_TABLE_PAGE)) : undefined,
        ]);
      } else if (view === "payments") {
        await Promise.all([
          event,
          initialTable ? query(paymentsListQuery(eventId, FIRST_TABLE_PAGE)) : undefined,
        ]);
      } else {
        const [doc] = await Promise.all([
          event,
          query(convexQuery(api.analytics.forEvent, { eventId })),
        ]);

        if (doc && doc.ticketPriceCents > 0 && !stop.aborted) {
          await query(convexQuery(api.payments.revenueForEvent, { eventId }));
        }
      }
    };

    await Promise.race([
      primary(),
      new Promise<void>((resolve) => {
        onAbort = () => resolve();
        stop.addEventListener("abort", onAbort, { once: true });
      }),
    ]);

    if (deadline.signal.aborted && !cancelled.aborted) {
      await Promise.all(
        keys.map((queryKey) =>
          queryClient.cancelQueries({ queryKey, exact: true, type: "inactive" }),
        ),
      );

      throw new Error("Event page load timed out");
    }
  } finally {
    clearTimeout(timer);

    if (onAbort) stop.removeEventListener("abort", onAbort);
  }
}
