import * as Data from "effect/Data";
import * as Result from "effect/Result";
import { env } from "@/convex/_generated/server";
import { isLocalDeployment } from "@/convex/lib/localMode";

const LOCAL_APP_URL = "http://localhost:3000";

/** Resolves the normalised base application URL without a trailing slash from `configured`, falling back to the local dev URL only in local deployments. */
export function appUrlFrom(configured: string | undefined): string | undefined {
  const appUrl = configured || (isLocalDeployment() ? LOCAL_APP_URL : undefined);

  return appUrl?.replace(/\/$/, "");
}

/** Returns the configured application base URL without a trailing slash, or `undefined` when `APP_URL` is unset outside local deployments. */
export function findAppUrl(): string | undefined {
  return appUrlFrom(env.APP_URL);
}

/** Failure returned when `APP_URL` is unset outside local deployments. */
export class AppUrlConfigError extends Data.TaggedError("AppUrlConfigError")<{
  readonly operation: "getAppUrl";
  readonly reason: "AppUrlMissing";
  readonly message: string;
}> {}

/**
 * Returns the configured application base URL without a trailing slash.
 *
 * @returns The base URL, or `AppUrlConfigError` when `APP_URL` is unset outside local deployments.
 */
export function getAppUrl(): Result.Result<string, AppUrlConfigError> {
  const appUrl = findAppUrl();

  if (!appUrl) {
    return Result.fail(
      new AppUrlConfigError({
        operation: "getAppUrl",
        reason: "AppUrlMissing",
        message:
          "APP_URL is not configured. Set it on the Convex deployment to the app's public URL.",
      }),
    );
  }

  return Result.succeed(appUrl);
}
