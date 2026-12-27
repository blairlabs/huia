/// <reference types="altcha/types/react" />
import { useEffect, useImperativeHandle, useRef } from "react";
import type { CSSProperties, Ref } from "react";
import { useMutation } from "convex/react";
import { Effect, Result } from "effect";
import { State } from "altcha/types";
import type { Challenge, CSSVariables, WidgetMethods } from "altcha/types";
import { api } from "@/convex/_generated/api";
import { spamCheckError } from "@/features/verification/spam-check-error";
import type { SpamCheckError } from "@/features/verification/spam-check-error";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { runClientEffect } from "@/lib/run-client-effect";

/** Imperative handle for the ALTCHA widget. */
export type AltchaHandle = {
  /**
   * Solves the spam check, starting verification if needed. Interrupting stops waiting.
   *
   * @returns A program that succeeds with the verified payload, or fails with `SpamCheckError` (`LoadFailed` when the ALTCHA script cannot load, or `Failed` when verification ends without a payload).
   */
  solve: () => Effect.Effect<string, SpamCheckError>;
  /** Clears the solved payload and resets the widget for another request. */
  reset: () => void;
};

type AltchaElement = HTMLElement & WidgetMethods;

type StateChange = CustomEvent<{ state: State; payload: string | null }>;

const CHALLENGE_URL = "convex:altcha-challenge";

const themeVariables: CSSProperties & Partial<CSSVariables> = {
  "--altcha-max-width": "100%",
  "--altcha-border-width": "1px",
  "--altcha-border-radius": "var(--radius-lg)",
  "--altcha-border-color": "var(--input)",
  "--altcha-color-base": "var(--background)",
  "--altcha-color-base-content": "var(--foreground)",
  "--altcha-color-neutral": "var(--muted-foreground)",
  "--altcha-color-neutral-content": "var(--background)",
  "--altcha-color-primary": "var(--primary)",
  "--altcha-color-primary-content": "var(--primary-foreground)",
  "--altcha-color-success": "var(--success-solid)",
  "--altcha-color-success-content": "var(--success-solid-foreground)",
  "--altcha-color-error": "var(--destructive-solid)",
  "--altcha-color-error-content": "var(--destructive-solid-foreground)",
  "--altcha-checkbox-border-color": "var(--input)",
  "--altcha-checkbox-border-radius": "var(--radius-sm)",
  "--altcha-spinner-color": "var(--primary)",
  "--altcha-shadow": "none",
};

function isStateChange(event: Event): event is StateChange {
  if (!(event instanceof CustomEvent)) return false;

  const detail: unknown = event.detail;

  return typeof detail === "object" && detail !== null && "state" in detail;
}

const loadAltcha: Effect.Effect<void, SpamCheckError> = Effect.tryPromise({
  try: async () => await import("altcha"),
  catch: (cause) => spamCheckError("LoadFailed", cause),
}).pipe(
  Effect.andThen(Effect.promise(async () => await customElements.whenDefined("altcha-widget"))),
);

/** Configures the widget once; ALTCHA's own `auto: "onload"` timer can cancel a submit-triggered check and stops focus triggers after `reset()`. */
function configureWidget(widget: AltchaElement, createChallenge: () => Promise<Challenge>) {
  if (widget.getConfiguration().challenge === CHALLENGE_URL) return;

  void widget.configure({
    challenge: CHALLENGE_URL,
    auto: "onfocus",
    fetch: async () => Response.json(await createChallenge()),
  });
}

/** Starts one check; `widget.verify()` awaits hooks before entering `VERIFYING`, and an overlapping call aborts the first. */
function startVerify(widget: AltchaElement, starting: { current: boolean }) {
  if (starting.current || widget.getState() === State.VERIFYING) return;

  starting.current = true;
  void widget.verify();
}

/**
 * Renders the ALTCHA spam-check widget for a form, fetching its challenge from the Convex backend and exposing solve and reset through its ref.
 *
 * Starts when a field in `form` gets focus (`start="on-focus"`), or as soon as the widget loads (`start="on-mount"`).
 */
export function AltchaWidget({
  ref,
  form,
  start = "on-focus",
}: {
  ref: Ref<AltchaHandle>;
  form: string;
  start?: "on-focus" | "on-mount";
}) {
  const createChallenge = useMutation(api.verificationCodes.altchaChallenge);
  const createChallengeRef = useRef(createChallenge);
  const widgetRef = useRef<AltchaElement>(null);
  const payloadRef = useRef<string | null>(null);
  const startingRef = useRef(false);

  useEffect(() => {
    createChallengeRef.current = createChallenge;
  }, [createChallenge]);

  useEffect(() => {
    const widget = widgetRef.current;

    if (!widget) return;

    function onStateChange(event: Event) {
      if (!isStateChange(event)) return;

      startingRef.current = false;
      payloadRef.current = event.detail.state === State.VERIFIED ? event.detail.payload : null;
    }

    widget.addEventListener("statechange", onStateChange);

    let cancelled = false;

    async function prepare() {
      const loaded = await runClientEffect(loadAltcha);

      if (Result.isFailure(loaded)) {
        reportUnexpectedError(loaded.failure);

        return;
      }

      if (cancelled || !widget) return;

      configureWidget(widget, () => createChallengeRef.current({}));

      if (start === "on-mount" && widget.getState() === State.UNVERIFIED) {
        startVerify(widget, startingRef);
      }
    }

    void prepare();

    return () => {
      cancelled = true;
      widget.removeEventListener("statechange", onStateChange);
    };
  }, [start]);

  useImperativeHandle(
    ref,
    () => ({
      solve: Effect.fnUntraced(function* () {
        if (payloadRef.current) return payloadRef.current;

        yield* loadAltcha;

        const widget = widgetRef.current;

        if (!widget) return yield* spamCheckError("Failed");

        if (payloadRef.current) return payloadRef.current;

        configureWidget(widget, () => createChallengeRef.current({}));

        const change = yield* Effect.callback<StateChange["detail"]>((resume) => {
          function onStateChange(event: Event) {
            if (!isStateChange(event) || event.detail.state === State.VERIFYING) return;

            resume(Effect.succeed(event.detail));
          }

          widget.addEventListener("statechange", onStateChange);
          startVerify(widget, startingRef);

          return Effect.sync(() => {
            widget.removeEventListener("statechange", onStateChange);
          });
        });

        if (change.state !== State.VERIFIED || !change.payload) {
          return yield* spamCheckError("Failed");
        }

        return change.payload;
      }),
      reset: () => {
        payloadRef.current = null;
        startingRef.current = false;
        widgetRef.current?.reset();
      },
    }),
    [],
  );

  return (
    <div className="min-h-[70px]">
      <altcha-widget ref={widgetRef} form={form} style={themeVariables} suppressHydrationWarning />
    </div>
  );
}
