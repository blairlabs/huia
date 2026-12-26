import { Data, Effect } from "effect";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import { TOTP_STEP_MS, TOTP_TOLERANCE_STEPS } from "@/shared/totp-rotation";
import type { StreamedRollingQr } from "@/features/tickets/use-page-rolling-qr";
import { quietConvexHttpClient } from "@/lib/server-convex-client";
import { serverErrorFields, writeServerLog } from "@/lib/server-log";

/** Longest a Ticket page's answer stays open for its first Rolling QR code. */
const PAGE_QR_DEADLINE = "2 seconds";

/** Failure when Convex gives a Ticket page being rendered no Rolling QR code: `Refused` for a Ticket that may not have one, such as a suspended Ticket, and `Unavailable` for any other failed request. */
class PageRollingQrError extends Data.TaggedError("PageRollingQrError")<{
  readonly operation: "startPageRollingQr";
  readonly reason: "Refused" | "Unavailable";
  readonly message: string;
  readonly cause: unknown;
}> {}

function pageRollingQrError(cause: unknown): PageRollingQrError {
  const operation = "startPageRollingQr";

  if (cause instanceof ConvexError) {
    return new PageRollingQrError({
      operation,
      reason: "Refused",
      message:
        "Convex refused a Rolling QR code because the Ticket is suspended, void or missing. Check the Ticket's status.",
      cause,
    });
  }

  return new PageRollingQrError({
    operation,
    reason: "Unavailable",
    message:
      "Convex did not issue a Rolling QR code because the request failed. Check that the deployment is running, and its logs.",
    cause,
  });
}

function logMissingQr(cause: unknown): undefined {
  writeServerLog("warn", "Ticket page rendered without a Rolling QR code", {
    ...serverErrorFields(cause),
    route: "/t/$token",
    operation: "startPageRollingQr",
  });
}

/**
 * Starts issuing the first Rolling QR code of a Ticket page being rendered, for the page to stream
 * to the browser, so the code shows before the page's JavaScript has loaded and connected to Convex.
 *
 * @returns A promise that never rejects for a failed request: the code, or `undefined` when the
 * Ticket has none to show, Convex refuses, or no answer comes within two seconds. The browser then
 * issues the code itself. A missing code is logged unless Convex refused or the Ticket is already
 * checked in.
 */
export async function startPageRollingQr(
  accessToken: string,
): Promise<StreamedRollingQr | undefined> {
  return await Effect.runPromise(
    Effect.tryPromise({
      try: async () =>
        await quietConvexHttpClient().action(api.ticketActions.issueRollingQrPayload, {
          accessToken,
        }),
      catch: pageRollingQrError,
    }).pipe(
      Effect.timeout(PAGE_QR_DEADLINE),
      Effect.map(({ payload, expiresAt, serverTime }) =>
        payload === null || expiresAt === null
          ? undefined
          : {
              payload,
              scannableForMs: expiresAt - serverTime + TOTP_TOLERANCE_STEPS * TOTP_STEP_MS,
            },
      ),
      Effect.catchTags({
        PageRollingQrError: (error) =>
          Effect.sync(() => (error.reason === "Refused" ? undefined : logMissingQr(error))),
        TimeoutError: (error) => Effect.sync(() => logMissingQr(error)),
      }),
    ),
  );
}
