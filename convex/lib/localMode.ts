import { ConvexError } from "convex/values";
import { env } from "@/convex/_generated/server";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** Returns `true` when `CONVEX_CLOUD_URL` parses to a loopback hostname (`127.0.0.1`, `localhost`, or `[::1]`). */
export function isLocalDeployment(): boolean {
  const cloudUrl = env.CONVEX_CLOUD_URL;

  if (!cloudUrl) return false;

  try {
    return LOOPBACK_HOSTS.has(new URL(cloudUrl).hostname);
  } catch {
    return false;
  }
}

/** Ensures the current backend is a local deployment, failing with `message` otherwise. */
export function assertLocalDeployment(message: string): void {
  if (!isLocalDeployment()) throw new ConvexError(message);
}
