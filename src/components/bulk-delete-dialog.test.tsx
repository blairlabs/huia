import { act, createContext, isValidElement, use } from "react";
import type { EventWithRegistrationCounts } from "@/convex/lib/registrationCounts";
import type { JSXElementConstructor, PropsWithChildren, ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { BulkDeleteDialog } from "@/components/bulk-delete-dialog";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { DataTablePage } from "@/components/data-table/data-table-page";
import { DiscountCodesDataTable } from "@/features/discount-codes/discount-codes-table";
import type { DiscountCode } from "@/features/discount-codes/discount-code-types";
import { ParticipantsDataTable } from "@/features/participants/participants-table";
import { WaitlistDataTable } from "@/features/waitlist/waitlist-table";
import { renderHook } from "@/lib/render-hook-test-helper";
import { BULK_ACTION_BATCH_SIZE } from "@/lib/run-batched";
import { toast } from "@/lib/toast";
import { shouldNeverHappen } from "@/shared/defects";
import { asId } from "@/shared/ids";

const IDS = Array.from({ length: BULK_ACTION_BATCH_SIZE + 2 }, (_, index) => `row-${index}`);
const FIRST_BATCH = IDS.slice(0, BULK_ACTION_BATCH_SIZE);
const SECOND_BATCH = IDS.slice(BULK_ACTION_BATCH_SIZE);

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
  checkInSessions: [{ id: "session", name: "Session 1" }],
  activeCheckInSessionId: "session",
  registeredCount: IDS.length,
  waitlistCount: IDS.length,
  heldCount: 0,
  releasedRegistrationCount: 0,
  updatedAt: 0,
};

const DISCOUNT_CODES = IDS.map((id): DiscountCode => ({
  _id: asId<"discountCodes">(id),
  _creationTime: 0,
  eventId: EVENT._id,
  code: id,
  type: "free",
  value: 0,
  usedCount: 0,
  active: true,
  updatedAt: 0,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The props of the first `type` element in a component's output, without rendering its children. */
function findProps<P>(node: ReactNode, type: JSXElementConstructor<P>): P | undefined {
  if (Array.isArray(node)) {
    const siblings: readonly ReactNode[] = node;

    for (const child of siblings) {
      const props = findProps(child, type);

      if (props) return props;
    }

    return undefined;
  }

  if (isValidElement<P>(node) && node.type === type) return node.props;

  return isValidElement<{ children?: ReactNode }>(node)
    ? findProps(node.props.children, type)
    : undefined;
}

function requireProps<P>(node: ReactNode, type: JSXElementConstructor<P>): P {
  return findProps(node, type) ?? shouldNeverHappen(`Expected a ${type.name}`);
}

const RouteContent = createContext<ReactNode>(null);

function EventPage() {
  return use(RouteContent);
}

/** Renders a table as the page of an Event's route, with a Convex client whose queries never load. */
async function renderTable(useTable: () => ReactNode) {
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
    defaultOptions: { queries: { queryFn: () => new Promise(() => {}), retry: false } },
  });

  const table = renderHook(useTable, ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={queryClient}>
      <ConvexProvider client={convex}>
        <RouteContent value={children}>
          <RouterProvider router={router} />
        </RouteContent>
      </ConvexProvider>
    </QueryClientProvider>
  ));

  return { convex, table };
}

test.each([
  {
    table: "participants",
    useTable: () =>
      ParticipantsDataTable({
        event: EVENT,
        fields: [],
        fieldsLoading: false,
        search: {},
        onSearchChange: () => {},
      }),
    mutation: "registrations:removeMany",
    idsArg: "registrationIds",
    noun: "participants",
    description:
      "This will permanently delete the selected participants&#x27; registrations and tickets. This cannot be undone.",
    confirmLabel: "Delete participants",
  },
  {
    table: "discount codes",
    useTable: () =>
      DiscountCodesDataTable({
        eventId: EVENT._id,
        ticketPriceCents: 0,
        list: { rows: DISCOUNT_CODES, total: DISCOUNT_CODES.length, truncated: false },
      }),
    mutation: "discountCodes:removeMany",
    idsArg: "discountCodeIds",
    noun: "discount codes",
    description: "This will permanently delete the selected discount codes. This cannot be undone.",
    confirmLabel: "Delete codes",
  },
  {
    table: "waitlist",
    useTable: () => WaitlistDataTable({ event: EVENT, search: {}, onSearchChange: () => {} }),
    mutation: "waitlist:removeMany",
    idsArg: "entryIds",
    noun: "waitlist entries",
    description:
      "This will permanently delete the selected waitlist entries. This cannot be undone.",
    confirmLabel: "Delete entries",
  },
])(
  "bulk delete in the $table table names the rows, deletes in batches and keeps the rest selected when a batch fails",
  async ({ useTable, mutation, idsArg, noun, description, confirmLabel }) => {
    const { convex, table } = await renderTable(useTable);
    const warning = vi.spyOn(toast, "warning").mockReturnValue();
    const removals: unknown[] = [];

    vi.spyOn(convex, "mutation").mockImplementation((reference, ...[args]) => {
      if (getFunctionName(reference) !== mutation) return Promise.resolve("audit-1");

      removals.push(args);

      return removals.length === 2
        ? Promise.reject(new ConvexError("The event is being deleted"))
        : Promise.resolve(null);
    });

    const dialog = () => requireProps(table.current(), BulkDeleteDialog);

    act(() =>
      requireProps(table.current(), DataTablePage).table.setRowSelection(
        Object.fromEntries(IDS.map((id) => [id, true])),
      ),
    );

    const confirmation = requireProps(BulkDeleteDialog(dialog()), ActionConfirmationDialog);

    expect(renderToStaticMarkup(confirmation.title)).toBe(`Delete ${IDS.length} ${noun}?`);
    expect(renderToStaticMarkup(confirmation.description)).toBe(description);
    expect(confirmation.confirmLabel).toBe(confirmLabel);

    await act(async () => confirmation.onConfirmed?.(await confirmation.onConfirm()));

    expect(removals).toEqual([
      { auditBatchId: "audit-1", [idsArg]: FIRST_BATCH },
      { auditBatchId: "audit-1", [idsArg]: SECOND_BATCH },
    ]);
    expect(warning).toHaveBeenCalledWith(
      `100 of 102 ${noun} deleted. 2 still selected.`,
      "The event is being deleted",
    );
    expect(dialog().count).toBe(SECOND_BATCH.length);

    table.unmount();
    await convex.close();
  },
);
