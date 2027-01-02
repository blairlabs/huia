import { convexQuery } from "@convex-dev/react-query";
import { QueryClient } from "@tanstack/react-query";
import { Redacted, Result } from "effect";
import { expect, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import {
  auditLogListQuery,
  DEFAULT_AUDIT_LOG_FILTERS,
  FIRST_TABLE_PAGE,
  participantsListQuery,
  paymentsListQuery,
  waitlistListQuery,
} from "@/features/events/event-table-queries";
import { eventByIdQuery } from "@/lib/convex-queries";
import {
  attemptDashboardLoad,
  DashboardLoadTimeoutError,
  loadDashboardRoute,
  startDashboardLoads,
} from "@/lib/dashboard-load";
import type { DashboardQueryFn } from "@/lib/dashboard-load";
import { asId } from "@/shared/ids";
import type { RouterContext } from "@/lib/router-context";
import { shouldNeverHappen } from "@/shared/defects";
import type { CurrentAccess } from "@/shared/permissions";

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

  const context: RouterContext = {
    queryClient,
    pageConvexToken: {},
    earlyQueries: [],
    dashboardLoads: {},
  };

  const controller = new AbortController();
  queryClient.setQueryData(convexQuery(api.memberships.current).queryKey, access);

  return { controller, queryClient, context, reads };
}

test("does not read Dashboard data before an authorized session or on restricted routes", async () => {
  const cold = setup();

  await loadDashboardRoute(
    {
      context: cold.context,
      location: { pathname: `/dashboard/events/${EVENT_ID}/participants` },
      abortController: cold.controller,
    },
    async ({ query }) => {
      await query(eventByIdQuery(EVENT_ID));
    },
  );

  expect(cold.reads).toEqual([]);

  const helper = setup({ kind: "member", role: "helper" });
  const end = startDashboardLoads(helper.context);

  await loadDashboardRoute(
    {
      context: helper.context,
      location: { pathname: `/dashboard/events/${EVENT_ID}/payments` },
      abortController: helper.controller,
    },
    async ({ query }) => {
      await query(paymentsListQuery(EVENT_ID, FIRST_TABLE_PAGE));
    },
  );

  expect(helper.reads).toEqual([]);
  end();
});

test("the server render lists what a page's loaders ask for at once, and runs none of it", async () => {
  const { context, controller, reads } = setup();
  context.pageConvexToken.pending = Promise.resolve(Redacted.make("token"));
  let steps = 0;

  const args = {
    context,
    location: { pathname: `/dashboard/events/${EVENT_ID}/participants` },
    abortController: controller,
  };

  await loadDashboardRoute(args, async ({ query }) => {
    await query(eventByIdQuery(EVENT_ID));
  });

  await loadDashboardRoute(args, async ({ query }) => {
    await Promise.all([
      query(convexQuery(api.analytics.forEvent, { eventId: EVENT_ID })),
      query(participantsListQuery(EVENT_ID, FIRST_TABLE_PAGE)),
    ]);

    steps += 1;
  });

  expect(context.earlyQueries).toEqual([
    { name: "events/queries:getById", args: { eventId: EVENT_ID } },
    { name: "analytics:forEvent", args: { eventId: EVENT_ID } },
    {
      name: "registrations:listPage",
      args: {
        eventId: EVENT_ID,
        sort: "registered",
        order: "desc",
        paginationOpts: FIRST_TABLE_PAGE,
      },
    },
  ]);

  expect(steps).toBe(0);
  expect(reads).toEqual([]);
});

test("the server render fails when a loader breaks before it asks for anything", async () => {
  const { context, controller } = setup();
  context.pageConvexToken.pending = Promise.resolve(Redacted.make("token"));

  const load = loadDashboardRoute(
    { context, location: { pathname: "/dashboard" }, abortController: controller },
    () => Promise.reject(new Error("The loader broke")),
  );

  await expect(load).rejects.toThrow("The loader broke");
});

test("warms route queries and releases them when the Dashboard session ends", async () => {
  const { context, queryClient, controller, reads } = setup();
  const end = startDashboardLoads(context);
  const page = participantsListQuery(EVENT_ID, FIRST_TABLE_PAGE);
  const unrelated = ["public-query"];
  queryClient.setQueryData(unrelated, "public data");

  await loadDashboardRoute(
    {
      context,
      location: { pathname: `/dashboard/events/${EVENT_ID}/participants` },
      abortController: controller,
    },
    async ({ query }) => {
      await Promise.all([
        query(eventByIdQuery(EVENT_ID)),
        query(convexQuery(api.participantFields.listForParticipantTable, { eventId: EVENT_ID })),
        query(page),
      ]);
    },
  );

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

test("retains only default first pages across table queries", () => {
  expect(participantsListQuery(EVENT_ID, FIRST_TABLE_PAGE).gcTime).toBeGreaterThan(0);
  expect(
    participantsListQuery(EVENT_ID, FIRST_TABLE_PAGE, { sort: "registered", order: "asc" }).gcTime,
  ).toBe(0);
  expect(paymentsListQuery(EVENT_ID, FIRST_TABLE_PAGE).gcTime).toBeGreaterThan(0);
  expect(paymentsListQuery(EVENT_ID, { ...FIRST_TABLE_PAGE, cursor: "next" }).gcTime).toBe(0);
  expect(
    paymentsListQuery(EVENT_ID, FIRST_TABLE_PAGE, { filter: "completed", order: "desc" }).gcTime,
  ).toBe(0);
  expect(waitlistListQuery(EVENT_ID, FIRST_TABLE_PAGE).gcTime).toBeGreaterThan(0);
  expect(
    waitlistListQuery(EVENT_ID, FIRST_TABLE_PAGE, { sort: "name", order: "desc" }).gcTime,
  ).toBe(0);
  expect(auditLogListQuery(DEFAULT_AUDIT_LOG_FILTERS, FIRST_TABLE_PAGE).gcTime).toBeGreaterThan(0);
  expect(
    auditLogListQuery({ ...DEFAULT_AUDIT_LOG_FILTERS, term: "alice" }, FIRST_TABLE_PAGE).gcTime,
  ).toBe(0);
});

test("releases a superseded route immediately and times out a stalled active route", async () => {
  vi.useFakeTimers();
  const { context, controller, queryClient } = setup();
  const end = startDashboardLoads(context);

  try {
    queryClient.setDefaultOptions({ queries: { queryFn: () => new Promise(() => {}) } });

    const cancelled = loadDashboardRoute(
      {
        context,
        location: { pathname: `/dashboard/events/${EVENT_ID}/participants` },
        abortController: controller,
      },
      async ({ query }) => {
        await query(participantsListQuery(EVENT_ID, FIRST_TABLE_PAGE));
      },
    );

    controller.abort();
    await cancelled;

    const other = setup();
    other.queryClient.setDefaultOptions({ queries: { queryFn: () => new Promise(() => {}) } });
    const endOther = startDashboardLoads(other.context);

    try {
      await Promise.all([
        expect(
          loadDashboardRoute(
            {
              context: other.context,
              location: { pathname: `/dashboard/events/${EVENT_ID}/payments` },
              abortController: other.controller,
            },
            async ({ query }) => {
              await query(paymentsListQuery(EVENT_ID, FIRST_TABLE_PAGE));
            },
          ),
        ).rejects.toThrow("Dashboard page load timed out"),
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

async function stalledPaymentsLoad<Outcome>(
  load: (
    args: Parameters<typeof attemptDashboardLoad>[0],
    run: (tools: { query: DashboardQueryFn }) => Promise<void>,
  ) => Promise<Outcome>,
) {
  vi.useFakeTimers();
  const { context, controller, queryClient } = setup();
  const end = startDashboardLoads(context);

  try {
    queryClient.setDefaultOptions({ queries: { queryFn: () => new Promise(() => {}) } });

    const [outcome] = await Promise.all([
      load(
        {
          context,
          location: { pathname: `/dashboard/events/${EVENT_ID}/payments` },
          abortController: controller,
        },
        async ({ query }) => {
          await query(paymentsListQuery(EVENT_ID, FIRST_TABLE_PAGE));
        },
      ),
      vi.advanceTimersByTimeAsync(8000),
    ]);

    return outcome;
  } finally {
    end();
    vi.useRealTimers();
  }
}

test("a stalled load returns a typed timeout failure naming the route", async () => {
  const outcome = await stalledPaymentsLoad(attemptDashboardLoad);

  const failure = Result.match(outcome, {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (error) => error,
  });

  expect(failure._tag).toBe("DashboardLoadTimeoutError");
  expect(failure).toMatchObject({
    operation: "loadDashboardRoute",
    reason: "DeadlineExceeded",
    pathname: `/dashboard/events/${EVENT_ID}/payments`,
    timeoutMs: 8000,
  });
});

test("the route loader boundary throws the timeout as its tagged error", async () => {
  await stalledPaymentsLoad((args, run) =>
    expect(loadDashboardRoute(args, run)).rejects.toBeInstanceOf(DashboardLoadTimeoutError),
  );
});

test("a defect thrown by the page's load function propagates instead of becoming a timeout", async () => {
  const { context, controller } = setup();
  const end = startDashboardLoads(context);

  try {
    await expect(
      loadDashboardRoute(
        {
          context,
          location: { pathname: `/dashboard/events/${EVENT_ID}/payments` },
          abortController: controller,
        },
        () => Promise.reject(new TypeError("loader bug")),
      ),
    ).rejects.toThrow(TypeError);
  } finally {
    end();
  }
});
