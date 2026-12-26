import { act, createContext, use, useState } from "react";
import type { PropsWithChildren, ReactNode } from "react";
import { convexQuery, ConvexQueryClient } from "@convex-dev/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { QueryKey } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { flexRender } from "@tanstack/react-table";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { DataTablePage } from "@/components/data-table/data-table-page";
import {
  sameDataTableRowInputs,
  tableStateKey,
} from "@/components/data-table/data-table-row-inputs";
import type { DataTableRowInputs } from "@/components/data-table/data-table-row-inputs";
import { AccessTable } from "@/features/access/access-table";
import type { Person } from "@/features/access/access-types";
import { AuditLogTable } from "@/features/audit-log/audit-log-table";
import { DiscountCodesDataTable } from "@/features/discount-codes/discount-codes-table";
import type { DiscountCode } from "@/features/discount-codes/discount-code-types";
import {
  auditLogListQuery,
  participantsListQuery,
  paymentsListQuery,
  waitlistListQuery,
} from "@/features/events/event-table-queries";
import { ParticipantsDataTable } from "@/features/participants/participants-table";
import type { ParticipantField, Registration } from "@/features/participants/participant-types";
import { PaymentsDataTable } from "@/features/payments/payments-table";
import { WaitlistDataTable } from "@/features/waitlist/waitlist-table";
import { requireProps } from "@/lib/element-props-test-helper";
import { renderHook } from "@/lib/render-hook-test-helper";
import { shouldNeverHappen } from "@/shared/defects";
import { asId } from "@/shared/ids";
import { itemAt } from "@/shared/item-at-test-helper";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";

/**
 * Mounts each `DataTable` caller for real. Whenever a value its cells show changes, the row's render inputs change too,
 * so `DataTable` re-renders the row; a change no cell reads keeps them, so `DataTable` skips the row.
 */

type Payment = FunctionReturnType<typeof api.payments.listPage>["page"][number];

const EVENT: Doc<"events"> = {
  _id: asId<"events">("event"),
  _creationTime: 0,
  orgId: asId<"organizations">("org"),
  slug: "workshop",
  name: "Workshop",
  status: "open",
  isPublic: true,
  lastDaySort: 0,
  ticketPriceCents: 0,
  capacity: 0,
  allowMultipleRegistrationsPerEmail: true,
  allowlistOnly: false,
  checkInSessions: [
    { id: "morning", name: "Morning", checkedInCount: 0 },
    { id: "afternoon", name: "Afternoon", checkedInCount: 0 },
  ],
  activeCheckInSessionId: "morning",
  registeredCount: 2,
  checkedInCount: 0,
  waitlistCount: 2,
  heldCount: 0,
  updatedAt: 0,
};

const FIELD: ParticipantField = {
  _id: asId<"participantFields">("field"),
  _creationTime: 0,
  eventId: EVENT._id,
  key: "diet",
  label: "Dietary requirements",
  type: "select",
  required: false,
  options: [{ id: "veg", label: "Vegetarian" }],
  order: 0,
  answerCount: 1,
  optionAnswerCounts: {},
  optionsRevision: 0,
  updatedAt: 0,
  hasAnswers: true,
};

/** 1 Nov 2026, 1:00 pm in Auckland and 12:00 am in UTC. */
const CREATED = Date.UTC(2026, 10, 1);

function registration(index: number): Registration {
  const _id = asId<"registrations">(`registration-${index}`);

  return {
    _id,
    _creationTime: CREATED,
    eventId: EVENT._id,
    attendeeName: `Person ${index}`,
    attendeeEmail: `person${index}@example.com`,
    nameSortKey: `person ${index}`,
    searchText: "",
    fieldValues: {
      [FIELD._id]: {
        labelSnapshot: FIELD.label,
        typeSnapshot: "select",
        value: { optionId: "veg", label: "Vegetarian" },
      },
    },
    createdDay: 0,
    updatedAt: 0,
    ticket: {
      _id: asId<"tickets">(`ticket-${index}`),
      _creationTime: CREATED,
      registrationId: _id,
      eventId: EVENT._id,
      accessToken: "token",
      totpSecret: "secret",
      checkIns: {},
      hasCheckIn: false,
      updatedAt: 0,
    },
  };
}

function waitlistEntry(index: number): Doc<"waitlistEntries"> {
  return {
    _id: asId<"waitlistEntries">(`entry-${index}`),
    _creationTime: CREATED,
    eventId: EVENT._id,
    name: `Person ${index}`,
    email: `person${index}@example.com`,
    nameSortKey: `person ${index}`,
    searchText: "",
    updatedAt: 0,
  };
}

function payment(index: number): Payment {
  return {
    _id: asId<"checkoutSessions">(`checkout-${index}`),
    _creationTime: CREATED,
    attendeeName: `Person ${index}`,
    attendeeEmail: `person${index}@example.com`,
    amountCents: 2500,
    discount: null,
    state: "completed",
    disputeStatus: null,
    completedAt: CREATED,
    stripePaymentIntentId: null,
    stripeUrl: null,
  };
}

function auditEntry(index: number): Doc<"auditLog"> {
  return {
    _id: asId<"auditLog">(`entry-${index}`),
    _creationTime: CREATED,
    orgId: EVENT.orgId,
    actorId: asId<"users">("actor"),
    actorName: "Ana",
    actorRole: "admin",
    action: "Updated participant",
    targets: [],
    searchText: "",
  };
}

function person(index: number): Person {
  return {
    user: {
      _id: asId<"users">(`user-${index}`),
      _creationTime: 0,
      email: `person${index}@example.com`,
      name: `Person ${index}`,
      avatarCustomized: false,
      nameCustomized: false,
      subject: `subject-${index}`,
      updatedAt: 0,
    },
    membership: null,
  };
}

function discountCode(index: number): DiscountCode {
  return {
    _id: asId<"discountCodes">(`code-${index}`),
    _creationTime: 0,
    eventId: EVENT._id,
    code: `CODE${index}`,
    type: "percent",
    value: 10,
    usedCount: 0,
    active: true,
    updatedAt: 0,
  };
}

const FIRST_PAGE = { numItems: TABLE_PAGE_SIZE, cursor: null };
const TIME_ZONE_QUERY = convexQuery(api.organizations.getPublicPage, {}).queryKey;
const AUCKLAND = { org: { timeZone: "Pacific/Auckland" } };
const UTC = { org: { timeZone: "UTC" } };

/** A query result the tables read: the organisation's time zone or a page of rows. */
type QueryData =
  | typeof AUCKLAND
  | {
      page: readonly (Registration | Doc<"waitlistEntries"> | Payment | Doc<"auditLog">)[];
      isDone: boolean;
      continueCursor: string;
    };

function page<T>(rows: T[]) {
  return { page: rows, isDone: true, continueCursor: "" };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const RouteContent = createContext<ReactNode>(null);

function EventPage() {
  return use(RouteContent);
}

function setPropsBeforeMount(): never {
  return shouldNeverHappen("The table set its props before it mounted");
}

/** Waits a macrotask inside `act`: TanStack Query notifies its observers on a timer. */
async function settleQueries() {
  await act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      }),
  );
}

/**
 * Mounts `Table` with `props` as an Event's page, with a query client that holds `results` and leaves every other
 * query loading.
 */
async function mountTable<P>(
  Table: (props: P) => ReactNode,
  props: P,
  results: readonly (readonly [QueryKey, QueryData])[],
) {
  vi.stubGlobal("scrollTo", () => {});
  const convex = new ConvexReactClient("https://example.convex.cloud");
  const root = createRootRoute();

  const route = createRoute({
    getParentRoute: () => root,
    path: "/events/$event",
    component: EventPage,
  });

  const router = createRouter({
    routeTree: root.addChildren([route]),
    isServer: false,
    history: createMemoryHistory({ initialEntries: ["/events/event"] }),
  });

  await router.load();

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        queryFn: () => new Promise(() => {}),
        queryKeyHashFn: new ConvexQueryClient(convex).hashFn(),
        retry: false,
      },
    },
  });

  for (const [queryKey, data] of results) queryClient.setQueryData(queryKey, data);

  let setProps: (props: P) => void = setPropsBeforeMount;

  const mounted = renderHook(
    () => {
      const [current, set] = useState(props);

      setProps = set;

      return Table(current);
    },
    ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={queryClient}>
        <ConvexProvider client={convex}>
          <RouteContent value={children}>
            <RouterProvider router={router} />
          </RouteContent>
        </ConvexProvider>
      </QueryClientProvider>
    ),
  );

  await settleQueries();

  const table = () => requireProps(mounted.current(), DataTablePage).table;

  /** The render inputs `DataTable` gives the row at `position`. */
  const rowInputs = (position: number): DataTableRowInputs => {
    const row = itemAt(table().getRowModel().rows, position);

    return {
      row,
      position,
      selected: row.getIsSelected(),
      cells: row.getVisibleCells(),
      stateKey: tableStateKey(table()),
    };
  };

  return {
    table,
    /** Which of the first two rows `DataTable` re-renders after `change`. */
    rowsRendered: async (change: () => PromiseLike<void> | void) => {
      const before = [rowInputs(0), rowInputs(1)];

      await change();

      return before.map((inputs, position) => !sameDataTableRowInputs(inputs, rowInputs(position)));
    },
    /** The static markup of the first row's cell in `columnId`. */
    cellMarkup: (columnId: string) => {
      const cell =
        itemAt(table().getRowModel().rows, 0)
          .getVisibleCells()
          .find((visible) => visible.column.id === columnId) ??
        shouldNeverHappen(`Expected a ${columnId} cell`);

      return renderToStaticMarkup(flexRender(cell.column.columnDef.cell, cell.getContext()));
    },
    rerender: (next: P) => act(() => setProps(next)),
    /** Replaces a query's result, as a Convex subscription update does. */
    setResult: async (queryKey: QueryKey, data: QueryData) => {
      await act(() => queryClient.setQueryData(queryKey, data));
      await settleQueries();
    },
    unmount: async () => {
      mounted.unmount();
      await convex.close();
    },
  };
}

const BOTH = [true, true];
const NEITHER = [false, false];
const FIRST_ONLY = [true, false];

describe("participants table", () => {
  const rows = [registration(0), registration(1)];
  const listQuery = participantsListQuery(EVENT._id, FIRST_PAGE).queryKey;

  const props = {
    event: EVENT,
    fields: [FIELD],
    fieldsLoading: false,
    search: {},
    onSearchChange: () => {},
  };

  const mount = () =>
    mountTable(ParticipantsDataTable, props, [
      [TIME_ZONE_QUERY, AUCKLAND],
      [listQuery, page(rows)],
    ]);

  it("skips every row when only check-in and answer counts change", async () => {
    const table = await mount();

    const counted = {
      ...EVENT,
      checkedInCount: 1,
      checkInSessions: EVENT.checkInSessions.map((session) =>
        Object.assign(structuredClone(session), { checkedInCount: 1 }),
      ),
    };

    const answered = [{ ...FIELD, answerCount: 2, optionAnswerCounts: { veg: 2 } }];

    expect(
      await table.rowsRendered(() =>
        table.rerender({ ...props, event: counted, fields: answered }),
      ),
    ).toEqual(NEITHER);

    await table.unmount();
  });

  it("re-renders rows when the organisation's time zone changes", async () => {
    const table = await mount();
    const before = table.cellMarkup("registered");

    expect(await table.rowsRendered(() => table.setResult(TIME_ZONE_QUERY, UTC))).toEqual(BOTH);
    expect(table.cellMarkup("registered")).not.toBe(before);

    await table.unmount();
  });

  it("re-renders rows when a session is renamed", async () => {
    const table = await mount();

    const renamed = {
      ...EVENT,
      checkInSessions: EVENT.checkInSessions.map((session) =>
        session.id === "morning" ? { ...session, name: "Breakfast" } : session,
      ),
    };

    expect(await table.rowsRendered(() => table.rerender({ ...props, event: renamed }))).toEqual(
      BOTH,
    );
    expect(
      table
        .table()
        .getVisibleLeafColumns()
        .map((column) => column.columnDef.header),
    ).toContain("Breakfast");

    await table.unmount();
  });

  it("re-renders rows when a field changes", async () => {
    const table = await mount();
    const columnId = `field_${FIELD._id}`;
    const renamedOption = { ...FIELD, options: [{ id: "veg", label: "Plant-based" }] };

    expect(table.cellMarkup(columnId)).toContain("Vegetarian");
    expect(
      await table.rowsRendered(() => table.rerender({ ...props, fields: [renamedOption] })),
    ).toEqual(BOTH);
    expect(table.cellMarkup(columnId)).toContain("Plant-based");

    await table.unmount();
  });

  it("re-renders the selected row, and every row when the visible columns change", async () => {
    const table = await mount();

    expect(
      await table.rowsRendered(() =>
        act(() => table.table().setRowSelection({ "registration-0": true })),
      ),
    ).toEqual(FIRST_ONLY);
    expect(itemAt(table.table().getRowModel().rows, 0).getIsSelected()).toBe(true);
    expect(
      await table.rowsRendered(() =>
        act(() => table.table().setColumnVisibility({ attendeeEmail: false })),
      ),
    ).toEqual(BOTH);

    await table.unmount();
  });

  it("re-renders only the row whose data changed", async () => {
    const table = await mount();
    const first = itemAt(rows, 0);
    const checkedIn = { ...first, ticket: first.ticket && { ...first.ticket, hasCheckIn: true } };

    /** A fresh copy of the unchanged row: structural sharing keeps its identity, as with a Convex update. */
    const update = page([checkedIn, structuredClone(itemAt(rows, 1))]);

    expect(await table.rowsRendered(() => table.setResult(listQuery, update))).toEqual(FIRST_ONLY);

    await table.unmount();
  });
});

describe("waitlist table", () => {
  const props = { event: EVENT, search: {}, onSearchChange: () => {} };
  const listQuery = waitlistListQuery(EVENT._id, FIRST_PAGE).queryKey;

  it("skips rows on an event update and re-renders them on time zone, selection and data changes", async () => {
    const table = await mountTable(WaitlistDataTable, props, [
      [TIME_ZONE_QUERY, AUCKLAND],
      [listQuery, page([waitlistEntry(0), waitlistEntry(1)])],
    ]);

    expect(
      await table.rowsRendered(() =>
        table.rerender({ ...props, event: { ...EVENT, waitlistCount: 3 } }),
      ),
    ).toEqual(NEITHER);

    const before = table.cellMarkup("joinedAt");

    expect(await table.rowsRendered(() => table.setResult(TIME_ZONE_QUERY, UTC))).toEqual(BOTH);
    expect(table.cellMarkup("joinedAt")).not.toBe(before);
    expect(
      await table.rowsRendered(() => act(() => table.table().setRowSelection({ "entry-0": true }))),
    ).toEqual(FIRST_ONLY);

    const notified = page([{ ...waitlistEntry(0), notifiedAt: 1 }, waitlistEntry(1)]);

    expect(await table.rowsRendered(() => table.setResult(listQuery, notified))).toEqual(
      FIRST_ONLY,
    );
    expect(table.cellMarkup("notified")).toContain("Notified");

    await table.unmount();
  });
});

describe("payments table", () => {
  const props = { event: EVENT, search: {}, onSearchChange: () => {} };
  const listQuery = paymentsListQuery(EVENT._id, FIRST_PAGE).queryKey;

  it("skips rows on an event update and re-renders them on time zone, selection and data changes", async () => {
    const table = await mountTable(PaymentsDataTable, props, [
      [TIME_ZONE_QUERY, AUCKLAND],
      [listQuery, page([payment(0), payment(1)])],
    ]);

    expect(
      await table.rowsRendered(() =>
        table.rerender({ ...props, event: { ...EVENT, registeredCount: 3 } }),
      ),
    ).toEqual(NEITHER);

    const before = table.cellMarkup("started");

    expect(await table.rowsRendered(() => table.setResult(TIME_ZONE_QUERY, UTC))).toEqual(BOTH);
    expect(table.cellMarkup("started")).not.toBe(before);
    expect(
      await table.rowsRendered(() =>
        act(() => table.table().setRowSelection({ "checkout-0": true })),
      ),
    ).toEqual(FIRST_ONLY);

    const repriced = page([{ ...payment(0), amountCents: 3000 }, payment(1)]);

    expect(await table.rowsRendered(() => table.setResult(listQuery, repriced))).toEqual(
      FIRST_ONLY,
    );
    expect(table.cellMarkup("amount")).toContain("30.00");

    await table.unmount();
  });
});

describe("audit log table", () => {
  it("re-renders rows when the time zone, an entry or the sort order changes", async () => {
    const listQuery = auditLogListQuery({ order: "desc" }, FIRST_PAGE).queryKey;

    const table = await mountTable(AuditLogTable, { timeZone: "Pacific/Auckland" }, [
      [listQuery, page([auditEntry(0), auditEntry(1)])],
    ]);

    const before = table.cellMarkup("time");

    expect(await table.rowsRendered(() => table.rerender({ timeZone: "UTC" }))).toEqual(BOTH);
    expect(table.cellMarkup("time")).not.toBe(before);

    const deleted = page([{ ...auditEntry(0), action: "Deleted participant" }, auditEntry(1)]);

    expect(await table.rowsRendered(() => table.setResult(listQuery, deleted))).toEqual(FIRST_ONLY);
    expect(table.cellMarkup("action")).toContain("Deleted participant");
    expect(
      await table.rowsRendered(() =>
        act(() => table.table().setSorting([{ id: "time", desc: false }])),
      ),
    ).toEqual(BOTH);

    await table.unmount();
  });
});

describe("access table", () => {
  const people = [person(0), person(1)];
  const props = { list: { rows: people, total: 2, truncated: false }, currentUserId: "user-1" };

  it("re-renders rows when the current user, a person or the sorting changes", async () => {
    const table = await mountTable(AccessTable, props, []);

    expect(table.cellMarkup("name")).not.toContain(">You<");
    expect(
      await table.rowsRendered(() => table.rerender({ ...props, currentUserId: "user-0" })),
    ).toEqual(BOTH);
    expect(table.cellMarkup("name")).toContain(">You<");

    const renamed = [{ ...itemAt(people, 0), user: { ...itemAt(people, 0).user, name: "Ana" } }];

    expect(
      await table.rowsRendered(() =>
        table.rerender({
          currentUserId: "user-0",
          list: { ...props.list, rows: [...renamed, itemAt(people, 1)] },
        }),
      ),
    ).toEqual(FIRST_ONLY);
    expect(
      await table.rowsRendered(() =>
        act(() => table.table().setSorting([{ id: "email", desc: true }])),
      ),
    ).toEqual(BOTH);

    await table.unmount();
  });
});

describe("discount codes table", () => {
  const codes = [discountCode(0), discountCode(1)];

  const props = {
    eventId: EVENT._id,
    ticketPriceCents: 2000,
    list: { rows: codes, total: 2, truncated: false },
  };

  it("re-renders rows when the ticket price, the time zone, the selection or a code changes", async () => {
    const table = await mountTable(DiscountCodesDataTable, props, [[TIME_ZONE_QUERY, AUCKLAND]]);

    expect(await table.rowsRendered(() => table.rerender({ ...props }))).toEqual(NEITHER);
    expect(
      await table.rowsRendered(() => table.rerender({ ...props, ticketPriceCents: 3000 })),
    ).toEqual(BOTH);
    expect(await table.rowsRendered(() => table.setResult(TIME_ZONE_QUERY, UTC))).toEqual(BOTH);
    expect(
      await table.rowsRendered(() => act(() => table.table().setRowSelection({ "code-0": true }))),
    ).toEqual(FIRST_ONLY);

    const deactivated = [{ ...discountCode(0), active: false }, itemAt(codes, 1)];

    expect(
      await table.rowsRendered(() =>
        table.rerender({
          ...props,
          ticketPriceCents: 3000,
          list: { ...props.list, rows: deactivated },
        }),
      ),
    ).toEqual(FIRST_ONLY);

    await table.unmount();
  });
});
