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

/** Mounts a form with the real ALTCHA widget whose challenge requests stay pending so state and request count can be observed. */
function openForm(start?: "on-focus" | "on-mount") {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("isSecureContext", true);

  const client = new ConvexReactClient("https://example.convex.cloud");
  const requestChallenge = vi.spyOn(client, "mutation").mockReturnValue(new Promise(() => {}));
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

test("overlapping solve calls before verification begins request one challenge and settle on reset", async () => {
  const { handle, requestChallenge, widgetState, scriptLoaded } = openForm();
  const altcha = handle.current;

  expect(altcha).not.toBeNull();

  if (!altcha) return;

  await scriptLoaded();

  let settled = false;

  const first = runClientEffect(altcha.solve()).finally(() => {
    settled = true;
  });

  const second = runClientEffect(altcha.solve()).finally(() => {
    settled = true;
  });

  await act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 20);
    });
  });

  expect(settled).toBe(false);
  expect(widgetState()).toBe(State.VERIFYING);
  expect(requestChallenge).toHaveBeenCalledOnce();

  act(() => altcha.reset());

  const [firstResult, secondResult] = await Promise.all([first, second]);

  expect(Result.isFailure(firstResult) && firstResult.failure.reason).toBe("Failed");
  expect(Result.isFailure(secondResult) && secondResult.failure.reason).toBe("Failed");
});
