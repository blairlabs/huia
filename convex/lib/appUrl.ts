import { ConvexError } from "convex/values";
import { env } from "../_generated/server";
import { isLocalDeployment } from "./localMode";

// `pnpm dev` sets APP_URL on the local backend to the port it picked; this
// default only covers a local backend started some other way.
const LOCAL_APP_URL = "http://localhost:3000";

/** The app's origin without a trailing slash, if known. */
export function findAppUrl(): string | undefined {
  const appUrl = env.APP_URL || (isLocalDeployment() ? LOCAL_APP_URL : undefined);

  return appUrl?.replace(/\/$/, "");
}

export function getAppUrl(): string {
  const appUrl = findAppUrl();

  if (!appUrl) throw new ConvexError("APP_URL is not configured");

  return appUrl;
}
