import { ConvexError } from "convex/values";
import { env } from "@/convex/_generated/server";
import { isLocalDeployment } from "@/convex/lib/localMode";

const LOCAL_APP_URL = "http://localhost:3000";

export function findAppUrl(): string | undefined {
  const appUrl = env.APP_URL || (isLocalDeployment() ? LOCAL_APP_URL : undefined);

  return appUrl?.replace(/\/$/, "");
}

export function getAppUrl(): string {
  const appUrl = findAppUrl();

  if (!appUrl) throw new ConvexError("APP_URL is not configured");

  return appUrl;
}
