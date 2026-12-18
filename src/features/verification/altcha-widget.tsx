/// <reference types="altcha/types/react" />
import { useEffect, useImperativeHandle, useRef, type CSSProperties, type Ref } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { State, type CSSVariables, type WidgetMethods } from "altcha/types";
import { api } from "@/convex/_generated/api";

/** Imperative handle for the ALTCHA widget: solve resolves the verified payload or rejects when the spam check fails, and reset clears it for another request. */
export type AltchaHandle = {
  solve: () => Promise<string>;
  reset: () => void;
};

type AltchaElement = HTMLElement & WidgetMethods;

type StateChange = CustomEvent<{ state: State; payload: string | null }>;

const CHALLENGE_URL = "convex:altcha-challenge";

const SPAM_CHECK_FAILED = "The spam check failed. Try again.";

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

async function loadAltcha(): Promise<void> {
  await import("altcha");
  await customElements.whenDefined("altcha-widget");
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
      await loadAltcha();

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
        if (payloadRef.current) return payloadRef.current;

        const widget = widgetRef.current;

        if (!widget) throw new ConvexError(SPAM_CHECK_FAILED);

        await loadAltcha();

        const settled = new Promise<StateChange["detail"]>((resolve) => {
          waitersRef.current.push(resolve);
        });

        if (widget.getState() !== State.VERIFYING) void widget.verify();

        const change = await settled;

        if (change.state !== State.VERIFIED || !change.payload)
          throw new ConvexError(SPAM_CHECK_FAILED);

        return change.payload;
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
