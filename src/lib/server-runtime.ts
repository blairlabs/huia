import { Effect, Layer, Logger, ManagedRuntime } from "effect";
import { convexPublicClientLayer } from "@/lib/convex-public-client";
import type { ConvexPublicClient } from "@/lib/convex-public-client";

/** Maximum number of errors from a failure's `cause` chain that a route failure log lists. */
const maxLoggedErrorCauses = 5;

/** Returns an error's safe diagnostic fields: its name, its message and Node's system error fields. */
function diagnosticErrorFields(error: Error) {
  return {
    name: error.name,
    message: error.message,
    code: "code" in error ? error.code : undefined,
    errno: "errno" in error ? error.errno : undefined,
    syscall: "syscall" in error ? error.syscall : undefined,
  };
}

/**
 * Lists each error in a failure's `cause` chain with only its safe diagnostic fields.
 *
 * `Logger.formatJson` drops a non-enumerable `cause`, which is where Node's fetch puts the network
 * error whose `code` tells a refused connection from a failed DNS lookup.
 */
function errorCauseChain(cause: unknown) {
  const chain: Array<ReturnType<typeof diagnosticErrorFields>> = [];

  for (
    let error = cause;
    error instanceof Error && chain.length < maxLoggedErrorCauses;
    error = error.cause
  ) {
    chain.push(diagnosticErrorFields(error));
  }

  return chain;
}

const serverRuntime = ManagedRuntime.make(
  Layer.merge(
    convexPublicClientLayer,
    Logger.layer([Logger.withLeveledConsole(Logger.formatJson), Logger.tracerLogger]),
  ),
);

/**
 * Runs a server route's Effect program on the shared server runtime and answers each typed
 * failure with the `Response` that `respond` builds, logging failures answered with a 5xx status to stderr.
 *
 * @returns The program's `Response`, or `respond`'s `Response` for a typed failure.
 * @throws Rejects when the program dies with a defect, leaving TanStack Start to answer with 500.
 */
export async function runServerRoute<E>(
  program: Effect.Effect<Response, E, ConvexPublicClient>,
  respond: (error: E) => Response,
): Promise<Response> {
  return await serverRuntime.runPromise(
    program.pipe(
      Effect.catch((cause) => {
        const response = respond(cause);

        if (response.status < 500) return Effect.succeed(response);

        return Effect.logError("Server route failed", cause).pipe(
          Effect.annotateLogs("errorCauses", errorCauseChain(cause)),
          Effect.as(response),
        );
      }),
    ),
  );
}
