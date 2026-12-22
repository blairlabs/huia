import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createHash, createPublicKey, verify } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { Predicate } from "effect";
import { afterEach, expect, onTestFinished, test } from "vite-plus/test";
import { LOCAL_AUTH_CLIENT_ID } from "../../../shared/local-auth.ts";

const STARTUP_TIMEOUT_MS = 15_000;
const SERVER = path.join(import.meta.dirname, "server.ts");
const children: ChildProcess[] = [];

const ACCOUNT = {
  subject: "ada",
  email: "ada@example.com",
  givenName: "Ada",
  familyName: "Lovelace",
};

afterEach(() => {
  for (const child of children.splice(0)) child.kill();
});

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });

  return Predicate.isObject(address) && Predicate.isNumber(address.port) ? address.port : 0;
}

function files(seed: string) {
  const dir = mkdtempSync(path.join(tmpdir(), "local-auth-"));
  const seedPath = path.join(dir, "seed.json");
  writeFileSync(seedPath, seed);

  return { dir, seedPath, keyPath: path.join(dir, "key.pem") };
}

function args(port: number, seedPath: string, keyPath: string): string[] {
  return [
    SERVER,
    "--port",
    String(port),
    "--issuer",
    `http://127.0.0.1:${port}/`,
    "--seed",
    seedPath,
    "--key",
    keyPath,
  ];
}

async function spawnServer(accounts = [ACCOUNT]) {
  const { seedPath, keyPath } = files(JSON.stringify({ accounts }));
  const port = await freePort();
  const child = spawn(process.execPath, args(port, seedPath, keyPath), { stdio: "pipe" });
  children.push(child);

  await new Promise<void>((resolve, reject) => {
    setTimeout(() => reject(new Error("Local auth server did not start")), STARTUP_TIMEOUT_MS);
    child.on("exit", () => reject(new Error("Local auth server exited before listening")));
    child.stdout.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("listening")) resolve();
    });
  });

  return { child, origin: `http://127.0.0.1:${port}` };
}

async function startServer(accounts = [ACCOUNT]): Promise<string> {
  const { origin } = await spawnServer(accounts);

  return origin;
}

async function startupFailure(
  seed: string,
  keyPathFor: (dir: string) => string,
  prepare?: (keyPath: string) => void,
) {
  const { dir, seedPath } = files(seed);
  const keyPath = keyPathFor(dir);
  prepare?.(keyPath);

  const result = spawnSync(process.execPath, args(await freePort(), seedPath, keyPath), {
    encoding: "utf8",
    timeout: STARTUP_TIMEOUT_MS,
    killSignal: "SIGKILL",
  });

  return { ...result, seedPath, keyPath };
}

test("an avatar path with invalid percent-encoding is a 400 invalid_request", async () => {
  const origin = await startServer();
  const response = await fetch(`${origin}/avatars/%E0%A4%A`);

  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: "invalid_request" });
});

test("a known avatar still renders as an SVG", async () => {
  const origin = await startServer();
  const response = await fetch(`${origin}/avatars/ada`);

  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/svg+xml");
});

test("an account with a long subject has an avatar", async () => {
  const subject = "a".repeat(150);
  const origin = await startServer([{ ...ACCOUNT, subject }]);

  expect((await fetch(`${origin}/avatars/${subject}`)).status).toBe(200);
});

test("only the exact path of a route answers", async () => {
  const origin = await startServer();

  const status = async (target: string) => {
    const response = await fetch(`${origin}${target}`);

    return [target, response.status];
  };

  expect(
    await Promise.all(
      [
        "/health",
        "/health?from=dev",
        "/HEALTH",
        "/health/",
        "/health;v=1",
        "/%68ealth",
        "/avatars//ada",
        "/avatars/ada/",
        "/avatars/nobody",
        "/nope",
      ].map(status),
    ),
  ).toEqual([
    ["/health", 200],
    ["/health?from=dev", 200],
    ["/HEALTH", 404],
    ["/health/", 404],
    ["/health;v=1", 404],
    ["/%68ealth", 404],
    ["/avatars//ada", 404],
    ["/avatars/ada/", 404],
    ["/avatars/nobody", 404],
    ["/nope", 404],
  ]);
});

test("a preflight on any path is a 204 with CORS headers", async () => {
  const origin = await startServer();
  const response = await fetch(`${origin}/token`, { method: "OPTIONS" });

  expect(response.status).toBe(204);
  expect(response.headers.get("access-control-allow-origin")).toBe("*");
});

test("an unsupported method is a 405 naming the allowed ones", async () => {
  const origin = await startServer();
  const authorize = await fetch(`${origin}/authorize`, { method: "DELETE" });
  const token = await fetch(`${origin}/token`);

  expect([authorize.status, authorize.headers.get("allow")]).toEqual([405, "GET, POST"]);
  expect([token.status, token.headers.get("allow")]).toEqual([405, "POST"]);
});

const CODE_VERIFIER = "local-auth-test-code-verifier-of-43-characters";
const REDIRECT_URI = "http://localhost:3000/callback";

const authorizeParams = {
  client_id: LOCAL_AUTH_CLIENT_ID,
  response_type: "code",
  redirect_uri: REDIRECT_URI,
  code_challenge: createHash("sha256").update(CODE_VERIFIER).digest("base64url"),
  code_challenge_method: "S256",
  state: "state-1",
  nonce: "nonce-1",
};

async function pickAccount(origin: string): Promise<URL> {
  const response = await fetch(`${origin}/authorize`, {
    method: "POST",
    body: new URLSearchParams({ ...authorizeParams, subject: ACCOUNT.subject }),
    redirect: "manual",
  });

  expect(response.status).toBe(302);

  return new URL(response.headers.get("location") ?? "");
}

function requestToken(origin: string, params: Record<string, string>) {
  return fetch(`${origin}/token`, {
    method: "POST",
    body: new URLSearchParams({
      client_id: LOCAL_AUTH_CLIENT_ID,
      grant_type: "authorization_code",
      redirect_uri: REDIRECT_URI,
      code_verifier: CODE_VERIFIER,
      ...params,
    }),
  });
}

test("the picker carries the sign-in request to the account buttons", async () => {
  const origin = await startServer();
  const response = await fetch(`${origin}/authorize?${new URLSearchParams(authorizeParams)}`);
  const html = await response.text();

  expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
  expect(html).toContain('name="state" value="state-1"');
  expect(html).toContain('name="subject" value="ada"');
});

test("picking an account signs in with a token the published key verifies", async () => {
  const origin = await startServer();
  const callback = await pickAccount(origin);

  expect(callback.searchParams.get("state")).toBe("state-1");

  const code = callback.searchParams.get("code") ?? "";
  const tokens = await (await requestToken(origin, { code })).json();
  const [header = "", claims = "", signature = ""] = String(tokens.id_token).split(".");
  const { keys } = await (await fetch(`${origin}/jwks`)).json();

  expect(
    verify(
      "RSA-SHA256",
      Buffer.from(`${header}.${claims}`),
      createPublicKey({ key: keys[0], format: "jwk" }),
      Buffer.from(signature, "base64url"),
    ),
  ).toBe(true);
  expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject({
    iss: `${origin}/`,
    aud: LOCAL_AUTH_CLIENT_ID,
    sub: "ada",
    email: "ada@example.com",
    nonce: "nonce-1",
  });

  const refreshed = await requestToken(origin, {
    grant_type: "refresh_token",
    refresh_token: tokens.refresh_token,
  });

  expect(refreshed.status).toBe(200);
});

test("a code works once, and only with the verifier that started the sign-in", async () => {
  const origin = await startServer();
  const code = (await pickAccount(origin)).searchParams.get("code") ?? "";
  const otherCode = (await pickAccount(origin)).searchParams.get("code") ?? "";

  expect((await requestToken(origin, { code })).status).toBe(200);

  const reused = await requestToken(origin, { code });
  const wrongVerifier = await requestToken(origin, { code: otherCode, code_verifier: "wrong" });

  expect([reused.status, await reused.json()]).toMatchObject([400, { error: "invalid_grant" }]);
  expect([wrongVerifier.status, await wrongVerifier.json()]).toMatchObject([
    400,
    { error: "invalid_grant" },
  ]);
});

test("stops at once when asked, even with a request still open", async () => {
  const { child, origin } = await spawnServer();
  const { hostname, port } = new URL(origin);

  const socket = connect(Number(port), hostname);

  onTestFinished(() => {
    socket.destroy();
  });
  socket.on("error", () => {});

  await new Promise<void>((resolve) => {
    socket.write(`POST /token HTTP/1.1\r\nHost: ${hostname}\r\nContent-Length: 50\r\n\r\nabc`, () =>
      resolve(),
    );
  });
  await fetch(`${origin}/health`);

  const exited = new Promise((resolve) => {
    child.once("exit", () => resolve("exited"));
  });

  child.kill("SIGTERM");

  const deadline = new Promise((resolve) => {
    setTimeout(() => resolve("still running"), 4000);
  });

  expect(await Promise.race([exited, deadline])).toBe("exited");
});

test("a request target that is not a URL is a 400 invalid_request", async () => {
  const origin = new URL(await startServer());

  const response = await new Promise<string>((resolve) => {
    let received = "";

    const socket = connect(Number(origin.port), origin.hostname, () => {
      socket.write(`GET // HTTP/1.1\r\nHost: ${origin.host}\r\nConnection: close\r\n\r\n`);
    });

    socket.on("data", (chunk: Buffer) => {
      received += chunk.toString();
    });
    socket.on("close", () => resolve(received));
  });

  expect(response).toMatch(/^HTTP\/1\.1 400 /);
  expect(response).toContain('"error":"invalid_request"');
  expect(response).toContain("The request URL is invalid");
});

const defaultKey = (dir: string) => path.join(dir, "key.pem");

test("exits 1 naming the seed when it is not valid JSON", async () => {
  const result = await startupFailure("{nope", defaultKey);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`${result.seedPath} is not valid JSON`);
});

test("exits 1 naming the seed when it has no accounts", async () => {
  const result = await startupFailure("{}", defaultKey);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`${result.seedPath} is missing its accounts`);
});

test("exits 1 naming the key when it is not a private key", async () => {
  const result = await startupFailure(JSON.stringify({ accounts: [] }), defaultKey, (keyPath) => {
    writeFileSync(keyPath, "not a key");
  });

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`${result.keyPath} is not a valid PKCS#8 private key`);
});

test("exits 1 naming the key when it cannot be written", async () => {
  const result = await startupFailure(
    JSON.stringify({ accounts: [] }),
    (dir) => path.join(dir, "blocker", "key.pem"),
    (keyPath) => {
      writeFileSync(path.dirname(keyPath), "");
    },
  );

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`${result.keyPath} could not be written`);
});

test("exits 1 naming the address when the port is taken", async () => {
  const origin = await startServer();
  const { seedPath, keyPath } = files(JSON.stringify({ accounts: [] }));

  const result = spawnSync(
    process.execPath,
    args(Number(new URL(origin).port), seedPath, keyPath),
    { encoding: "utf8", timeout: STARTUP_TIMEOUT_MS, killSignal: "SIGKILL" },
  );

  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`could not listen on ${origin} (EADDRINUSE)`);
});
