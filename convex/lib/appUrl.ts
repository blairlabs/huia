import { ConvexError } from "convex/values";
import { env } from "@/convex/_generated/server";
import { isLocalDeployment } from "@/convex/lib/localMode";

const LOCAL_APP_URL = "http://localhost:3000";

export function appUrlFrom(configured: string | undefined): string | undefined {
  const appUrl = configured || (isLocalDeployment() ? LOCAL_APP_URL : undefined);

  return appUrl?.replace(/\/$/, "");
}

export function findAppUrl(): string | undefined {
  return appUrlFrom(env.APP_URL);
}

export function getAppUrl(): string {
  const appUrl = findAppUrl();

  if (!appUrl) throw new ConvexError("APP_URL is not configured");

  return appUrl;
}
