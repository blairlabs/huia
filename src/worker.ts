import { warnMissingProxySecret } from "@/lib/server-env";
import { createWorkerHandler } from "@/lib/worker-handler";
import serverEntry from "@/server";

warnMissingProxySecret();

/** Cloudflare Worker entry. It imports `@/server` because TanStack Start's own `server-entry` leaves out Huia's log lines. */
export default createWorkerHandler(async (request) => await serverEntry.fetch(request));
