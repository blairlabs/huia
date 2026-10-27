const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

// True only on a local Convex backend (`convex dev` with a local or anonymous
// deployment). Every dev-only fake, emulator, default, and seed must check this
// so none of them can activate on a cloud deployment.
//
// The backend sets CONVEX_CLOUD_URL to its own client URL. It is available in
// functions and also while the backend evaluates auth.config.ts during a push.
export function isLocalDeployment(): boolean {
  const cloudUrl = process.env.CONVEX_CLOUD_URL;
  if (!cloudUrl) return false;
  try {
    return LOOPBACK_HOSTS.has(new URL(cloudUrl).hostname);
  } catch {
    return false;
  }
}
