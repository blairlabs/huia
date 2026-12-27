// @vitest-environment happy-dom
import { act, createRef } from "react";
import { State } from "altcha/types";
import type { WidgetMethods } from "altcha/types";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { Result } from "effect";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vite-plus/test";
import { Input } from "@/components/ui/input";
import { AltchaWidget } from "@/features/verification/altcha-widget";
import type { AltchaHandle } from "@/features/verification/altcha-widget";
import { runClientEffect } from "@/lib/run-client-effect";

type AltchaElement = HTMLElement & WidgetMethods;

/** Mounts a form with the real ALTCHA widget whose challenge requests stay pending by default so state and request count can be observed. */
function openForm(
  start?: "on-focus" | "on-mount",
  challengeResponse: () => Promise<never> = () => new Promise(() => {}),
) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("isSecureContext", true);

  const client = new ConvexReactClient("https://example.convex.cloud");
  const requestChallenge = vi.spyOn(client, "mutation").mockImplementation(challengeResponse);
  const handle = createRef<AltchaHandle>();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  onTestFinished(() => {
    act(() => root.unmount());
    container.remove();
  });

  act(() =>
    root.render(
      <ConvexProvider client={client}>
        <form id="registration">
          <Input />
        </form>
        <AltchaWidget ref={handle} form="registration" start={start} />
      </ConvexProvider>,
    ),
  );

  return {
    handle,
    requestChallenge,
    widget: () => container.querySelector<AltchaElement>("altcha-widget"),
    widgetState: () => container.querySelector<AltchaElement>("altcha-widget")?.getState(),
    focusInput: () => container.querySelector("input")?.focus(),
    scriptLoaded: async () =>
      await act(async () => {
        await vi.waitFor(() =>
          expect(container.querySelector("altcha-widget")?.childElementCount).toBeGreaterThan(0),
        );
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 20);
        });
      }),
  };
}

test("solving before the script loads on an on-mount form requests one challenge", async () => {
  const { handle, requestChallenge, widgetState, scriptLoaded } = openForm("on-mount");
  const altcha = handle.current;

  expect(altcha).not.toBeNull();

  if (!altcha) return;

  let settled = false;

  const pending = runClientEffect(altcha.solve()).finally(() => {
    settled = true;
  });

  await scriptLoaded();

  expect(settled).toBe(false);
  expect(widgetState()).toBe(State.VERIFYING);
  expect(requestChallenge).toHaveBeenCalledOnce();

  act(() => altcha.reset());

  const result = await pending;

  expect(Result.isFailure(result) && result.failure.reason).toBe("Failed");
});

test("the spam check enters verifying and requests one challenge on mount when requested", async () => {
  const { requestChallenge, widgetState, scriptLoaded } = openForm("on-mount");

  await scriptLoaded();

  await vi.waitFor(() => expect(widgetState()).toBe(State.VERIFYING));
  expect(requestChallenge).toHaveBeenCalledOnce();
});

test("the spam check stays unverified until a field has focus by default", async () => {
  const { requestChallenge, widgetState, focusInput, scriptLoaded } = openForm();

  await scriptLoaded();
  expect(widgetState()).toBe(State.UNVERIFIED);
  expect(requestChallenge).not.toHaveBeenCalled();

  act(() => focusInput());

  await vi.waitFor(() => expect(widgetState()).toBe(State.VERIFYING));
  expect(requestChallenge).toHaveBeenCalledOnce();
});

test("a failed challenge request ends the widget in error and fails solve", async () => {
  const { handle, widgetState, scriptLoaded } = openForm("on-focus", () =>
    Promise.reject(new Error("network down")),
  );

  const altcha = handle.current;

  expect(altcha).not.toBeNull();

  if (!altcha) return;

  await scriptLoaded();

  const result = await runClientEffect(altcha.solve());

  expect(widgetState()).toBe(State.ERROR);
  expect(Result.isFailure(result) && result.failure.reason).toBe("Failed");
});

test("an expired solved challenge resets to unverified so focusing a field starts a fresh check", async () => {
  const { handle, requestChallenge, widget, widgetState, focusInput, scriptLoaded } = openForm();
  const altcha = handle.current;

  expect(altcha).not.toBeNull();

  if (!altcha) return;

  await scriptLoaded();

  const el = widget();

  expect(el).not.toBeNull();

  if (!el) return;

  void el.configure({ test: true, minDuration: 0 });
  const solved = await runClientEffect(altcha.solve());

  expect(Result.isSuccess(solved)).toBe(true);
  expect(widgetState()).toBe(State.VERIFIED);

  void el.configure({ test: false });
  act(() => el.setState(State.EXPIRED));

  await vi.waitFor(() => expect(widgetState()).toBe(State.UNVERIFIED));
  expect(el.textContent).not.toMatch(/expired/i);
  expect(requestChallenge).not.toHaveBeenCalled();

  act(() => focusInput());

  await vi.waitFor(() => expect(widgetState()).toBe(State.VERIFYING));
  expect(requestChallenge).toHaveBeenCalledOnce();

  let settled = false;

  const nextSolve = runClientEffect(altcha.solve()).finally(() => {
    settled = true;
  });

  await act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 20);
    });
  });

  expect(settled).toBe(false);

  act(() => altcha.reset());
  await nextSolve;
});
