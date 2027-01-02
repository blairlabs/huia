// @vitest-environment happy-dom
import { ConvexQueryClient } from "@convex-dev/react-query";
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
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { z } from "zod";
import type { api } from "@/convex/_generated/api";

const EVENT = {
  _id: "event",
  name: "Tech Night",
  checkInSessions: [
    { id: "s_friday", name: "Friday" },
    { id: "s_saturday", name: "Saturday" },
  ],
  activeCheckInSessionId: "s_friday",
};

const CHECKED_IN = {
  alreadyCheckedIn: false,
  checkedInAt: 1,
  sessionId: "s_friday",
  sessionName: "Friday",
  isMultiSession: true,
};

const NAMES = new Map([
  ["ticket-ana", "Ana Tui"],
  ["ticket-wiremu", "Wiremu Pene"],
]);

const missingArgs = z.object({
  checkIns: z.array(z.object({ ticketId: z.string(), sessionId: z.string() })),
});

/** What the server has recorded, as Ticket IDs. Every Check-in here is for the active session. */
let recorded: Set<string>;

/** The code the camera sees. */
let codeInView: string | undefined;

beforeEach(() => {
  recorded = new Set();
  codeInView = undefined;
  window.sessionStorage.clear();
  vi.stubEnv("VITE_APP_URL", "https://huia.example");
  vi.stubEnv("VITE_CONVEX_URL", "https://example.convex.cloud");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("Worker", undefined);
  vi.stubGlobal("WebAssembly", undefined);
  vi.stubGlobal(
    "BarcodeDetector",
    class {
      detect = () => Promise.resolve(codeInView ? [{ rawValue: codeInView }] : []);
    },
  );
  Object.defineProperty(window.navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: () =>
        Promise.resolve(Object.assign(new MediaStream(), { getTracks: () => [] })),
    },
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockReturnValue(4);
  vi.spyOn(HTMLMediaElement.prototype, "currentTime", "get").mockImplementation(() =>
    performance.now(),
  );
});

afterEach(() => {
  Reflect.deleteProperty(window.navigator, "mediaDevices");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** The server's answer to any query but `missingCheckIns`. */
function answer(name: string, userId: string) {
  switch (name) {
    case "users:current":
      return { _id: userId, name: userId };
    case "memberships:current":
      return { kind: "member", role: "helper" };
    case "events/queries:getById":
      return EVENT;
    case "registrations:searchForCheckIn":
      return [
        {
          _id: "registration-ana",
          attendeeName: "Ana Tui",
          attendeeEmail: "ana@example.com",
          ticket: { _id: "ticket-ana", restriction: null, activeSessionCheckedIn: false },
        },
      ];
    default:
      return null;
  }
}

/** Waits for `check` to pass, letting React render between tries. */
function until(check: () => void) {
  return vi.waitFor(async () => {
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 10);
      });
    });
    check();
  });
}

/**
 * Loads the Check-in page as `userId`. Loading again is a reload: nothing but the tab's
 * `sessionStorage` carries over. While `offline`, the server answers only what the page's render
 * already has.
 */
async function loadPage({ userId = "helper", offline = false } = {}) {
  vi.resetModules();
  const { CheckInPage } = await import("@/features/check-in/check-in-page");

  const convex = new ConvexReactClient("https://example.convex.cloud");
  const convexQueries = new ConvexQueryClient(convex);
  const server = { offline };

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        queryKeyHashFn: convexQueries.hashFn(),
        queryFn: async ({ queryKey: [, fn, args] }) => {
          // SAFETY: every query without its own queryFn is a Convex one, whose key holds the function second.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see above
          const name = getFunctionName(fn as typeof api.users.current);

          if (name !== "registrations:missingCheckIns") return answer(name, userId);

          if (server.offline) return await new Promise<never>(() => {});

          return missingArgs
            .parse(args)
            .checkIns.filter(({ ticketId }) => !recorded.has(ticketId))
            .map(({ ticketId, sessionId }) => ({
              ticketId,
              sessionId,
              attendeeName: NAMES.get(ticketId) ?? null,
            }));
        },
        retry: false,
      },
    },
  });

  const mutation = vi.spyOn(convex, "mutation").mockReturnValue(new Promise(() => {}));
  const rootRoute = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ["/dashboard/events/event/check-in"] }),
    routeTree: rootRoute.addChildren([
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/dashboard/events/$event/check-in",
        component: CheckInPage,
      }),
    ]),
  });

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let isOpen = true;

  const close = async () => {
    if (!isOpen) return;
    isOpen = false;
    act(() => root.unmount());
    container.remove();
    queryClient.clear();
    await convex.close();
  };

  onTestFinished(close);

  await act(async () => {
    await router.load();
    root.render(
      <ConvexProvider client={convex}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </ConvexProvider>,
    );
  });

  const notice = () => container.querySelector('[role="alert"]')?.textContent ?? null;

  const searchInput = () =>
    container.querySelector<HTMLInputElement>('[aria-label="Search participants"]');

  const click = (label: string) =>
    act(() => {
      const button = [...container.querySelectorAll("button")].find(
        ({ textContent }) => textContent === label,
      );

      if (!button) throw new Error(`No button labelled "${label}"`);
      button.click();
    });

  await until(() => expect(searchInput()).not.toBeNull());

  return {
    close,
    mutation,
    notice,
    searchInput,
    click,
    /** Has the server answer again, as it does whenever its data changes. */
    async sync() {
      server.offline = false;
      await act(() => queryClient.resetQueries({ queryKey: ["convexQuery"] }));
    },
    async checkInByLookup(name: string) {
      act(() => {
        const input = searchInput();

        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
          input,
          name,
        );
        input?.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await until(() => expect(container.textContent).toContain("Print badge"));
      click("Check in");
      expect(mutation).toHaveBeenCalledOnce();
    },
    async scan(code: string) {
      codeInView = code;
      await until(() => expect(mutation).toHaveBeenCalled());
      codeInView = undefined;
    },
  };
}

const stored = () => window.sessionStorage.getItem("huia:unconfirmed-check-ins");

test("after a reload, a manual check-in that never reached the server is named, and can be looked up or dismissed", async () => {
  const before = await loadPage();
  await before.checkInByLookup("Ana");
  await before.close();

  const after = await loadPage({ offline: true });
  await until(() => expect(after.notice()).toContain("may not have gone through"));
  expect(after.notice()).not.toContain("Not checked in");

  await after.sync();
  await until(() => expect(after.notice()).toContain("Not checked in"));
  expect(after.notice()).toContain("Ana Tui (Friday)");

  after.click("Look up");
  expect(after.searchInput()?.value).toBe("Ana Tui");
  expect(after.mutation).not.toHaveBeenCalled();

  after.click("Dismiss");
  await until(() => expect(after.notice()).toBeNull());
  await after.close();

  expect((await loadPage()).notice()).toBeNull();
});

test("after a reload, a scan that never reached the server is named without having stored its code or anybody's details", async () => {
  const before = await loadPage();
  await before.scan("events-ticket:v1:ticket-wiremu:12345678");
  expect(stored()).toContain("ticket-wiremu");
  expect(stored()).not.toMatch(/12345678|Wiremu|@/);
  await before.close();

  const after = await loadPage();
  await until(() => expect(after.notice()).toContain("Wiremu Pene"));
});

test("dismissing a person keeps the note of a retry that is still waiting", async () => {
  const before = await loadPage();
  await before.checkInByLookup("Ana");
  await before.close();

  const retry = await loadPage();
  await until(() => expect(retry.notice()).toContain("Ana Tui"));
  await retry.checkInByLookup("Ana");
  retry.click("Dismiss");
  await until(() => expect(retry.notice()).toBeNull());
  await retry.close();

  const after = await loadPage();
  await until(() => expect(after.notice()).toContain("Ana Tui"));
});

test("a check-in recorded before the reload is never called failed, even once it is undone", async () => {
  const before = await loadPage();
  await before.checkInByLookup("Ana");
  recorded.add("ticket-ana");
  await before.close();

  const after = await loadPage();
  await until(() => expect(after.notice()).toBeNull());
  expect(window.sessionStorage).toHaveLength(0);

  recorded.delete("ticket-ana");
  await after.sync();
  expect(after.notice()).toBeNull();
});

test.each([
  ["accepted", () => Promise.resolve(CHECKED_IN)],
  ["refused", () => Promise.reject(new Error("refused"))],
])("a check-in the server %s before the reload is not mentioned after it", async (_, respond) => {
  const before = await loadPage();
  before.mutation.mockImplementation(respond);
  await before.checkInByLookup("Ana");
  await until(() => expect(window.sessionStorage).toHaveLength(0));
  await before.close();

  expect((await loadPage()).notice()).toBeNull();
});

test("another person signing in on the tab is shown nothing, and the note is deleted", async () => {
  const before = await loadPage({ userId: "first" });
  await before.checkInByLookup("Ana");
  await before.close();

  const second = await loadPage({ userId: "second" });
  await until(() => expect(window.sessionStorage).toHaveLength(0));
  expect(second.notice()).toBeNull();
  expect(second.mutation).not.toHaveBeenCalled();
});

test("signing out forgets unconfirmed check-ins, and a failed sign-out keeps them", async () => {
  const before = await loadPage();
  await before.checkInByLookup("Ana");

  const { signOutFromShell } = await import("@/components/shell/sign-out-action");
  vi.spyOn(window.location, "assign").mockReturnValue();

  vi.stubGlobal("fetch", () => Promise.resolve(new Response("{}", { status: 400 })));
  await signOutFromShell();
  expect(stored()).toContain("ticket-ana");

  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ success: true })));
  await signOutFromShell();
  expect(window.sessionStorage).toHaveLength(0);
});
