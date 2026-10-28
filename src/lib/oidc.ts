import { z } from "zod";
import { LOCAL_AUTH_CLIENT_ID } from "@/convex/lib/localAuth";
import { env } from "./env";

export type AuthConfig = { issuer: string; clientId: string };

/**
 * Authentik in production, or the in-repo issuer `pnpm dev` starts. The browser
 * reads the local issuer only from a dev build, whatever a deployed build's
 * environment holds.
 */
export function findAuthConfig(): AuthConfig | null {
  const localIssuer = import.meta.env.DEV ? env.VITE_LOCAL_AUTH_ISSUER : undefined;

  if (localIssuer) return { issuer: localIssuer, clientId: LOCAL_AUTH_CLIENT_ID };

  if (!env.VITE_AUTHENTIK_ISSUER || !env.VITE_AUTHENTIK_CLIENT_ID) return null;

  return { issuer: env.VITE_AUTHENTIK_ISSUER, clientId: env.VITE_AUTHENTIK_CLIENT_ID };
}

const sessionSchema = z.object({
  idToken: z.string(),
  refreshToken: z.string().optional(),
  /** Unix milliseconds at which the ID token expires. */
  expiresAt: z.number(),
});

export type Session = z.infer<typeof sessionSchema>;

const pkceSchema = z.object({
  verifier: z.string(),
  state: z.string(),
  nonce: z.string(),
  redirectUri: z.string(),
});

type PkceState = z.infer<typeof pkceSchema>;

const discoverySchema = z.object({
  authorization_endpoint: z.string(),
  token_endpoint: z.string(),
});

const tokenResponseSchema = z.object({
  id_token: z.string().optional(),
  refresh_token: z.string().optional(),
  expires_in: z.number().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

type TokenResponse = z.infer<typeof tokenResponseSchema>;

/** A token-endpoint rejection that carries the OAuth error code, if any. */
class TokenError extends Error {
  readonly code: string | undefined;

  constructor(message: string, code: string | undefined) {
    super(message);
    this.name = "TokenError";
    this.code = code;
  }
}

// These mean the refresh token itself is no longer usable; signing in again is
// the only fix. Network, timeout, and 5xx failures are transient.
const PERMANENT_OAUTH_ERRORS = new Set(["invalid_grant", "invalid_client", "unauthorized_client"]);

const SESSION_KEY = "lectern.session";
const PKCE_KEY = "lectern.pkce";

/** Reads JSON written by this app, discarding anything that no longer parses. */
function readJson<T>(storage: Storage, key: string, schema: z.ZodType<T>): T | null {
  try {
    const raw = storage.getItem(key);

    if (!raw) return null;
    const parsed = schema.safeParse(JSON.parse(raw));

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function readSession(): Session | null {
  return readJson(window.localStorage, SESSION_KEY, sessionSchema);
}

export function writeSession(session: Session | null): void {
  if (session) window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else window.localStorage.removeItem(SESSION_KEY);
}

function base64url(bytes: Uint8Array): string {
  let binary = "";

  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function randomToken(bytes: number): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));

  return base64url(new Uint8Array(digest));
}

type OidcEndpoints = { authorizationEndpoint: string; tokenEndpoint: string };

// Authentik serves its authorization and token endpoints at shared paths that
// do not sit beside the per-provider issuer, so read them from the discovery
// document rather than deriving them.
let discovery: Promise<OidcEndpoints> | null = null;

function discoverEndpoints(config: AuthConfig): Promise<OidcEndpoints> {
  if (discovery) return discovery;

  const promise = fetch(`${config.issuer}.well-known/openid-configuration`).then(async (res) => {
    if (!res.ok) throw new Error(`Could not load the sign-in configuration (${res.status})`);
    const parsed = discoverySchema.safeParse(await res.json());

    if (!parsed.success) throw new Error("The sign-in configuration is missing its endpoints");

    return {
      authorizationEndpoint: parsed.data.authorization_endpoint,
      tokenEndpoint: parsed.data.token_endpoint,
    };
  });

  discovery = promise;
  promise.catch(() => {
    if (discovery === promise) discovery = null;
  });

  return promise;
}

/** Redirects the browser to the issuer's login page. */
export async function beginSignIn(config: AuthConfig, redirectUri: string): Promise<void> {
  const verifier = randomToken(48);
  const state = randomToken(16);
  const nonce = randomToken(16);
  const pending: PkceState = { verifier, state, nonce, redirectUri };
  window.sessionStorage.setItem(PKCE_KEY, JSON.stringify(pending));

  const url = new URL((await discoverEndpoints(config)).authorizationEndpoint);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid profile email offline_access");
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("code_challenge", await pkceChallenge(verifier));
  url.searchParams.set("code_challenge_method", "S256");
  window.location.assign(url.toString());
}

async function requestToken(
  config: AuthConfig,
  body: Record<string, string>,
): Promise<TokenResponse> {
  const { tokenEndpoint } = await discoverEndpoints(config);

  const response = await fetch(tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...body, client_id: config.clientId }),
  });

  const parsed = tokenResponseSchema.safeParse(await response.json());

  if (!parsed.success) throw new Error("The sign-in response was not understood");

  if (!response.ok) {
    throw new TokenError(
      parsed.data.error_description ?? parsed.data.error ?? "Sign-in failed",
      parsed.data.error,
    );
  }

  return parsed.data;
}

function sessionFromToken(token: TokenResponse): Session {
  if (!token.id_token) throw new Error("The issuer did not return an ID token");

  return {
    idToken: token.id_token,
    refreshToken: token.refresh_token,
    expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000,
  };
}

/** Exchanges the authorization code for an ID token, checking `state`. */
export async function completeSignIn(
  config: AuthConfig,
  code: string,
  state: string,
): Promise<Session> {
  const pending = readJson(window.sessionStorage, PKCE_KEY, pkceSchema);
  window.sessionStorage.removeItem(PKCE_KEY);

  if (!pending || pending.state !== state) {
    throw new Error("Sign-in state did not match. Try again.");
  }

  const token = await requestToken(config, {
    grant_type: "authorization_code",
    code,
    redirect_uri: pending.redirectUri,
    code_verifier: pending.verifier,
  });

  return sessionFromToken(token);
}

export type RefreshResult =
  | { status: "refreshed"; session: Session }
  | { status: "rejected" }
  | { status: "unavailable"; reason: "no_refresh_token" | "transient" };

/**
 * Refreshes a session. `rejected` means the refresh token is dead and the
 * person must sign in again. `unavailable` carries why: `no_refresh_token`
 * cannot ever recover once the ID token expires, while `transient` (network,
 * timeout, server error) should keep the stored session for a later attempt.
 */
export async function refreshSession(config: AuthConfig, session: Session): Promise<RefreshResult> {
  if (!session.refreshToken) return { status: "unavailable", reason: "no_refresh_token" };

  try {
    const token = await requestToken(config, {
      grant_type: "refresh_token",
      refresh_token: session.refreshToken,
    });

    const next = sessionFromToken(token);

    // Some issuers omit a new refresh token on refresh; keep the old one.
    return {
      status: "refreshed",
      session: { ...next, refreshToken: next.refreshToken ?? session.refreshToken },
    };
  } catch (err) {
    if (err instanceof TokenError && err.code && PERMANENT_OAUTH_ERRORS.has(err.code)) {
      return { status: "rejected" };
    }

    return { status: "unavailable", reason: "transient" };
  }
}
