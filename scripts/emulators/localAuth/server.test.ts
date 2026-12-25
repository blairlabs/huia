import { execFile, spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createHash, createPublicKey, verify } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { Predicate } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { LOCAL_AUTH_CLIENT_ID } from "../../../shared/local-auth.ts";

const STARTUP_TIMEOUT_MS = 15_000;
const SERVER = path.join(import.meta.dirname, "server.ts");
const FIXTURES = mkdtempSync(path.join(tmpdir(), "local-auth-"));
const children: ChildProcess[] = [];

const ACCOUNT = {
  subject: "ada",
  email: "ada@example.com",
  givenName: "Ada",
  familyName: "Lovelace",
};

const LONG_SUBJECT = "a".repeat(150);

/** One server answers every request test; only the shutdown test starts its own. */
let origin = "";

beforeAll(async () => {
  ({ origin } = await spawnServer([ACCOUNT, { ...ACCOUNT, subject: LONG_SUBJECT }]));
});

afterAll(() => {
  for (const child of children) child.kill();

  rmSync(FIXTURES, { recursive: true });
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
  const dir = mkdtempSync(path.join(FIXTURES, "case-"));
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

/** Run the server to its exit, for a failure at startup. */
function exitOf(port: number, seedPath: string, keyPath: string) {
  return new Promise<{ status: number | null; stderr: string }>((resolve) => {
    const child = execFile(
      process.execPath,
      args(port, seedPath, keyPath),
      { encoding: "utf8", timeout: STARTUP_TIMEOUT_MS, killSignal: "SIGKILL" },
      (_error, _stdout, stderr) => resolve({ status: child.exitCode, stderr }),
    );
  });
}

async function startupFailure(
  seed: string,
  keyPathFor: (dir: string) => string,
  prepare?: (keyPath: string) => void,
) {
  const { dir, seedPath } = files(seed);
  const keyPath = keyPathFor(dir);
  prepare?.(keyPath);

  return { ...(await exitOf(await freePort(), seedPath, keyPath)), seedPath, keyPath };
}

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

async function pickAccount(): Promise<URL> {
  const response = await fetch(`${origin}/authorize`, {
    method: "POST",
    body: new URLSearchParams({ ...authorizeParams, subject: ACCOUNT.subject }),
    redirect: "manual",
  });

  expect(response.status).toBe(302);

  return new URL(response.headers.get("location") ?? "");
}

function requestToken(params: Record<string, string>) {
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

const defaultKey = (dir: string) => path.join(dir, "key.pem");

describe.concurrent("local auth emulator", () => {
  it("an avatar path with invalid percent-encoding is a 400 invalid_request", async () => {
    const response = await fetch(`${origin}/avatars/%E0%A4%A`);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_request" });
  });

  it("a known avatar still renders as an SVG", async () => {
    const response = await fetch(`${origin}/avatars/ada`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/svg+xml");
  });

  it("an account with a long subject has an avatar", async () => {
    expect((await fetch(`${origin}/avatars/${LONG_SUBJECT}`)).status).toBe(200);
  });

  it("only the exact path of a route answers", async () => {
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
        ].map(async (target) => [target, (await fetch(`${origin}${target}`)).status]),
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

  it("a preflight on any path is a 204 with CORS headers", async () => {
    const response = await fetch(`${origin}/token`, { method: "OPTIONS" });

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("an unsupported method is a 405 naming the allowed ones", async () => {
    const authorize = await fetch(`${origin}/authorize`, { method: "DELETE" });
    const token = await fetch(`${origin}/token`);

    expect([authorize.status, authorize.headers.get("allow")]).toEqual([405, "GET, POST"]);
    expect([token.status, token.headers.get("allow")]).toEqual([405, "POST"]);
  });

  it("the picker carries the sign-in request to the account buttons", async () => {
    const response = await fetch(`${origin}/authorize?${new URLSearchParams(authorizeParams)}`);
    const html = await response.text();

    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(html).toContain('name="state" value="state-1"');
    expect(html).toContain('name="subject" value="ada"');
  });

  it("picking an account signs in with a token the published key verifies", async () => {
    const callback = await pickAccount();

    expect(callback.searchParams.get("state")).toBe("state-1");

    const code = callback.searchParams.get("code") ?? "";
    const tokens = await (await requestToken({ code })).json();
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

    const refreshed = await requestToken({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
    });

    expect(refreshed.status).toBe(200);
  });

  it("a code works once, and only with the verifier that started the sign-in", async () => {
    const code = (await pickAccount()).searchParams.get("code") ?? "";
    const otherCode = (await pickAccount()).searchParams.get("code") ?? "";

    expect((await requestToken({ code })).status).toBe(200);

    const reused = await requestToken({ code });
    const wrongVerifier = await requestToken({ code: otherCode, code_verifier: "wrong" });

    expect([reused.status, await reused.json()]).toMatchObject([400, { error: "invalid_grant" }]);
    expect([wrongVerifier.status, await wrongVerifier.json()]).toMatchObject([
      400,
      { error: "invalid_grant" },
    ]);
  });

  it("stops at once when asked, even with a request still open", async ({ onTestFinished }) => {
    const server = await spawnServer();
    const { hostname, port } = new URL(server.origin);

    const socket = connect(Number(port), hostname);

    onTestFinished(() => {
      socket.destroy();
    });
    socket.on("error", () => {});

    await new Promise<void>((resolve) => {
      socket.write(
        `POST /token HTTP/1.1\r\nHost: ${hostname}\r\nContent-Length: 50\r\n\r\nabc`,
        () => resolve(),
      );
    });
    await fetch(`${server.origin}/health`);

    const exited = new Promise((resolve) => {
      server.child.once("exit", () => resolve("exited"));
    });

    server.child.kill("SIGTERM");

    const deadline = new Promise((resolve) => {
      setTimeout(() => resolve("still running"), 4000);
    });

    expect(await Promise.race([exited, deadline])).toBe("exited");
  });

  it("a request target that is not a URL is a 400 invalid_request", async () => {
    const { host, hostname, port } = new URL(origin);

    const response = await new Promise<string>((resolve) => {
      let received = "";

      const socket = connect(Number(port), hostname, () => {
        socket.write(`GET // HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);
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

  it("exits 1 naming the seed when it is not valid JSON", async () => {
    const result = await startupFailure("{nope", defaultKey);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${result.seedPath} is not valid JSON`);
  });

  it("exits 1 naming the seed when it has no accounts", async () => {
    const result = await startupFailure("{}", defaultKey);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${result.seedPath} is missing its accounts`);
  });

  it("exits 1 naming the key when it is not a private key", async () => {
    const result = await startupFailure(JSON.stringify({ accounts: [] }), defaultKey, (keyPath) => {
      writeFileSync(keyPath, "not a key");
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${result.keyPath} is not a valid PKCS#8 private key`);
  });

  it("exits 1 naming the key when it cannot be written", async () => {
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

  it("exits 1 naming the address when the port is taken", async () => {
    const { seedPath, keyPath } = files(JSON.stringify({ accounts: [] }));
    const result = await exitOf(Number(new URL(origin).port), seedPath, keyPath);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`could not listen on ${origin} (EADDRINUSE)`);
  });
});
