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
    unmount: page.unmount,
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

const PAID_RESULT = "/events/workshop/success?cs=cs_paid";

test.each([
  { reply: RELEASED, maySubmit: true, address: FORM },
  { reply: new Error("offline"), maySubmit: true, address: FORM },
  {
    reply: { kind: "payment-submitted", stripeSessionId: "cs_paid" } as const,
    maySubmit: false,
    address: PAID_RESULT,
  },
])(
  "the form waits for the cancellation, then may submit: $maySubmit",
  async ({ reply, maySubmit, address }) => {
    saveCheckoutAttempt("workshop", KEY);
    const cancelling = Promise.withResolvers<CancelReply>();
    const page = openRegisterPage(CHECKOUT_ID, cancelling.promise);
    const settled = vi.fn<(maySubmit: boolean) => void>();

    void checkoutCancellationSettled("workshop").then(settled);
    await vi.waitFor(() => expect(page.cancel).toHaveBeenCalledOnce());
    expect(settled).not.toHaveBeenCalled();
    await expect(checkoutCancellationSettled("another-event")).resolves.toBe(true);

    cancelling.resolve(reply);
    await vi.waitFor(() => expect(settled).toHaveBeenCalledExactlyOnceWith(maySubmit));
    expect(page.address()).toBe(address);
  },
);

test("leaving the form before a paid cancellation settles stays where the visitor went", async () => {
  saveCheckoutAttempt("workshop", KEY);
  const cancelling = Promise.withResolvers<CancelReply>();
  const page = openRegisterPage(CHECKOUT_ID, cancelling.promise);

  await vi.waitFor(() => expect(page.cancel).toHaveBeenCalledOnce());
  page.unmount();
  cancelling.resolve({ kind: "payment-submitted", stripeSessionId: "cs_paid" });

  await expect(checkoutCancellationSettled("workshop")).resolves.toBe(true);
  expect(page.address()).toBe(FORM);
});
