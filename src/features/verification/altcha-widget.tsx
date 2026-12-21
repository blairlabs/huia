/// <reference types="altcha/types/react" />
import { useEffect, useImperativeHandle, useRef } from "react";
import type { CSSProperties, Ref } from "react";
import { useMutation } from "convex/react";
import { Effect, Result } from "effect";
import { State } from "altcha/types";
import type { CSSVariables, WidgetMethods } from "altcha/types";
import { api } from "@/convex/_generated/api";
import { spamCheckError } from "@/features/verification/spam-check-error";
import type { SpamCheckError } from "@/features/verification/spam-check-error";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { runClientEffect } from "@/lib/run-client-effect";

/**
 * Imperative handle for the ALTCHA widget; `reset` clears the solved payload for another request.
 *
 * `solve` returns a program that succeeds with the verified payload, or fails with a `SpamCheckError` with reason `LoadFailed` when the ALTCHA script cannot load, or `Failed` when verification ends without a payload. Interrupting it stops waiting for verification.
 */
export type AltchaHandle = {
  solve: () => Effect.Effect<string, SpamCheckError>;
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

/** Render the ALTCHA spam-check widget for a form, fetching its challenge from the Convex backend and exposing solve and reset through its ref. */
export function AltchaWidget({ ref, form }: { ref: Ref<AltchaHandle>; form: string }) {
  const createChallenge = useMutation(api.verificationCodes.altchaChallenge);
  const createChallengeRef = useRef(createChallenge);
  const widgetRef = useRef<AltchaElement>(null);
  const payloadRef = useRef<string | null>(null);
  const waitersRef = useRef<((change: StateChange["detail"]) => void)[]>([]);

  useEffect(() => {
    createChallengeRef.current = createChallenge;
  }, [createChallenge]);

  useEffect(() => {
    const widget = widgetRef.current;

    if (!widget) return;

    function onStateChange(event: Event) {
      if (!isStateChange(event)) return;

      payloadRef.current = event.detail.state === State.VERIFIED ? event.detail.payload : null;

      if (event.detail.state === State.VERIFYING) return;

      for (const resolve of waitersRef.current.splice(0)) resolve(event.detail);
    }

    widget.addEventListener("statechange", onStateChange);

    let cancelled = false;

    async function configure() {
      const loaded = await runClientEffect(loadAltcha);

      if (Result.isFailure(loaded)) {
        reportUnexpectedError(loaded.failure);

        return;
      }

      if (cancelled || !widget) return;

      await widget.configure({
        challenge: CHALLENGE_URL,
        auto: "onfocus",
        fetch: async () => Response.json(await createChallengeRef.current({})),
      });
    }

    void configure();

    return () => {
      cancelled = true;
      widget.removeEventListener("statechange", onStateChange);
    };
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      solve: () =>
        Effect.gen(function* () {
          if (payloadRef.current) return payloadRef.current;

          const widget = widgetRef.current;

          if (!widget) return yield* spamCheckError("Failed");

          yield* loadAltcha;

          const change = yield* Effect.callback<StateChange["detail"]>((resume) => {
            const waiters = waitersRef.current;
            const waiter = (settled: StateChange["detail"]) => resume(Effect.succeed(settled));

            waiters.push(waiter);

            if (widget.getState() !== State.VERIFYING) void widget.verify();

            return Effect.sync(() => {
              const index = waiters.indexOf(waiter);

              if (index !== -1) waiters.splice(index, 1);
            });
          });

          if (change.state !== State.VERIFIED || !change.payload) {
            return yield* spamCheckError("Failed");
          }

          return change.payload;
        }),
      reset: () => {
        payloadRef.current = null;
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
