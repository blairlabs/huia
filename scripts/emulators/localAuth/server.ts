/// <reference types="node" />
/**
 * A small OpenID Connect issuer for local development. `pnpm dev` starts it
 * beside the Stripe emulator, so signing in needs no Authentik process and no
 * passwords: the login page lists the seeded accounts and you pick one.
 *
 * It speaks the same shape as Authentik: authorization code with PKCE (S256),
 * RS256 ID tokens, and a JWKS endpoint. Convex checks its tokens with the same
 * `customJwt` provider it uses for a real Authentik issuer.
 *
 * Everything is in memory except the signing key, which is generated on first
 * run under `.dev/` so tokens survive a restart. Never use this anywhere real.
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomUUID,
  sign,
  type KeyObject,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { LOCAL_AUTH_CLIENT_ID } from "../../../convex/lib/localAuth.ts";
import { isRecord, parseJson, type JsonValue } from "../../lib/json.ts";

const TOKEN_TTL_SECONDS = 60 * 60;
const CODE_TTL_MS = 2 * 60 * 1000;

type Account = {
  subject: string;
  email: string;
  givenName: string;
  familyName: string;
  picturePath?: string;
};

type Seed = { accounts: Account[] };

type AuthorizationCode = {
  subject: string;
  redirectUri: string;
  codeChallenge: string;
  nonce?: string;
  expiresAt: number;
};

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);

  return index === -1 ? undefined : process.argv[index + 1];
}

function usage(message: string): never {
  console.error(message);
  console.error("Usage: server.ts --port <port> --issuer <url> --seed <file> --key <file>");
  process.exit(1);
}

function requireArg(name: string): string {
  const value = arg(name);

  if (!value) usage(`Missing --${name}`);

  return value;
}

const port = Number(arg("port"));

if (!Number.isInteger(port) || port <= 0) usage("--port must be a positive integer");

const issuer = requireArg("issuer");
const seedPath = requireArg("seed");
const keyPath = requireArg("key");

if (!issuer.endsWith("/")) {
  usage("--issuer must end with a slash so `jwks` resolves beside it.");
}

const origin = `http://127.0.0.1:${port}`;

function loadPrivateKey(): KeyObject {
  if (existsSync(keyPath)) {
    return createPrivateKey(readFileSync(keyPath, "utf8"));
  }

  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  mkdirSync(path.dirname(keyPath), { recursive: true });
  writeFileSync(keyPath, pem, { mode: 0o600 });

  return privateKey;
}

const privateKey = loadPrivateKey();
const publicJwk = createPublicKey(privateKey).export({ format: "jwk" });

const keyId = createHash("sha256")
  .update(JSON.stringify(publicJwk))
  .digest("base64url")
  .slice(0, 16);

function isAccount(value: unknown): value is Account {
  if (!isRecord(value)) return false;

  return (
    typeof value.subject === "string" &&
    typeof value.email === "string" &&
    typeof value.givenName === "string" &&
    typeof value.familyName === "string" &&
    (value.picturePath === undefined || typeof value.picturePath === "string")
  );
}

const parsedSeed = parseJson(readFileSync(seedPath, "utf8"));

if (!isRecord(parsedSeed) || !Array.isArray(parsedSeed.accounts)) {
  throw new Error("Local auth seed is missing its accounts");
}

const seed: Seed = { accounts: parsedSeed.accounts.filter(isAccount) };
const accounts = new Map(seed.accounts.map((account) => [account.subject, account]));
const codes = new Map<string, AuthorizationCode>();
const refreshTokens = new Map<string, string>();

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

type LocalAuthClaims = {
  iss: string;
  sub: string;
  aud: string;
  iat: number;
  exp: number;
  email: string;
  email_verified: boolean;
  given_name: string;
  family_name: string;
  name: string;
  picture?: string;
  nonce?: string;
};

function signIdToken(account: Account, nonce?: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT", kid: keyId };

  const claims: LocalAuthClaims = {
    iss: issuer,
    sub: account.subject,
    aud: LOCAL_AUTH_CLIENT_ID,
    iat: now,
    exp: now + TOKEN_TTL_SECONDS,
    email: account.email,
    email_verified: true,
    given_name: account.givenName,
    family_name: account.familyName,
    name: [account.givenName, account.familyName].filter(Boolean).join(" "),
  };

  if (account.picturePath) claims.picture = `${origin}${account.picturePath}`;

  if (nonce) claims.nonce = nonce;

  const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const signature = sign("RSA-SHA256", Buffer.from(signingInput), privateKey).toString("base64url");

  return `${signingInput}.${signature}`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function initials(account: Account): string {
  return `${account.givenName[0] ?? ""}${account.familyName[0] ?? ""}`.toUpperCase() || "?";
}

function hue(subject: string): number {
  return parseInt(createHash("sha256").update(subject).digest("hex").slice(0, 4), 16) % 360;
}

function avatarSvg(account: Account): string {
  const h = hue(account.subject);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="hsl(${h} 65% 42%)"/>
    <stop offset="1" stop-color="hsl(${(h + 40) % 360} 65% 28%)"/>
  </linearGradient></defs>
  <rect width="96" height="96" rx="48" fill="url(#g)"/>
  <text x="48" y="58" text-anchor="middle" font-family="sans-serif" font-size="36"
    font-weight="600" fill="#fff">${escapeHtml(initials(account))}</text>
</svg>`;
}

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center;
    background: #f4f4f5; color: #18181b;
    font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
  @media (prefers-color-scheme: dark) {
    body { background: #18181b; color: #fafafa; }
    .card { background: #27272a !important; border-color: #3f3f46 !important; }
    .account { border-color: #3f3f46 !important; }
    .account:hover { background: #3f3f46 !important; }
    .muted { color: #a1a1aa !important; }
  }
  .card { width: 22rem; padding: 1.5rem; border: 1px solid #e4e4e7; border-radius: 1rem;
    background: #fff; }
  h1 { font-size: 1.125rem; margin: 0 0 .25rem; }
  .muted { color: #71717a; font-size: .875rem; margin: 0 0 1rem; }
  .account { display: flex; align-items: center; gap: .75rem; width: 100%; padding: .625rem;
    margin-bottom: .5rem; border: 1px solid #e4e4e7; border-radius: .75rem; background: none;
    color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .account:hover { background: #f4f4f5; }
  .account img { width: 2.25rem; height: 2.25rem; border-radius: 9999px; }
  .name { font-weight: 500; font-size: .875rem; }
  .email { color: #71717a; font-size: .75rem; }
  .note { color: #71717a; font-size: .75rem; margin: 1rem 0 0; }
</style>
</head>
<body><div class="card">${body}</div></body>
</html>`;
}

// The app is a different origin from the issuer, so the browser needs CORS on
// the discovery document and the token exchange.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function sendHtml(res: ServerResponse, status: number, body: string) {
  res.writeHead(status, { ...CORS_HEADERS, "Content-Type": "text/html; charset=utf-8" });
  res.end(body);
}

function sendJson(res: ServerResponse, status: number, body: JsonValue) {
  res.writeHead(status, { ...CORS_HEADERS, "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function sendError(res: ServerResponse, status: number, error: string, description: string) {
  sendJson(res, status, { error, error_description: description });
}

async function readBody(req: IncomingMessage): Promise<URLSearchParams> {
  const chunks: Buffer[] = [];

  for await (const chunk of req) chunks.push(Buffer.from(chunk));

  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

/** Only the app on this machine may be a redirect target. */
function isAllowedRedirect(uri: string): boolean {
  try {
    const url = new URL(uri);

    return (
      (url.hostname === "localhost" || url.hostname === "127.0.0.1") &&
      (url.protocol === "http:" || url.protocol === "https:")
    );
  } catch {
    return false;
  }
}

function pickerForm(params: URLSearchParams): string {
  const hidden = [...params.entries()]
    .flatMap(([key, value]) =>
      key === "subject"
        ? []
        : [`<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}">`],
    )
    .join("");

  const buttons = seed.accounts
    .map(
      (
        account,
      ) => `<button class="account" type="submit" name="subject" value="${escapeHtml(account.subject)}">
        <img src="${escapeHtml(account.picturePath ?? `/avatars/${encodeURIComponent(account.subject)}`)}" alt="">
        <span><span class="name">${escapeHtml(
          [account.givenName, account.familyName].filter(Boolean).join(" "),
        )}</span><br><span class="email">${escapeHtml(account.email)}</span></span>
      </button>`,
    )
    .join("");

  return page(
    "Sign in",
    `<h1>Sign in to Lectern</h1>
     <p class="muted">Local development: pick an account. No password.</p>
     <form method="post" action="/authorize">${hidden}${buttons}</form>
     <p class="note">Sign out and pick again to switch.</p>`,
  );
}

async function handleAuthorize(req: IncomingMessage, res: ServerResponse) {
  if (req.method === "GET") {
    const url = new URL(req.url ?? "/", origin);
    const params = url.searchParams;

    if (params.get("client_id") !== LOCAL_AUTH_CLIENT_ID) {
      return sendError(res, 400, "invalid_client", `client_id must be ${LOCAL_AUTH_CLIENT_ID}`);
    }

    if (params.get("response_type") !== "code") {
      return sendError(res, 400, "unsupported_response_type", "Only response_type=code");
    }

    if (params.get("code_challenge_method") !== "S256" || !params.get("code_challenge")) {
      return sendError(res, 400, "invalid_request", "PKCE with S256 is required");
    }

    if (!isAllowedRedirect(params.get("redirect_uri") ?? "")) {
      return sendError(res, 400, "invalid_request", "redirect_uri must be a local URL");
    }

    return sendHtml(res, 200, pickerForm(params));
  }

  if (req.method !== "POST") {
    res.writeHead(405, { Allow: "GET, POST" });

    return res.end();
  }

  const params = await readBody(req);
  const subject = params.get("subject") ?? "";
  const account = accounts.get(subject);

  if (!account) return sendError(res, 400, "access_denied", "Unknown account");

  const redirectUri = params.get("redirect_uri") ?? "";
  const codeChallenge = params.get("code_challenge") ?? "";

  if (!isAllowedRedirect(redirectUri) || !codeChallenge) {
    return sendError(res, 400, "invalid_request", "redirect_uri and PKCE are required");
  }

  const code = randomUUID();
  codes.set(code, {
    subject,
    redirectUri,
    codeChallenge,
    nonce: params.get("nonce") ?? undefined,
    expiresAt: Date.now() + CODE_TTL_MS,
  });

  const target = new URL(redirectUri);
  target.searchParams.set("code", code);
  const state = params.get("state");

  if (state) target.searchParams.set("state", state);
  res.writeHead(302, { Location: target.toString() });
  res.end();
}

function verifyPkce(verifier: string, challenge: string): boolean {
  return createHash("sha256").update(verifier).digest("base64url") === challenge;
}

async function handleToken(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "POST") {
    res.writeHead(405, { Allow: "POST" });

    return res.end();
  }

  const params = await readBody(req);

  if (params.get("client_id") !== LOCAL_AUTH_CLIENT_ID) {
    return sendError(res, 401, "invalid_client", `client_id must be ${LOCAL_AUTH_CLIENT_ID}`);
  }

  const grantType = params.get("grant_type");

  if (grantType === "refresh_token") {
    const subject = refreshTokens.get(params.get("refresh_token") ?? "");
    const account = subject ? accounts.get(subject) : undefined;

    if (!account) return sendError(res, 400, "invalid_grant", "Unknown refresh token");

    return issueTokens(res, account);
  }

  if (grantType !== "authorization_code") {
    return sendError(res, 400, "unsupported_grant_type", "Use authorization_code");
  }

  const code = params.get("code") ?? "";
  const stored = codes.get(code);
  codes.delete(code);

  if (!stored || stored.expiresAt < Date.now()) {
    return sendError(res, 400, "invalid_grant", "Unknown or expired code");
  }

  if (stored.redirectUri !== params.get("redirect_uri")) {
    return sendError(res, 400, "invalid_grant", "redirect_uri does not match");
  }

  if (!verifyPkce(params.get("code_verifier") ?? "", stored.codeChallenge)) {
    return sendError(res, 400, "invalid_grant", "PKCE verification failed");
  }

  const account = accounts.get(stored.subject);

  if (!account) return sendError(res, 400, "invalid_grant", "Unknown account");

  return issueTokens(res, account, stored.nonce);
}

function issueTokens(res: ServerResponse, account: Account, nonce?: string) {
  const idToken = signIdToken(account, nonce);
  const refreshToken = randomUUID();
  refreshTokens.set(refreshToken, account.subject);
  sendJson(res, 200, {
    access_token: idToken,
    token_type: "Bearer",
    expires_in: TOKEN_TTL_SECONDS,
    refresh_token: refreshToken,
    id_token: idToken,
  });
}

const server = createServer((req, res) => {
  void (async () => {
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, CORS_HEADERS);

        return res.end();
      }

      const url = new URL(req.url ?? "/", origin);

      if (url.pathname === "/health") return sendJson(res, 200, { ok: true });

      if (url.pathname === "/.well-known/openid-configuration") {
        return sendJson(res, 200, {
          issuer,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          jwks_uri: `${origin}/jwks`,
          response_types_supported: ["code"],
          subject_types_supported: ["public"],
          id_token_signing_alg_values_supported: ["RS256"],
          scopes_supported: ["openid", "profile", "email", "offline_access"],
          code_challenge_methods_supported: ["S256"],
        });
      }

      if (url.pathname === "/jwks") {
        return sendJson(res, 200, {
          keys: [{ ...publicJwk, kid: keyId, use: "sig", alg: "RS256" }],
        });
      }

      if (url.pathname === "/authorize") return await handleAuthorize(req, res);

      if (url.pathname === "/token") return await handleToken(req, res);

      const avatarMatch = /^\/avatars\/([^/]+)$/.exec(url.pathname);

      if (avatarMatch) {
        const account = accounts.get(decodeURIComponent(avatarMatch[1]));

        if (!account) return sendJson(res, 404, { error: "not_found" });
        res.writeHead(200, {
          ...CORS_HEADERS,
          "Content-Type": "image/svg+xml",
          "Cache-Control": "public, max-age=3600",
        });

        return res.end(avatarSvg(account));
      }

      if (url.pathname === "/") return sendHtml(res, 200, pickerForm(new URLSearchParams()));
      sendJson(res, 404, { error: "not_found" });
    } catch (err) {
      console.error(err);
      sendJson(res, 500, { error: "server_error" });
    }
  })();
});

server.listen(port, "127.0.0.1", () =>
  console.log(`Local auth issuer listening on ${origin} (issuer ${issuer})`),
);
