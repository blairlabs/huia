import type * as SentryClient from "@/lib/sentry-client";
import { isUnexpectedError } from "@/lib/errors";

let sentry: Promise<SentryClientModule | null> | undefined;

type SentryClientModule = typeof SentryClient;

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

export function startErrorTrackingWhenIdle(): void {
  if ("requestIdleCallback" in window) requestIdleCallback(loadErrorTracking, { timeout: 5000 });
  else setTimeout(loadErrorTracking);
}

export function reportUnexpectedError(cause: unknown): void {
  if (!isUnexpectedError(cause)) return;

  void startErrorTracking().then((client) => client?.captureException(cause));
}

export function reportReactError(cause: unknown): void {
  console.error(cause);
  reportUnexpectedError(cause);
}
