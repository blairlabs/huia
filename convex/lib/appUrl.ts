import { ConvexError } from "convex/values";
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

/** Returns the configured application base URL without a trailing slash, failing with `ConvexError` when `APP_URL` is missing outside local deployments. */
export function getAppUrl(): string {
  const appUrl = findAppUrl();

  if (!appUrl) throw new ConvexError("APP_URL is not configured");

  return appUrl;
}
