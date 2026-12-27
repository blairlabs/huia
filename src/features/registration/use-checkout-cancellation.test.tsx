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
import { useCheckoutCancellation } from "@/features/registration/use-checkout-cancellation";
import type { CheckoutReturn } from "@/features/registration/use-checkout-cancellation";
import { renderHook } from "@/lib/render-hook-test-helper";

const KEY = "00000000-0000-4000-8000-000000000000";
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

function openRegisterPage(checkoutReturn: CheckoutReturn, reply: CancelReply = RELEASED) {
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
    if (reply instanceof Error) throw reply;

    return await Promise.resolve(reply);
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
  const page = openRegisterPage("cancelled");

  await vi.waitFor(() => expect(page.address()).toBe(FORM));
  expect(page.entries()).toBe(1);
  expect(page.cancel).toHaveBeenCalledExactlyOnceWith(expect.anything(), { submissionKey: KEY });
});

test("the cancel link cancels nothing in a browser that did not open the Checkout", async () => {
  const page = openRegisterPage("cancelled");

  await vi.waitFor(() => expect(page.address()).toBe(FORM));
  expect(page.cancel).not.toHaveBeenCalled();
});

test("opening the form without the marker, as Back does, leaves the Checkout alone", () => {
  saveCheckoutAttempt("workshop", KEY);

  expect(openRegisterPage(undefined).cancel).not.toHaveBeenCalled();
});

test("a Checkout that was already paid opens its payment result", async () => {
  saveCheckoutAttempt("workshop", KEY);

  const page = openRegisterPage("cancelled", {
    kind: "payment-submitted",
    stripeSessionId: "cs_paid",
  });

  await vi.waitFor(() => expect(page.address()).toBe("/events/workshop/success?cs=cs_paid"));
});

test("a cancellation that cannot reach the server leaves the visitor on the form", async () => {
  saveCheckoutAttempt("workshop", KEY);
  const page = openRegisterPage("cancelled", new Error("offline"));

  await vi.waitFor(() => expect(page.address()).toBe(FORM));
  expect(page.cancel).toHaveBeenCalledOnce();
});
