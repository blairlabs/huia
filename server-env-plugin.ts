import { Option } from "effect";
import { definePlugin } from "nitro";
import { authProxySecret, MISSING_PROXY_SECRET, servesPublicOrigin } from "@/lib/server-env";

/** Nitro plugin that parses the server environment at boot, so an invalid `HUIA_AUTH_PROXY_SECRET` stops the server before it listens and a missing one is reported once. */
export default definePlugin(() => {
  if (Option.isNone(authProxySecret) && servesPublicOrigin()) console.warn(MISSING_PROXY_SECRET);
});
