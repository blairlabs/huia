/// <reference types="altcha/types/react" />
import { useEffect, useImperativeHandle, useRef, type CSSProperties, type Ref } from "react";
import { useMutation } from "convex/react";
import { Result } from "effect";
import { State, type CSSVariables, type WidgetMethods } from "altcha/types";
import { api } from "@/convex/_generated/api";
import { SpamCheckError } from "@/features/verification/spam-check-error";
import { reportUnexpectedError } from "@/lib/error-tracking";

/**
 * Imperative handle for the ALTCHA widget; `reset` clears the solved payload for another request.
 *
 * `solve` resolves the verified payload, or a `SpamCheckError` with reason `NotReady` before the widget mounts, `LoadFailed` when the ALTCHA script cannot load, or `Failed` when verification ends without a payload.
 */
export type AltchaHandle = {
  solve: () => Promise<Result.Result<string, SpamCheckError>>;
  reset: () => void;
};

type AltchaElement = HTMLElement & WidgetMethods;

type StateChange = CustomEvent<{ state: State; payload: string | null }>;

const CHALLENGE_URL = "convex:altcha-challenge";

const SPAM_CHECK_MESSAGES = {
  NotReady: "The spam check is still loading. Try again.",
  Failed: "The spam check failed. Try again.",
  LoadFailed: "The spam check could not load. Reload the page and try again.",
} satisfies Record<SpamCheckError["reason"], string>;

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

function spamCheckFailure(reason: SpamCheckError["reason"], cause?: unknown) {
  return Result.fail(
    new SpamCheckError({
      operation: "solveSpamCheck",
      reason,
      message: SPAM_CHECK_MESSAGES[reason],
      cause,
    }),
  );
}

async function loadAltcha(): Promise<Result.Result<void, SpamCheckError>> {
  try {
    await import("altcha");
  } catch (cause) {
    return spamCheckFailure("LoadFailed", cause);
  }

  await customElements.whenDefined("altcha-widget");

  return Result.void;
}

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
      const loaded = await loadAltcha();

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
      solve: async () => {
        if (payloadRef.current) return Result.succeed(payloadRef.current);

        const widget = widgetRef.current;

        if (!widget) return spamCheckFailure("Failed");

        const loaded = await loadAltcha();

        if (Result.isFailure(loaded)) return Result.fail(loaded.failure);

        const settled = new Promise<StateChange["detail"]>((resolve) => {
          waitersRef.current.push(resolve);
        });

        if (widget.getState() !== State.VERIFYING) void widget.verify();

        const change = await settled;

        if (change.state !== State.VERIFIED || !change.payload) return spamCheckFailure("Failed");

        return Result.succeed(change.payload);
      },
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
