import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Convex from "@alchemy.run/convex";
import * as Alchemy from "alchemy";
import { Effect, Layer } from "effect";
import { authSecretsProviderLayer } from "./deploy/auth-secrets.ts";
import { huiaStack } from "./deploy/huia-stack.ts";
import { signingKeysProviderLayer } from "./deploy/signing-keys.ts";

/**
 * Deploys Huia with `pnpm alchemy deploy --stage <name>`. All stages share the account's default
 * Alchemy state store, `alchemy-state-store`, with any other Alchemy projects there. No stage's
 * Worker can have that name.
 *
 * Every setting is optional, and comes from the environment or `.env`: `HUIA_DOMAIN` (the site's own
 * hostname), the email, single sign-on and Stripe settings that become Convex variables,
 * `VITE_SENTRY_DSN`, `HUIA_OTLP_TRACES_URL`, `BETTER_AUTH_SECRET` and `AUTH_PROXY_SECRET` (to
 * restore a site's own), and `HUIA_DISPOSABLE_STAGE` (a stage that may be destroyed).
 * `docs/self-hosting.md` describes each.
 *
 * Alchemy accepts only `ConfigError` from a stack, so a refused setting dies here, and Alchemy prints
 * its message.
 */
export default Alchemy.Stack(
  "Huia",
  {
    providers: Layer.mergeAll(authSecretsProviderLayer, signingKeysProviderLayer).pipe(
      Layer.provideMerge(Layer.merge(Cloudflare.providers(), Convex.providers())),
    ),
    state: Cloudflare.state(),
  },
  huiaStack.pipe(Effect.catchTag("SiteSettingsError", Effect.die)),
);
