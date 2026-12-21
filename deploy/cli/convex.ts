import { Effect, Redacted } from "effect";
import { HttpClientRequest } from "effect/http";
import { z } from "zod";
import { ConvexActionError } from "./errors.ts";
import { fetchJson } from "./http.ts";

const actionResponseSchema = z.union([
  z.object({ status: z.literal("success") }),
  z.object({ status: z.literal("error"), errorMessage: z.string(), errorData: z.unknown() }),
]);

/**
 * Invokes a Convex action at `functionPath` on `cloudUrl` with deploy-key authorisation.
 *
 * @returns Nothing on success, `ConvexActionError` when the URL is invalid, Convex answers unexpectedly, or the action fails (`Rejected` when it returned a message for the user), or `HttpRequestError` when Convex cannot be reached or its answer is too large or a 2xx that is not JSON.
 */
export const runAdminAction = Effect.fn("runAdminAction")(function* (
  cloudUrl: string,
  deployKey: Redacted.Redacted,
  functionPath: string,
  args: Partial<Record<string, string>>,
) {
  if (!URL.canParse("/api/action", cloudUrl)) {
    return yield* new ConvexActionError({
      operation: "runAdminAction",
      reason: "InvalidUrl",
      functionPath,
      message: `CONVEX_URL is not a valid URL, so ${functionPath} cannot run. Run huia setup backend to save it again.`,
    });
  }

  const response = yield* fetchJson(
    HttpClientRequest.post(new URL("/api/action", cloudUrl)).pipe(
      HttpClientRequest.setHeader("Authorization", `Convex ${Redacted.value(deployKey)}`),
      HttpClientRequest.bodyJsonUnsafe({ path: functionPath, args, format: "json" }),
    ),
  );

  const parsed = actionResponseSchema.safeParse(response.body);

  if (!parsed.success) {
    return yield* new ConvexActionError({
      operation: "runAdminAction",
      reason: "UnexpectedResponse",
      functionPath,
      message: `Convex returned ${response.status} for ${functionPath}. Check that the backend is deployed, then try again.`,
    });
  }

  if (parsed.data.status === "success") return;

  const userMessage = z.string().safeParse(parsed.data.errorData);

  return yield* new ConvexActionError({
    operation: "runAdminAction",
    reason: userMessage.success ? "Rejected" : "Failed",
    functionPath,
    message: userMessage.success
      ? userMessage.data
      : `${parsed.data.errorMessage.replace(/\.+$/, "")}. Check the Convex logs for ${functionPath}, then run the command again.`,
  });
});
