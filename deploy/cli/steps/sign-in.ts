/// <reference types="node" />
import { removeConvexEnv, setConvexEnv } from "../convex.ts";
import { ask, askRequired, askSecret, confirm } from "../prompt.ts";
import { requireSetting } from "../settings.ts";

const AUTHENTIK_GUIDE_URL = "https://docs.goauthentik.io/add-secure-apps/providers/oauth2/";

const AUTHENTIK_VERIFY_URL =
  "https://docs.goauthentik.io/add-secure-apps/providers/oauth2/verify-email-address";

async function checkDiscovery(issuer: string): Promise<boolean> {
  const base = issuer.endsWith("/") ? issuer : `${issuer}/`;

  if (!URL.canParse(base) || !base.startsWith("https://")) {
    console.log("Enter the full issuer URL, starting with https://");

    return false;
  }

  const url = new URL(".well-known/openid-configuration", base);

  const ok = await fetch(url, { signal: AbortSignal.timeout(10_000) }).then(
    (response) => response.ok,
    () => false,
  );

  if (!ok) console.log(`Could not load ${url}. Check the issuer URL.`);

  return ok;
}

export async function signInStep(): Promise<void> {
  const appUrl = requireSetting("HUIA_APP_URL");

  console.log(`
Admins can also sign in through your organisation's identity provider, such as Authentik,
Keycloak or Google Workspace, over OpenID Connect. Skip this to use passwords only.
You can add it later with: huia setup sign-in
`);

  if (!(await confirm("Connect an identity provider now?", false))) return;

  console.log(`
In your provider, create an OAuth2/OpenID application for Huia:

  Redirect URI   ${appUrl}/api/auth/callback/oidc
  Scopes         openid, profile, email
  Client type    Confidential (recommended) or public

Huia links a provider account to an Admin only when the provider says the email is
verified. Authentik sends email_verified as false unless you add a scope mapping for it:
${AUTHENTIK_VERIFY_URL}

Authentik's guide: ${AUTHENTIK_GUIDE_URL}
A verified email from the provider signs in to the Admin with that email. Anyone else who
signs in waits on a holding screen until an Admin grants access.
`);

  let issuer = "";

  do {
    issuer = await askRequired(
      "Issuer URL, for example https://sso.example.org/application/o/huia/",
    );
  } while (!(await checkDiscovery(issuer)));

  const clientId = await askRequired("Client ID");
  const clientSecret = await askSecret("Client secret (leave blank for a public client)");
  const name = await ask("Button label on the sign-in page", "Single sign-on");
  const deployKey = requireSetting("CONVEX_DEPLOY_KEY");

  await setConvexEnv(deployKey, "OIDC_ISSUER", issuer);
  await setConvexEnv(deployKey, "OIDC_CLIENT_ID", clientId);
  await setConvexEnv(deployKey, "OIDC_NAME", name);

  if (clientSecret) await setConvexEnv(deployKey, "OIDC_CLIENT_SECRET", clientSecret);
  else await removeConvexEnv(deployKey, "OIDC_CLIENT_SECRET");

  console.log(`The sign-in page now shows "Continue with ${name}".`);
}
