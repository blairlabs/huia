import { Result } from "effect";
import { z } from "zod";
import { ConvexActionError } from "./errors.ts";
import type { HttpRequestError } from "./errors.ts";
import { fetchJson } from "./http.ts";
import { liftAsyncResult } from "./lift.ts";

const actionResponseSchema = z.union([
  z.object({ status: z.literal("success") }),
  z.object({ status: z.literal("error"), errorMessage: z.string(), errorData: z.unknown() }),
]);

async function runAdminActionResult(
  cloudUrl: string,
  deployKey: string,
  functionPath: string,
  args: Partial<Record<string, string>>,
): Promise<Result.Result<void, ConvexActionError | HttpRequestError>> {
  if (!URL.canParse("/api/action", cloudUrl)) {
    return Result.fail(
      new ConvexActionError({
        operation: "runAdminAction",
        reason: "InvalidUrl",
        functionPath,
        message: `CONVEX_URL is not a valid URL, so ${functionPath} cannot run. Run huia setup backend to save it again.`,
      }),
    );
  }

  const response = await fetchJson(new URL("/api/action", cloudUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Convex ${deployKey}` },
    body: JSON.stringify({ path: functionPath, args, format: "json" }),
  });

  if (Result.isFailure(response)) return Result.fail(response.failure);

  const parsed = actionResponseSchema.safeParse(response.success.body);

  if (!parsed.success) {
    return Result.fail(
      new ConvexActionError({
        operation: "runAdminAction",
        reason: "UnexpectedResponse",
        functionPath,
        message: `Convex returned ${response.success.status} for ${functionPath}. Check that the backend is deployed, then try again.`,
      }),
    );
  }

  if (parsed.data.status === "success") return Result.void;

  const userMessage = z.string().safeParse(parsed.data.errorData);

  return Result.fail(
    new ConvexActionError({
      operation: "runAdminAction",
      reason: userMessage.success ? "Rejected" : "Failed",
      functionPath,
      message: userMessage.success
        ? userMessage.data
        : `${parsed.data.errorMessage.replace(/\.+$/, "")}. Check the Convex logs for ${functionPath}, then run the command again.`,
    }),
  );
}

/**
 * Invokes a Convex action at `functionPath` on `cloudUrl` with deploy-key authorisation.
 *
 * @returns Nothing on success, `ConvexActionError` when the URL is invalid, Convex answers unexpectedly, or the action fails (`Rejected` when it returned a message for the user), or `HttpRequestError` when Convex cannot be reached.
 */
export const runAdminAction = liftAsyncResult(runAdminActionResult);
