/// <reference types="node" />
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomUUID,
  sign,
} from "node:crypto";
import type { KeyObject } from "node:crypto";
import { createServer } from "node:http";
import path from "node:path";
import { NodeHttpServer } from "@effect/platform-node";
import { Console, Data, Effect, FileSystem, Layer, Result } from "effect";
import { Command, Flag } from "effect/cli";
import {
  FindMyWay,
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { shouldNeverHappen } from "../../../shared/defects.ts";
import { parseJson } from "../../../shared/json.ts";
import type { JsonValue } from "../../../shared/json.ts";
import { LOCAL_AUTH_CLIENT_ID } from "../../../shared/local-auth.ts";
import { exitWith, runCommandLine, runScript } from "../../lib/cli.ts";
import { errnoCode, failWithErrno } from "../../lib/errno.ts";
import { isRecord } from "../../lib/json.ts";
import { LOOPBACK_HOST, loopbackUrl } from "../../lib/urls.ts";

const TOKEN_TTL_SECONDS = 60 * 60;
const CODE_TTL_MS = 2 * 60 * 1000;

/** Base for parsing request targets; only the path and query of the result are used. */
const BASE_URL = "http://localhost";

type Account = {
  subject: string;
  email: string;
  givenName: string;
  familyName: string;
  picturePath?: string;
};

type AuthorizationCode = {
  subject: string;
  redirectUri: string;
  codeChallenge: string;
  nonce?: string;
  expiresAt: number;
};

class LocalAuthStartupError extends Data.TaggedError("LocalAuthStartupError")<{
  readonly operation: "loadPrivateKey" | "loadSeed";
  readonly reason: "ReadFailed" | "InvalidKey" | "WriteFailed" | "InvalidJson" | "InvalidShape";
  readonly path: string;
  readonly message: string;
  readonly cause?: unknown;
}> {}

class LocalAuthListenError extends Data.TaggedError("LocalAuthListenError")<{
  readonly operation: "listen";
  readonly reason: "ListenFailed";
  readonly origin: string;
  readonly message: string;
  readonly cause: unknown;
}> {}

class LocalAuthRequestError extends Data.TaggedError("LocalAuthRequestError")<{
  readonly operation: "requestUrl";
  readonly reason: "InvalidUrl";
  readonly message: string;
}> {}

function failWithFileError(
  failure: Pick<LocalAuthStartupError, "operation" | "path"> & {
    reason: "ReadFailed" | "WriteFailed";
  },
) {
  const verb = failure.reason === "ReadFailed" ? "read" : "written";

  return failWithErrno(
    ({ errorCode, cause }) =>
      new LocalAuthStartupError({
        ...failure,
        message: `${failure.path} could not be ${verb} (${errorCode ?? "unknown error"}). Fix its path or permissions.`,
        cause,
      }),
  );
}

/**
 * Read the signing key, or generate and save one when the file is missing.
 *
 * A path that cannot be checked counts as missing, so writing the key reports why.
 *
 * @returns The key, or `LocalAuthStartupError` when the file cannot be read or written, or holds no private key.
 */
const loadPrivateKey = Effect.fn("loadPrivateKey")(function* (keyPath: string) {
  const fs = yield* FileSystem.FileSystem;
  const target = { operation: "loadPrivateKey", path: keyPath } as const;

  const exists = yield* fs
    .exists(keyPath)
    .pipe(Effect.catchTag("PlatformError", () => Effect.succeed(false)));

  if (exists) {
    const pem = yield* fs
      .readFileString(keyPath)
      .pipe(
        Effect.catchTag("PlatformError", failWithFileError({ ...target, reason: "ReadFailed" })),
      );

    return yield* Effect.try({
      try: () => createPrivateKey(pem),
      catch: (cause) =>
        new LocalAuthStartupError({
          ...target,
          reason: "InvalidKey",
          message: `${keyPath} is not a valid PKCS#8 private key. Delete it to generate one.`,
          cause,
        }),
    });
  }

  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });

  yield* fs
    .makeDirectory(path.dirname(keyPath), { recursive: true })
    .pipe(
      Effect.andThen(fs.writeFileString(keyPath, pem, { mode: 0o600 })),
      Effect.catchTag("PlatformError", failWithFileError({ ...target, reason: "WriteFailed" })),
    );

  return privateKey;
});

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

/**
 * Read the accounts to offer from the seed file, skipping entries that are not accounts.
 *
 * @returns The accounts, or `LocalAuthStartupError` when the file cannot be read, is not JSON or has no accounts list.
 */
const loadAccounts = Effect.fn("loadAccounts")(function* (seedPath: string) {
  const fs = yield* FileSystem.FileSystem;
  const target = { operation: "loadSeed", path: seedPath } as const;

  const raw = yield* fs
    .readFileString(seedPath)
    .pipe(Effect.catchTag("PlatformError", failWithFileError({ ...target, reason: "ReadFailed" })));

  const seed = yield* Effect.fromResult(parseJson(raw)).pipe(
    Effect.catchTag("JsonParseError", (cause) =>
      Effect.fail(
        new LocalAuthStartupError({
          ...target,
          reason: "InvalidJson",
          message: `The local auth seed ${seedPath} is not valid JSON. Rerun pnpm dev to regenerate it.`,
          cause,
        }),
      ),
    ),
  );

  if (!isRecord(seed) || !Array.isArray(seed.accounts)) {
    return yield* new LocalAuthStartupError({
      ...target,
      reason: "InvalidShape",
      message: `The local auth seed ${seedPath} is missing its accounts. Rerun pnpm dev to regenerate it.`,
    });
  }

  return seed.accounts.filter(isAccount);
});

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

type Issuer = { readonly url: string; readonly origin: string; readonly privateKey: KeyObject };

function makeTokenSigner({ url, origin, privateKey }: Issuer) {
  const publicJwk = createPublicKey(privateKey).export({ format: "jwk" });
  const { kty, n, e } = publicJwk;

  if (!kty || !n || !e) shouldNeverHappen("Generated RSA public key is missing JWK parameters");

  const keyId = createHash("sha256")
    .update(JSON.stringify(publicJwk))
    .digest("base64url")
    .slice(0, 16);

  function signIdToken(account: Account, nonce?: string): string {
    const now = Math.floor(Date.now() / 1000);
    const header = { alg: "RS256", typ: "JWT", kid: keyId };

    const claims: LocalAuthClaims = {
      iss: url,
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

    const signature = sign("RSA-SHA256", Buffer.from(signingInput), privateKey).toString(
      "base64url",
    );

    return `${signingInput}.${signature}`;
  }

  return { jwk: { kty, n, e, kid: keyId, use: "sig", alg: "RS256" }, signIdToken };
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
  return Number.parseInt(createHash("sha256").update(subject).digest("hex").slice(0, 4), 16) % 360;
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

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function htmlResponse(body: string) {
  return HttpServerResponse.text(body, {
    headers: CORS_HEADERS,
    contentType: "text/html; charset=utf-8",
  });
}

function jsonResponse(status: number, body: JsonValue) {
  return HttpServerResponse.jsonUnsafe(body, { status, headers: CORS_HEADERS });
}

function errorResponse(status: number, error: string, description: string) {
  return jsonResponse(status, { error, error_description: description });
}

function methodNotAllowed(allow: string) {
  return HttpServerResponse.empty({ status: 405, headers: { Allow: allow } });
}

const readForm = Effect.fnUntraced(function* (request: HttpServerRequest.HttpServerRequest) {
  return new URLSearchParams(yield* request.text);
});

function isAllowedRedirect(uri: string): boolean {
  if (!URL.canParse(uri)) return false;
  const url = new URL(uri);

  return (
    (url.hostname === "localhost" || url.hostname === "127.0.0.1") &&
    (url.protocol === "http:" || url.protocol === "https:")
  );
}

function requestUrl(target: string): Result.Result<URL, LocalAuthRequestError> {
  if (URL.canParse(target, BASE_URL)) return Result.succeed(new URL(target, BASE_URL));

  return Result.fail(
    new LocalAuthRequestError({
      operation: "requestUrl",
      reason: "InvalidUrl",
      message: "The request URL is invalid. Send a path such as /authorize.",
    }),
  );
}

function pickerForm(accounts: readonly Account[], params: URLSearchParams): string {
  const hidden = [...params.entries()]
    .flatMap(([key, value]) =>
      key === "subject"
        ? []
        : [`<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}">`],
    )
    .join("");

  const buttons = accounts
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
    `<h1>Sign in to Huia</h1>
     <p class="muted">Local development: pick an account. No password.</p>
     <form method="post" action="/authorize">${hidden}${buttons}</form>
     <p class="note">Sign out and pick again to switch.</p>`,
  );
}

function authorizePage(accounts: readonly Account[], params: URLSearchParams) {
  if (params.get("client_id") !== LOCAL_AUTH_CLIENT_ID) {
    return errorResponse(
      400,
      "invalid_client",
      `client_id must be ${LOCAL_AUTH_CLIENT_ID}. Send that client_id and retry.`,
    );
  }

  if (params.get("response_type") !== "code") {
    return errorResponse(
      400,
      "unsupported_response_type",
      "Only response_type=code is supported. Send response_type=code and retry.",
    );
  }

  if (params.get("code_challenge_method") !== "S256" || !params.get("code_challenge")) {
    return errorResponse(
      400,
      "invalid_request",
      "PKCE with S256 is required. Send a code_challenge with code_challenge_method=S256 and retry.",
    );
  }

  if (!isAllowedRedirect(params.get("redirect_uri") ?? "")) {
    return errorResponse(
      400,
      "invalid_request",
      "redirect_uri must be a localhost or 127.0.0.1 URL. Send a local redirect_uri and retry.",
    );
  }

  return htmlResponse(pickerForm(accounts, params));
}

function verifyPkce(verifier: string, challenge: string): boolean {
  return createHash("sha256").update(verifier).digest("base64url") === challenge;
}

function makeLocalAuthRoutes(issuer: Issuer, seedAccounts: readonly Account[]) {
  const accounts = new Map(seedAccounts.map((account) => [account.subject, account]));
  const codes = new Map<string, AuthorizationCode>();
  const refreshTokens = new Map<string, string>();
  const { jwk, signIdToken } = makeTokenSigner(issuer);

  function issueCode(params: URLSearchParams) {
    const subject = params.get("subject") ?? "";
    const account = accounts.get(subject);

    if (!account)
      return errorResponse(
        400,
        "access_denied",
        "Unknown account. Go back to the sign-in page and pick an account from the list.",
      );

    const redirectUri = params.get("redirect_uri") ?? "";
    const codeChallenge = params.get("code_challenge") ?? "";

    if (!isAllowedRedirect(redirectUri) || !codeChallenge) {
      return errorResponse(
        400,
        "invalid_request",
        "redirect_uri and PKCE are required. Start sign-in from Huia instead of opening this page directly.",
      );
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

    return HttpServerResponse.redirect(target);
  }

  function issueTokens(account: Account, nonce?: string) {
    const idToken = signIdToken(account, nonce);
    const refreshToken = randomUUID();
    refreshTokens.set(refreshToken, account.subject);

    return jsonResponse(200, {
      access_token: idToken,
      token_type: "Bearer",
      expires_in: TOKEN_TTL_SECONDS,
      refresh_token: refreshToken,
      id_token: idToken,
    });
  }

  function exchangeToken(params: URLSearchParams) {
    if (params.get("client_id") !== LOCAL_AUTH_CLIENT_ID) {
      return errorResponse(
        401,
        "invalid_client",
        `client_id must be ${LOCAL_AUTH_CLIENT_ID}. Send that client_id and retry.`,
      );
    }

    const grantType = params.get("grant_type");

    if (grantType === "refresh_token") {
      const subject = refreshTokens.get(params.get("refresh_token") ?? "");
      const account = subject ? accounts.get(subject) : undefined;

      if (!account)
        return errorResponse(
          400,
          "invalid_grant",
          "Unknown refresh token. Sign in again to get a new one.",
        );

      return issueTokens(account);
    }

    if (grantType !== "authorization_code") {
      return errorResponse(400, "unsupported_grant_type", "Use authorization_code");
    }

    const code = params.get("code") ?? "";
    const stored = codes.get(code);
    codes.delete(code);

    if (!stored || stored.expiresAt < Date.now()) {
      return errorResponse(
        400,
        "invalid_grant",
        "Unknown or expired code. Sign in again to get a new code.",
      );
    }

    if (stored.redirectUri !== params.get("redirect_uri")) {
      return errorResponse(
        400,
        "invalid_grant",
        "redirect_uri does not match the one sent to /authorize. Sign in again and send the same redirect_uri to both.",
      );
    }

    if (!verifyPkce(params.get("code_verifier") ?? "", stored.codeChallenge)) {
      return errorResponse(
        400,
        "invalid_grant",
        "PKCE verification failed because code_verifier does not match code_challenge. Sign in again.",
      );
    }

    const account = accounts.get(stored.subject);

    if (!account) return errorResponse(400, "invalid_grant", "Unknown account");

    return issueTokens(account, stored.nonce);
  }

  return Layer.mergeAll(
    HttpRouter.add("*", "/health", jsonResponse(200, { ok: true })),
    HttpRouter.add(
      "*",
      "/.well-known/openid-configuration",
      jsonResponse(200, {
        issuer: issuer.url,
        authorization_endpoint: `${issuer.origin}/authorize`,
        token_endpoint: `${issuer.origin}/token`,
        jwks_uri: `${issuer.origin}/jwks`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        scopes_supported: ["openid", "profile", "email", "offline_access"],
        code_challenge_methods_supported: ["S256"],
      }),
    ),
    HttpRouter.add("*", "/jwks", jsonResponse(200, { keys: [jwk] })),
    HttpRouter.add(
      "*",
      "/authorize",
      Effect.fnUntraced(function* (request) {
        switch (request.method) {
          case "GET":
          case "HEAD":
            return authorizePage(seedAccounts, new URL(request.url, BASE_URL).searchParams);
          case "POST":
            return issueCode(yield* readForm(request));
          default:
            return methodNotAllowed("GET, POST");
        }
      }),
    ),
    HttpRouter.add(
      "*",
      "/token",
      Effect.fnUntraced(function* (request) {
        if (request.method !== "POST") return methodNotAllowed("POST");

        return exchangeToken(yield* readForm(request));
      }),
    ),
    HttpRouter.add(
      "*",
      "/avatars/:subject",
      Effect.map(HttpRouter.params, ({ subject = "" }) => {
        const account = accounts.get(subject);

        if (!account) return jsonResponse(404, { error: "not_found" });

        return HttpServerResponse.text(avatarSvg(account), {
          headers: { ...CORS_HEADERS, "Cache-Control": "public, max-age=3600" },
          contentType: "image/svg+xml",
        });
      }),
    ),
    HttpRouter.add("*", "/", htmlResponse(pickerForm(seedAccounts, new URLSearchParams()))),
  );
}

/** Answer a path no route matched. The router skips a badly encoded parameter, so an unmatched avatar path has one. */
function noRouteResponse(pathname: string) {
  return /^\/avatars\/[^/]+$/.test(pathname)
    ? errorResponse(
        400,
        "invalid_request",
        "The avatar path is not valid percent-encoding. Percent-encode the account subject and retry.",
      )
    : jsonResponse(404, { error: "not_found" });
}

function serverErrorResponse(cause: unknown) {
  return Effect.as(Console.error(cause), jsonResponse(500, { error: "server_error" }));
}

const makeLocalAuthApp = Effect.fnUntraced(function* (
  issuer: Issuer,
  accounts: readonly Account[],
) {
  const router = yield* HttpRouter.toHttpEffect(makeLocalAuthRoutes(issuer, accounts)).pipe(
    Effect.provideService(HttpRouter.RouterConfig, {
      ...FindMyWay.strictConfig,
      maxParamLength: Number.POSITIVE_INFINITY,
    }),
  );

  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;

    if (request.method === "OPTIONS") return HttpServerResponse.empty({ headers: CORS_HEADERS });

    const { pathname, search } = yield* Effect.fromResult(requestUrl(request.url));

    return yield* router.pipe(
      Effect.provideService(
        HttpServerRequest.HttpServerRequest,
        request.modify({ url: `${pathname}${search}` }),
      ),
      Effect.catchReason("HttpServerError", "RouteNotFound", () =>
        Effect.succeed(noRouteResponse(pathname)),
      ),
    );
  }).pipe(
    Effect.catchTags({
      LocalAuthRequestError: ({ message }) =>
        Effect.succeed(errorResponse(400, "invalid_request", message)),
      HttpServerError: serverErrorResponse,
    }),
    Effect.catchDefect(serverErrorResponse),
  );
});

const localAuthServer = Command.make(
  "local-auth",
  {
    port: Flag.Int("port").pipe(
      Flag.filter(
        (port) => port > 0 && port <= 65_535,
        () => "a positive integer up to 65535",
      ),
      Flag.withDescription("Loopback port to listen on."),
    ),
    issuerUrl: Flag.String("issuer").pipe(
      Flag.filter(
        (url) => url.endsWith("/"),
        () => "a URL ending with a slash, so `jwks` resolves beside it",
      ),
      Flag.withDescription("Issuer URL to put in tokens, ending with a slash."),
    ),
    seedPath: Flag.String("seed").pipe(
      Flag.withDescription("JSON file with the accounts to offer."),
    ),
    keyPath: Flag.String("key").pipe(
      Flag.withDescription("PEM signing key, generated when the file is missing."),
    ),
  },
  Effect.fn(function* ({ port, issuerUrl, seedPath, keyPath }) {
    const origin = loopbackUrl(port);
    const privateKey = yield* loadPrivateKey(keyPath);
    const accounts = yield* loadAccounts(seedPath);
    const app = yield* makeLocalAuthApp({ url: issuerUrl, origin, privateKey }, accounts);

    const server = createServer();

    yield* Effect.gen(function* () {
      yield* HttpServer.serveEffect(app);
      yield* Effect.addFinalizer(() => Effect.sync(() => server.closeAllConnections()));
      yield* Console.log(`Local auth issuer listening on ${origin} (issuer ${issuerUrl})`);

      return yield* Effect.never;
    }).pipe(
      Effect.scoped,
      Effect.provide(NodeHttpServer.layerServer(() => server, { port, host: LOOPBACK_HOST })),
      Effect.catchTag("ServeError", ({ cause }) =>
        Effect.fail(
          new LocalAuthListenError({
            operation: "listen",
            reason: "ListenFailed",
            origin,
            message: `Local auth could not listen on ${origin} (${errnoCode(cause) ?? "unknown error"}). Stop whatever is using the port and retry.`,
            cause,
          }),
        ),
      ),
    );
  }, Effect.scoped),
).pipe(Command.withDescription("Run the local OpenID Connect issuer for development sign-in."));

runScript(
  runCommandLine(localAuthServer).pipe(
    Effect.catchTags({ LocalAuthStartupError: exitWith(1), LocalAuthListenError: exitWith(1) }),
  ),
);
