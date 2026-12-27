// @vitest-environment happy-dom
import type { PropsWithChildren } from "react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { afterEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import {
  clearCheckoutAttempt,
  saveCheckoutAttempt,
} from "@/features/registration/checkout-attempt";
import {
  checkoutCancellationSettled,
  useCheckoutCancellation,
} from "@/features/registration/use-checkout-cancellation";
import { renderHook } from "@/lib/render-hook-test-helper";

const KEY = "00000000-0000-4000-8000-000000000000";
const CHECKOUT_ID = "checkout_a";
const FORM = "/events/workshop/register";

afterEach(() => {
  clearCheckoutAttempt("workshop");
  vi.unstubAllGlobals();
});

type CancelReply =
  | { kind: "released" }
  | { kind: "payment-submitted"; stripeSessionId: string }
  | Error;

const RELEASED: CancelReply = { kind: "released" };

function openRegisterPage(
  checkoutReturn: string | undefined,
  reply: CancelReply | Promise<CancelReply> = RELEASED,
) {
  const root = createRootRoute();

  const router = createRouter({
    history: createMemoryHistory({
      initialEntries: [checkoutReturn ? `${FORM}?checkout=${checkoutReturn}` : FORM],
    }),
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/events/$event/register" }),
      createRoute({ getParentRoute: () => root, path: "/events/$event/success" }),
    ]),
  });

  const convex = new ConvexReactClient("https://example.convex.cloud");

  const cancel = vi.spyOn(convex, "action").mockImplementation(async () => {
    const settled = await reply;

    if (settled instanceof Error) throw settled;

    return settled;
  });

  const page = renderHook(
    () => useCheckoutCancellation("workshop", checkoutReturn),
    ({ children }: PropsWithChildren) => (
      <RouterContextProvider router={router}>
        <ConvexProvider client={convex}>{children}</ConvexProvider>
      </RouterContextProvider>
    ),
  );

  onTestFinished(async () => {
    page.unmount();
    await convex.close();
  });

  return {
    cancel,
    address: () => router.history.location.href,
    entries: () => router.history.length,
  };
}

test("returning through the cancel link cancels this tab's Checkout and drops the marker", async () => {
  saveCheckoutAttempt("workshop", KEY);
  const page = openRegisterPage(CHECKOUT_ID);

  await vi.waitFor(() => expect(page.address()).toBe(FORM));
  expect(page.entries()).toBe(1);
  expect(page.cancel).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
    submissionKey: KEY,
    checkoutId: CHECKOUT_ID,
  });
});

test("the cancel link cancels nothing in a browser that did not open the Checkout", async () => {
  const page = openRegisterPage(CHECKOUT_ID);

  await vi.waitFor(() => expect(page.address()).toBe(FORM));
  expect(page.cancel).not.toHaveBeenCalled();
});

test("opening the form without the marker, as Back does, leaves the Checkout alone", () => {
  saveCheckoutAttempt("workshop", KEY);

  expect(openRegisterPage(undefined).cancel).not.toHaveBeenCalled();
});

test("a Checkout that was already paid opens its payment result", async () => {
  saveCheckoutAttempt("workshop", KEY);

  const page = openRegisterPage(CHECKOUT_ID, {
    kind: "payment-submitted",
    stripeSessionId: "cs_paid",
  });

  await vi.waitFor(() => expect(page.address()).toBe("/events/workshop/success?cs=cs_paid"));
});

test.each([
  { reply: RELEASED, maySubmit: true },
  { reply: new Error("offline"), maySubmit: true },
  { reply: { kind: "payment-submitted", stripeSessionId: "cs_paid" } as const, maySubmit: false },
])(
  "the form waits for the cancellation, then may submit: $maySubmit",
  async ({ reply, maySubmit }) => {
    saveCheckoutAttempt("workshop", KEY);
    const cancelling = Promise.withResolvers<CancelReply>();
    openRegisterPage(CHECKOUT_ID, cancelling.promise);
    const settled = vi.fn<(maySubmit: boolean) => void>();

    void checkoutCancellationSettled().then(settled);
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    expect(settled).not.toHaveBeenCalled();

    cancelling.resolve(reply);
    await vi.waitFor(() => expect(settled).toHaveBeenCalledExactlyOnceWith(maySubmit));
  },
);

test("a cancellation that cannot reach the server leaves the visitor on the form", async () => {
  saveCheckoutAttempt("workshop", KEY);
  const page = openRegisterPage(CHECKOUT_ID, new Error("offline"));

  await vi.waitFor(() => expect(page.address()).toBe(FORM));
  expect(page.cancel).toHaveBeenCalledOnce();
});
