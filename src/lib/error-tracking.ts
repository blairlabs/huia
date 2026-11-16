import type * as SentryClient from "@/lib/sentry-client";
import { convexFunctionName, isUnexpectedError } from "@/lib/errors";

let sentry: Promise<typeof SentryClient | null> | undefined;

async function loadSentry(): Promise<typeof SentryClient | null> {
  const { env } = await import("@/lib/env");

  if (!env.VITE_SENTRY_DSN) return null;

  const client = await import("@/lib/sentry-client");

  client.initSentry(env.VITE_SENTRY_DSN, env.VITE_SENTRY_RELEASE);

  return client;
}

export function startErrorTracking(): Promise<typeof SentryClient | null> {
  if (import.meta.env.SSR) return Promise.resolve(null);

  sentry ??= loadSentry().catch(() => null);

  return sentry;
}

export function reportUnexpectedError(cause: unknown): void {
  if (!isUnexpectedError(cause)) return;

  const convexFunction = convexFunctionName(cause);

  void startErrorTracking().then((client) =>
    client?.captureException(
      cause,
      convexFunction === undefined
        ? undefined
        : {
            tags: { convex_function: convexFunction },
            fingerprint: ["convex-function", convexFunction],
          },
    ),
  );
}

export function reportReactError(cause: unknown): void {
  console.error(cause);
  reportUnexpectedError(cause);
}
