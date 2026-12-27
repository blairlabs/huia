// @vitest-environment happy-dom
import { act } from "react";
import { convexQuery } from "@convex-dev/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import {
  clearCheckoutAttempt,
  saveCheckoutAttempt,
  saveRegistrationDraft,
} from "@/features/registration/checkout-attempt";
import { RegistrationForm } from "@/features/registration/registration-form";
import { useCheckoutCancellation } from "@/features/registration/use-checkout-cancellation";
import { asId } from "@/shared/ids";

const EVENT = {
  _id: asId<"events">("event"),
  name: "Workshop",
  slug: "workshop",
  status: "open" as const,
  ticketPriceCents: 2_500,
  capacity: 1,
  spotsRemaining: 1,
  imageUrl: null,
  imageSrcSet: null,
  startDate: undefined,
  endDate: undefined,
  startTime: undefined,
  endTime: undefined,
  description: undefined,
  location: undefined,
  latitude: undefined,
  longitude: undefined,
  contactEmail: undefined,
  waitlistConfirmationText: undefined,
};

afterEach(() => {
  clearCheckoutAttempt("workshop");
  vi.unstubAllGlobals();
});

function ReturnedPage() {
  useCheckoutCancellation("workshop", "checkout_a");

  return (
    <RegistrationForm event={EVENT} fields={[]} onBack={() => {}} onVerifyingChange={() => {}} />
  );
}

test("the form stays pending until the cancellation finishes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  saveCheckoutAttempt("workshop", "00000000-0000-4000-8000-000000000000");
  saveRegistrationDraft("workshop", {
    attendeeName: "Ana Ngata",
    attendeeEmail: "ana@example.com",
    answers: {},
    discountCode: "",
    questions: {},
  });

  const rootRoute = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ["/events/workshop/register"] }),
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "/events/$event/register" }),
    ]),
  });

  const queryClient = new QueryClient({
    defaultOptions: { queries: { queryFn: () => new Promise(() => {}) } },
  });

  queryClient.setQueryData(convexQuery(api.organizations.getPublicPage, {}).queryKey, null);

  const convex = new ConvexReactClient("https://example.convex.cloud");

  const cancelling = Promise.withResolvers<{ kind: "released" }>();
  vi.spyOn(convex, "action").mockImplementation(async () => await cancelling.promise);

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  onTestFinished(async () => {
    act(() => root.unmount());
    container.remove();
    await convex.close();
  });

  act(() => {
    root.render(
      <RouterContextProvider router={router}>
        <QueryClientProvider client={queryClient}>
          <ConvexProvider client={convex}>
            <ReturnedPage />
          </ConvexProvider>
        </QueryClientProvider>
      </RouterContextProvider>,
    );
  });

  await act(async () => {
    container
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
  });

  expect(container.textContent).toContain("Sending code…");

  cancelling.resolve({ kind: "released" });
  await vi.waitFor(() => expect(container.textContent).not.toContain("Sending code…"));
});
