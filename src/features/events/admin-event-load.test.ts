import { convexQuery } from "@convex-dev/react-query";
import { QueryClient } from "@tanstack/react-query";
import { expect, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import { asId } from "@/lib/ids";
import type { RouterContext } from "@/lib/router-context";
import type { CurrentAccess } from "@/shared/permissions";
import { loadAdminEvent, startAdminEventLoads } from "@/features/events/admin-event-load";
import {
  FIRST_TABLE_PAGE,
  participantsListQuery,
  paymentsListQuery,
} from "@/features/events/event-table-queries";

const EVENT_ID = asId<"events">("event");
const ADMIN: CurrentAccess = { kind: "member", role: "admin" };

function setup(access: CurrentAccess = ADMIN) {
  const reads: unknown[] = [];

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        queryFn: ({ queryKey }) => {
          reads.push(queryKey[1]);

          return Promise.resolve([]);
        },
      },
    },
  });

  const context: RouterContext = { queryClient, adminEventLoads: {} };
  const controller = new AbortController();
  queryClient.setQueryData(convexQuery(api.memberships.current).queryKey, access);

  const load = (view: "participants" | "payments", initialTable?: boolean) =>
    loadAdminEvent(
      {
        context,
        params: { event: EVENT_ID },
        location: { pathname: `/dashboard/events/${EVENT_ID}/${view}` },
        abortController: controller,
      },
      view,
      initialTable,
    );

  return { controller, queryClient, context, load, reads };
}

test("does not read Admin event data before an authorized Dashboard session", async () => {
  const cold = setup();
  await cold.load("participants");
  expect(cold.reads).toEqual([]);

  const helper = setup({ kind: "member", role: "helper" });
  const end = startAdminEventLoads(helper.context);
  await helper.load("payments");
  expect(helper.reads).toEqual([]);
  end();
});

test("warms only the default first page and releases the trial cache when the Dashboard session ends", async () => {
  const { context, queryClient, load, reads } = setup();
  const end = startAdminEventLoads(context);
  const page = participantsListQuery(EVENT_ID, FIRST_TABLE_PAGE);
  const unrelated = ["public-query"];
  queryClient.setQueryData(unrelated, "public data");

  await load("participants");
  await load("payments", false);

  expect(reads).toEqual([
    "events/queries:getById",
    "participantFields:listForParticipantTable",
    "registrations:listPage",
  ]);
  expect(queryClient.getQueryData(page.queryKey)).toEqual([]);
  end();

  expect(queryClient.getQueryData(page.queryKey)).toBeUndefined();
  expect(queryClient.getQueryData(unrelated)).toBe("public data");
});

test("does not retain another cursor, sort order, or filter", () => {
  expect(participantsListQuery(EVENT_ID, FIRST_TABLE_PAGE).gcTime).toBeGreaterThan(0);
  expect(
    participantsListQuery(EVENT_ID, FIRST_TABLE_PAGE, { sort: "registered", order: "asc" }).gcTime,
  ).toBe(0);
  expect(paymentsListQuery(EVENT_ID, { ...FIRST_TABLE_PAGE, cursor: "next" }).gcTime).toBe(0);
  expect(
    paymentsListQuery(EVENT_ID, FIRST_TABLE_PAGE, { filter: "completed", order: "desc" }).gcTime,
  ).toBe(0);
});

test("releases a superseded route immediately and times out a stalled active route", async () => {
  vi.useFakeTimers();
  const { context, controller, load, queryClient } = setup();
  const end = startAdminEventLoads(context);

  try {
    queryClient.setDefaultOptions({ queries: { queryFn: () => new Promise(() => {}) } });
    const cancelled = load("participants");
    controller.abort();
    await cancelled;

    const other = setup();
    other.queryClient.setDefaultOptions({ queries: { queryFn: () => new Promise(() => {}) } });
    const endOther = startAdminEventLoads(other.context);

    try {
      await Promise.all([
        expect(other.load("payments")).rejects.toThrow("Event page load timed out"),
        vi.advanceTimersByTimeAsync(8000),
      ]);
      expect(
        other.queryClient.getQueryState(paymentsListQuery(EVENT_ID, FIRST_TABLE_PAGE).queryKey)
          ?.fetchStatus,
      ).toBe("idle");
    } finally {
      endOther();
    }
  } finally {
    end();
    vi.useRealTimers();
  }
});
