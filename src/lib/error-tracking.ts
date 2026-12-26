import type * as SentryClient from "@/lib/sentry-client";
import { isUnexpectedError } from "@/lib/errors";

let sentry: Promise<SentryClientModule | null> | undefined;

type SentryClientModule = typeof SentryClient;

/** Imports and initialises the Sentry client when `dsn` is non-empty, returning `null` otherwise. */
export async function connectSentry(
  dsn: string | undefined,
  release: string | undefined,
  importClient: () => Promise<SentryClientModule>,
): Promise<SentryClientModule | null> {
  if (!dsn) return null;

  const client = await importClient();

  client.initSentry(dsn, release);

  return client;
}

async function loadSentry(): Promise<SentryClientModule | null> {
  const { env } = await import("@/lib/env");

  return await connectSentry(
    env.VITE_SENTRY_DSN,
    env.VITE_SENTRY_RELEASE,
    async () => await import("@/lib/sentry-client"),
  );
}

/** Lazily loads and initialises client-side Sentry error tracking once in the browser, resolving to `null` during SSR, when `VITE_SENTRY_DSN` is unset, or if loading fails. */
export function startErrorTracking(): Promise<SentryClientModule | null> {
  if (import.meta.env.SSR) return Promise.resolve(null);

  sentry ??= loadSentry().catch(() => {
    sentry = undefined;

    return null;
  });

  return sentry;
}

function loadErrorTracking(): void {
  void startErrorTracking();
}

/** Schedules client-side Sentry initialisation during browser idle time (with a 5-second timeout), or on the next macrotask when `requestIdleCallback` is unavailable. */
export function startErrorTrackingWhenIdle(): void {
  if ("requestIdleCallback" in window) requestIdleCallback(loadErrorTracking, { timeout: 5000 });
  else setTimeout(loadErrorTracking);
}

/** Reports `cause` to Sentry when it is an unexpected error, ignoring expected user-facing Convex errors, `notFound`, and `redirect` errors. */
export function reportUnexpectedError(cause: unknown): void {
  if (!isUnexpectedError(cause)) return;

  void startErrorTracking().then((client) => client?.captureException(cause));
}

/** Logs a React error boundary failure to the console and forwards it to Sentry if unexpected. */
export function reportReactError(cause: unknown): void {
  console.error(cause);
  reportUnexpectedError(cause);
}
