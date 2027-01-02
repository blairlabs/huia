// @vitest-environment happy-dom
import { convexQuery } from "@convex-dev/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import { PublicEventPage } from "@/features/public-event/public-event-page";
import { testPublicEvent } from "@/features/public-event/public-event-test-helper";
import type { TestPublicEventChange } from "@/features/public-event/public-event-test-helper";
import {
  registrationFormLoader,
  waitlistFormLoader,
} from "@/features/public-event/registration-form-loaders";
import { publicEventQuery } from "@/features/public-event/use-public-event";
import {
  clearCheckoutAttempt,
  saveCheckoutAttempt,
} from "@/features/registration/checkout-attempt";
import { asId } from "@/shared/ids";

const LAST_SEAT_TAKEN = "The last seat was just taken. You can join the waitlist instead.";

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await Promise.all([registrationFormLoader.load(), waitlistFormLoader.load()]);
});

/** Opens the Event's page with its registration form asked for, as `/events/$event/register` does. */
function openRegisterPage(event: TestPublicEventChange = {}) {
  const convex = new ConvexReactClient("https://example.convex.cloud");
  vi.spyOn(convex, "mutation").mockReturnValue(new Promise(() => {}));

  const queryClient = new QueryClient({
    defaultOptions: { queries: { queryFn: () => new Promise(() => {}) } },
  });

  queryClient.setQueryData(convexQuery(api.organizations.getPublicPage, {}).queryKey, null);

  const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });
  const page = document.createElement("div");
  document.body.append(page);
  const root = createRoot(page);

  onTestFinished(async () => {
    act(() => root.unmount());
    page.remove();
    await convex.close();
  });

  /** Shows the page with the Event's latest data, as returned for `submissionKey` when given. */
  function show(change: TestPublicEventChange, submissionKey?: string) {
    const loaded = testPublicEvent(change);
    const { slug } = loaded.event;

    act(() => {
      queryClient.setQueryData(publicEventQuery(slug, submissionKey).queryKey, loaded);
      root.render(
        <RouterContextProvider router={router}>
          <QueryClientProvider client={queryClient}>
            <ConvexProvider client={convex}>
              <PublicEventPage event={slug} loaded={loaded} startRegistering />
            </ConvexProvider>
          </QueryClientProvider>
        </RouterContextProvider>,
      );
    });
  }

  show(event);

  return { page, show };
}

/** The input a visitor can see and use: one inside a hidden form doesn't count. */
function usableInput(page: HTMLElement, name: string) {
  const inputs = [...page.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)];

  return inputs.find((input) => input.closest("[hidden]") === null);
}

function type(page: HTMLElement, name: string, value: string) {
  const input = usableInput(page, name);

  act(() => {
    Reflect.set(HTMLInputElement.prototype, "value", value, input);
    input?.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

test("the waitlist form keeps the name and email typed before the last seat went, and says why it is there", () => {
  const { page, show } = openRegisterPage();
  type(page, "attendeeName", "Mere Tane");
  type(page, "attendeeEmail", "mere@example.com");

  show({ isFull: true });

  expect(usableInput(page, "attendeeName")).toBeUndefined();
  expect(usableInput(page, "name")?.value).toBe("Mere Tane");
  expect(usableInput(page, "email")?.value).toBe("mere@example.com");
  expect(page.querySelector("[role=alert]")?.textContent).toContain(LAST_SEAT_TAKEN);
});

test("someone back from checkout to an event that was already full sees no message about the last seat", () => {
  saveCheckoutAttempt("workshop", "submission-key");
  onTestFinished(() => clearCheckoutAttempt("workshop"));
  const { page, show } = openRegisterPage({ isFull: true });
  expect(usableInput(page, "attendeeName")).toBeDefined();

  show({ isFull: true }, "submission-key");

  expect(usableInput(page, "name")?.value).toBe("");
  expect(page.querySelector("[role=alert]")?.textContent).toContain("Every spot for Workshop");
});

test("a full event that closes and reopens does not say the last seat was just taken", () => {
  const { page, show } = openRegisterPage();

  show({ status: "closed" });
  show({ isFull: true });

  expect(page.querySelector("[role=alert]")?.textContent).toContain("Every spot for Workshop");
});

test("the registration form comes back with every detail when a seat opens again", () => {
  const { page, show } = openRegisterPage();
  type(page, "attendeeName", "Mere Tane");
  type(page, "answers.diet", "Vegan");
  type(page, "discountCode", "EARLYBIRD");
  act(() => usableInput(page, "answers.photos")?.click());

  show({ isFull: true });
  expect(usableInput(page, "answers.diet")).toBeUndefined();
  show({ isFull: false });

  expect(usableInput(page, "attendeeName")?.value).toBe("Mere Tane");
  expect(usableInput(page, "answers.diet")?.value).toBe("Vegan");
  expect(usableInput(page, "discountCode")?.value).toBe("EARLYBIRD");
  expect(usableInput(page, "answers.photos")?.checked).toBe(true);
  expect(page.textContent).not.toContain(LAST_SEAT_TAKEN);
});

test("details typed for one event do not show on another", () => {
  const { page, show } = openRegisterPage();
  type(page, "attendeeName", "Mere Tane");

  show({ _id: asId("market"), slug: "market" });

  expect(usableInput(page, "attendeeName")?.value).toBe("");
});
