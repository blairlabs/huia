// @vitest-environment happy-dom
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
import { createRoot } from "react-dom/client";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import type { EventWithRegistrationCounts } from "@/convex/lib/registrationCounts";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { sameDataTableRowInputs } from "@/components/data-table/data-table-row-inputs";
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

/** Imports `DataTable` with the row production uses: the stale row check would refresh a handler that holds an old value. */
vi.hoisted(() => vi.stubEnv("DEV", false));

/**
 * Mounts each `DataTable` caller for real. Whenever a value its cells show changes, the row's render inputs change too,
 * so `DataTable` re-renders the row; a change no cell reads keeps them, so `DataTable` skips the row.
 */

type Payment = FunctionReturnType<typeof api.payments.listPage>["page"][number];

const EVENT: EventWithRegistrationCounts = {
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
  releasedRegistrationCount: 0,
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
    createdDayShard: 0,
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
 * An Event page's router, Convex client and query client that holds `results` and leaves every other query loading.
 * Closes the clients when the test finishes, after the caller's own `onTestFinished` cleanup.
 */
async function loadProviders(results: readonly (readonly [QueryKey, QueryData])[]) {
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

  onTestFinished(async () => {
    queryClient.clear();
    await convex.close();
    vi.unstubAllGlobals();
  });

  function Providers({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={queryClient}>
        <ConvexProvider client={convex}>
          <RouteContent value={children}>
            <RouterProvider router={router} />
          </RouteContent>
        </ConvexProvider>
      </QueryClientProvider>
    );
  }

  return { queryClient, Providers };
}

/**
 * Mounts `Table` with `props` as an Event's page, with `loadProviders(results)`, without rendering its elements.
 */
async function mountTable<P>(
  Table: (props: P) => ReactNode,
  props: P,
  results: readonly (readonly [QueryKey, QueryData])[],
) {
  const { queryClient, Providers } = await loadProviders(results);
  let setProps: (props: P) => void = setPropsBeforeMount;

  const mounted = renderHook(() => {
    const [current, set] = useState(props);

    setProps = set;

    return Table(current);
  }, Providers);

  onTestFinished(mounted.unmount);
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
  };
}

const BOTH = [true, true];
const NEITHER = [false, false];
const FIRST_ONLY = [true, false];

describe("participants table", () => {
  const rows = [registration(0), registration(1)];
  const listQuery = participantsListQuery(EVENT._id, FIRST_PAGE).queryKey;

  const searchQuery = convexQuery(api.registrations.searchPage, {
    eventId: EVENT._id,
    term: "person",
    paginationOpts: FIRST_PAGE,
  }).queryKey;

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

  it("skips every row when a registration only changes counts", async () => {
    const table = await mount();

    const counted = { ...EVENT, registeredCount: 3 };
    const answered = [{ ...FIELD, answerCount: 2, optionAnswerCounts: { veg: 2 } }];

    expect(
      await table.rowsRendered(() =>
        table.rerender({ ...props, event: counted, fields: answered }),
      ),
    ).toEqual(NEITHER);
  });

  it("skips every row while a search loads, and shows its results unsorted", async () => {
    const table = await mount();
    const sorting = () => table.table().store.state.sorting;
    const listSorting = sorting();

    expect(listSorting).toEqual([{ id: "registered", desc: true }]);
    expect(
      await table.rowsRendered(() => table.rerender({ ...props, search: { q: "person" } })),
    ).toEqual(NEITHER);

    await table.setResult(searchQuery, page(rows));
    expect(sorting()).toEqual([]);

    expect(
      await table.rowsRendered(() => table.rerender({ ...props, search: { q: "person 1" } })),
    ).toEqual(NEITHER);
    expect(sorting()).toEqual([]);

    table.rerender(props);
    expect(sorting()).toEqual(listSorting);
  });

  it("turns off the sorts a search or check-in filter can't use", async () => {
    const { container, render } = await renderTable(ParticipantsDataTable, props, [
      [listQuery, page(rows)],
    ]);

    const disabledSorts = () =>
      [...container.querySelectorAll("thead button:disabled")].map((button) => button.textContent);

    expect(disabledSorts()).toEqual([]);
    await render({ ...props, search: { checkIn: "checked-in" } });
    expect(disabledSorts()).toEqual(["Name", "Email"]);
    await render({ ...props, search: { q: "person" } });
    expect(disabledSorts()).toEqual(["Name", "Email", "Registered"]);
    await render(props);
    expect(disabledSorts()).toEqual([]);
  });

  it("re-renders rows when the organisation's time zone changes", async () => {
    const table = await mount();
    const before = table.cellMarkup("registered");

    expect(await table.rowsRendered(() => table.setResult(TIME_ZONE_QUERY, UTC))).toEqual(BOTH);
    expect(table.cellMarkup("registered")).not.toBe(before);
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
  });

  it("re-renders only the row whose data changed", async () => {
    const table = await mount();
    const first = itemAt(rows, 0);
    const checkedIn = { ...first, ticket: first.ticket && { ...first.ticket, hasCheckIn: true } };

    /** A fresh copy of the unchanged row: structural sharing keeps its identity, as with a Convex update. */
    const update = page([checkedIn, structuredClone(itemAt(rows, 1))]);

    expect(await table.rowsRendered(() => table.setResult(listQuery, update))).toEqual(FIRST_ONLY);
  });
});

describe("waitlist table", () => {
  const props = { event: EVENT, search: {}, onSearchChange: () => {} };
  const listQuery = waitlistListQuery(EVENT._id, FIRST_PAGE).queryKey;

  it("skips rows on an event update or a new search, and re-renders them on time zone, selection and data changes", async () => {
    const table = await mountTable(WaitlistDataTable, props, [
      [TIME_ZONE_QUERY, AUCKLAND],
      [listQuery, page([waitlistEntry(0), waitlistEntry(1)])],
    ]);

    expect(
      await table.rowsRendered(() =>
        table.rerender({ ...props, event: { ...EVENT, waitlistCount: 3 } }),
      ),
    ).toEqual(NEITHER);
    expect(
      await table.rowsRendered(() => table.rerender({ ...props, search: { q: "person" } })),
    ).toEqual(NEITHER);
    table.rerender(props);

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
  });
});

describe("payments table", () => {
  const props = { event: EVENT, search: {}, onSearchChange: () => {} };
  const listQuery = paymentsListQuery(EVENT._id, FIRST_PAGE).queryKey;

  it("skips rows on an event update or a new search, and re-renders them on time zone, selection and data changes", async () => {
    const table = await mountTable(PaymentsDataTable, props, [
      [TIME_ZONE_QUERY, AUCKLAND],
      [listQuery, page([payment(0), payment(1)])],
    ]);

    expect(
      await table.rowsRendered(() =>
        table.rerender({ ...props, event: { ...EVENT, registeredCount: 3 } }),
      ),
    ).toEqual(NEITHER);
    expect(
      await table.rowsRendered(() => table.rerender({ ...props, search: { q: "person" } })),
    ).toEqual(NEITHER);
    table.rerender(props);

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
  });
});

describe("audit log table", () => {
  it("re-renders rows when the time zone or an entry changes, but not for the sort order alone", async () => {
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
    ).toEqual(NEITHER);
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
  });
});

describe("discount codes table", () => {
  const codes = [discountCode(0), discountCode(1)];

  const props = {
    eventId: EVENT._id,
    ticketPriceCents: 2000,
    list: { rows: codes, total: 2, truncated: false },
    timeZone: "Pacific/Auckland",
  };

  it("re-renders rows when the ticket price, the time zone, the selection or a code changes", async () => {
    const table = await mountTable(DiscountCodesDataTable, props, []);

    expect(await table.rowsRendered(() => table.rerender({ ...props }))).toEqual(NEITHER);
    expect(
      await table.rowsRendered(() => table.rerender({ ...props, ticketPriceCents: 3000 })),
    ).toEqual(BOTH);
    expect(
      await table.rowsRendered(() =>
        table.rerender({ ...props, ticketPriceCents: 3000, timeZone: "UTC" }),
      ),
    ).toEqual(BOTH);
    expect(
      await table.rowsRendered(() => act(() => table.table().setRowSelection({ "code-0": true }))),
    ).toEqual(FIRST_ONLY);

    const deactivated = [{ ...discountCode(0), active: false }, itemAt(codes, 1)];

    expect(
      await table.rowsRendered(() =>
        table.rerender({
          ...props,
          ticketPriceCents: 3000,
          timeZone: "UTC",
          list: { ...props.list, rows: deactivated },
        }),
      ),
    ).toEqual(FIRST_ONLY);
  });
});

async function click(element: Element | null | undefined) {
  if (!element) shouldNeverHappen("Expected an element to click");

  act(() => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settleQueries();
}

/** Renders `Table` into the page, with `loadProviders(results)`. */
async function renderTable<P extends object>(
  Table: (props: P) => ReactNode,
  props: P,
  results: readonly (readonly [QueryKey, QueryData])[],
) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const { Providers } = await loadProviders(results);
  const container = document.createElement("div");

  document.body.append(container);
  const root = createRoot(container);

  onTestFinished(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  const render = async (next: P) => {
    act(() => {
      root.render(
        <Providers>
          <Table {...next} />
        </Providers>,
      );
    });
    await settleQueries();
  };

  await render(props);

  const row = (position: number) =>
    itemAt([...container.querySelectorAll<HTMLTableRowElement>("tbody tr")], position);

  return {
    container,
    row,
    render,
    /** Opens a row's menu and chooses `label`. */
    chooseAction: async (position: number, label: string) => {
      await click(row(position).querySelector('[aria-label="Actions"]'));
      await click(
        [...document.querySelectorAll('[role="menuitem"]')].find(
          (item) => item.textContent === label,
        ),
      );
    },
  };
}

function auditEntryWithRecord(index: number): Doc<"auditLog"> {
  return {
    ...auditEntry(index),
    targets: [{ id: `record-${index}`, label: `Record ${index}`, changes: [] }],
  };
}

describe("handlers in rows the table skipped", () => {
  const selectable = [
    {
      name: "participants",
      render: () =>
        renderTable(
          ParticipantsDataTable,
          {
            event: EVENT,
            fields: [FIELD],
            fieldsLoading: false,
            search: {},
            onSearchChange: () => {},
          },
          [
            [
              participantsListQuery(EVENT._id, FIRST_PAGE).queryKey,
              page([registration(0), registration(1)]),
            ],
          ],
        ),
    },
    {
      name: "waitlist",
      render: () =>
        renderTable(WaitlistDataTable, { event: EVENT, search: {}, onSearchChange: () => {} }, [
          [
            waitlistListQuery(EVENT._id, FIRST_PAGE).queryKey,
            page([waitlistEntry(0), waitlistEntry(1)]),
          ],
        ]),
    },
    {
      name: "payments",
      render: () =>
        renderTable(PaymentsDataTable, { event: EVENT, search: {}, onSearchChange: () => {} }, [
          [paymentsListQuery(EVENT._id, FIRST_PAGE).queryKey, page([payment(0), payment(1)])],
        ]),
    },
    {
      name: "discount codes",
      render: () =>
        renderTable(
          DiscountCodesDataTable,
          {
            eventId: EVENT._id,
            ticketPriceCents: 2000,
            list: { rows: [discountCode(0), discountCode(1)], total: 2, truncated: false },
            timeZone: "Pacific/Auckland",
          },
          [],
        ),
    },
  ];

  it.each(selectable)(
    "$name: selecting a skipped row keeps the current selection",
    async (table) => {
      const { row } = await table.render();

      await click(row(1).querySelector('[aria-label="Select row"]'));
      await click(row(0).querySelector('[aria-label="Select row"]'));

      expect([row(0).dataset.state, row(1).dataset.state]).toEqual(["selected", "selected"]);
    },
  );

  it("access: Edit opens with the current person and user", async () => {
    const list = { rows: [person(0), person(1)], total: 2, truncated: false };
    const table = await renderTable(AccessTable, { list, currentUserId: "user-1" }, []);

    await table.render({ list, currentUserId: "user-0" });

    const other = { ...person(1), user: { ...person(1).user, name: "Ana" } };

    await table.render({
      list: { ...list, rows: [itemAt(list.rows, 0), other] },
      currentUserId: "user-0",
    });
    await table.chooseAction(0, "Edit");

    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Person 0You");
  });

  it("audit log: Details closes the entry that is open now", async () => {
    const table = await renderTable(AuditLogTable, { timeZone: "UTC" }, [
      [
        auditLogListQuery({ order: "desc" }, FIRST_PAGE).queryKey,
        page([auditEntryWithRecord(0), auditEntryWithRecord(1)]),
      ],
    ]);

    const details = () => table.row(0).querySelector("[aria-expanded]");

    await click(details());
    expect(details()?.getAttribute("aria-expanded")).toBe("true");
    await click(details());
    expect(details()?.getAttribute("aria-expanded")).toBe("false");
  });
});
