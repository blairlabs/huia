import { inspect } from "node:util";
import { Option, Result } from "effect";
import { afterAll, afterEach, expect, test, vi } from "vite-plus/test";
import { serverLogLines } from "@/lib/server-log-test-helper";
import { itemAt } from "@/shared/item-at-test-helper";

const APP_URL = "http://localhost:3000";
const CONVEX_SITE_URL = "https://happy-animal-123.convex.site";

vi.stubEnv("VITE_APP_URL", APP_URL);

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

/** Loads `auth-server` and the env modules it reads under the env above, not the copies an earlier test file in this worker loaded. */
vi.resetModules();

const { proxyAuthRequest, proxyVerificationCodeRequest, requireConvexSiteUrl, ServerConfigError } =
  await import("@/lib/auth-server");

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Leaves no module loaded under this file's env, or failed on its bad proxy secret, for the next test file in this worker. */
afterAll(() => {
  vi.resetModules();
});

function codeRequest(body: BodyInit) {
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers: { origin: APP_URL, "content-type": "application/json" },
    body,
    duplex: "half",
  };

  return {
    request: new Request(`${APP_URL}/api/verification-code`, init),
    route: "/api/verification-code",
  };
}

function unreachableConvex() {
  const upstream = vi.fn<typeof fetch>(
    async () => await Promise.reject(new TypeError("fetch failed")),
  );

  vi.stubGlobal("fetch", upstream);

  return upstream;
}

function configFailure() {
  return Option.getOrThrow(Result.getFailure(requireConvexSiteUrl()));
}

test("a Convex site URL that is unset, not http, or the .convex.cloud URL is a config failure", () => {
  vi.stubEnv("VITE_CONVEX_SITE_URL", "");

  expect(configFailure()).toBeInstanceOf(ServerConfigError);
  expect(configFailure()).toMatchObject({ reason: "Missing", variable: "VITE_CONVEX_SITE_URL" });

  for (const invalid of ["https://happy-animal-123.convex.cloud", "mailto:ops@example.org"]) {
    vi.stubEnv("VITE_CONVEX_SITE_URL", invalid);

    expect(configFailure()).toMatchObject({ reason: "InvalidUrl" });
  }

  vi.stubEnv("VITE_CONVEX_SITE_URL", CONVEX_SITE_URL);

  expect(requireConvexSiteUrl()).toStrictEqual(Result.succeed(CONVEX_SITE_URL));
});

test("a Verification code request is forwarded to the Convex site", async () => {
  vi.stubEnv("VITE_CONVEX_SITE_URL", CONVEX_SITE_URL);

  const upstream = vi.fn<typeof fetch>(() =>
    Promise.resolve(Response.json({ email: "ana@example.com", verificationRequest: "token" })),
  );

  vi.stubGlobal("fetch", upstream);

  const response = await proxyVerificationCodeRequest(codeRequest("{}"), "203.0.113.30");

  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toStrictEqual({
    email: "ana@example.com",
    verificationRequest: "token",
  });
  expect(upstream.mock.calls[0]?.[0]).toMatchObject({
    url: `${CONVEX_SITE_URL}/api/verification-code`,
  });
});

test("an oversized Verification code request is refused as too large", async () => {
  const response = await proxyVerificationCodeRequest(codeRequest("x".repeat(17 * 1024)), "");

  expect(response.status).toBe(413);
});

test("a Verification code request whose body stream fails is refused as unreadable", async () => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.error(new TypeError("client went away"));
    },
  });

  const response = await proxyVerificationCodeRequest(codeRequest(body), "");

  expect(response.status).toBe(400);
  await expect(response.json()).resolves.toStrictEqual({
    message: "Verification code request could not be read. Try again.",
  });
});

test("Verification codes are unavailable while the Convex site URL is unset", async () => {
  vi.stubEnv("VITE_CONVEX_SITE_URL", "");

  const response = await proxyVerificationCodeRequest(codeRequest("{}"), "");

  expect(response.status).toBe(503);
  await expect(response.json()).resolves.toStrictEqual({
    message: "Verification codes aren't available right now. Try again later.",
  });
});

test("Verification codes are unavailable while Convex cannot be reached", async () => {
  vi.stubEnv("VITE_CONVEX_SITE_URL", CONVEX_SITE_URL);
  const upstream = unreachableConvex();

  const response = await proxyVerificationCodeRequest(codeRequest("{}"), "");

  expect(upstream).toHaveBeenCalledOnce();
  expect(response.status).toBe(503);
  await expect(response.json()).resolves.toStrictEqual({
    message: "Verification codes aren't available right now. Try again later.",
  });
});

test("sign-in is unavailable while Convex cannot be reached, and the log names the route and not the path", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("VITE_CONVEX_SITE_URL", CONVEX_SITE_URL);
  const upstream = unreachableConvex();

  const response = await proxyAuthRequest(
    { request: new Request(`${APP_URL}/api/auth/reset-password/s3cret`), route: "/api/auth/$" },
    undefined,
  );

  expect(upstream).toHaveBeenCalledOnce();
  expect(response.status).toBe(503);
  await expect(response.json()).resolves.toStrictEqual({
    message: "Sign-in isn't available right now. Try again later.",
  });
  expect(serverLogLines(logged)).toEqual([
    expect.objectContaining({
      message: "Server route failed",
      route: "/api/auth/$",
      method: "GET",
      status: 503,
      errorTag: "AuthProxyError",
    }),
  ]);
  expect(JSON.stringify(serverLogLines(logged))).not.toContain("s3cret");
});

test("a verification code request that Convex refuses for its proxy secret is one log line that says what to set", async () => {
  vi.stubEnv("VITE_CONVEX_SITE_URL", CONVEX_SITE_URL);
  const refusal = { message: "Request verification codes through the app" };

  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(() => Promise.resolve(Response.json(refusal, { status: 403 }))),
  );
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});

  const response = await proxyVerificationCodeRequest(codeRequest("{}"), "");

  expect(response.status).toBe(403);
  await expect(response.json()).resolves.toEqual(refusal);
  expect(serverLogLines(logged)).toEqual([
    {
      level: "error",
      severity: "ERROR",
      message: expect.stringContaining("Set HUIA_AUTH_PROXY_SECRET"),
      route: "/api/verification-code",
      method: "POST",
      status: 403,
    },
  ]);
});

test("a 5xx from Convex is passed on unchanged and is one log line with its Request ID and not its body", async () => {
  vi.stubEnv("VITE_CONVEX_SITE_URL", CONVEX_SITE_URL);
  const failure = { code: "[Request ID: 18f348237fbd6def] Server Error", trace: "s3cret" };

  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(() => Promise.resolve(Response.json(failure, { status: 500 }))),
  );
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});

  const response = await proxyVerificationCodeRequest(codeRequest("{}"), "");

  expect(response.status).toBe(500);
  await expect(response.json()).resolves.toEqual(failure);
  await vi.waitFor(() => expect(logged).toHaveBeenCalled());
  expect(serverLogLines(logged)).toEqual([
    {
      level: "error",
      severity: "ERROR",
      message: "Convex answered with a server error",
      route: "/api/verification-code",
      method: "POST",
      status: 500,
      operation: "proxyVerificationCodeRequest",
      convexRequestId: "18f348237fbd6def",
    },
  ]);
});

test("a 5xx from Convex that is too long or never ends is logged without its Request ID, and stops being read with the answer", async () => {
  vi.stubEnv("VITE_CONVEX_SITE_URL", CONVEX_SITE_URL);
  const deadlineTimer = vi.spyOn(AbortSignal, "timeout");

  for (const { chunks, deadlinePasses } of [
    { chunks: 3, deadlinePasses: false },
    { chunks: 1, deadlinePasses: true },
  ]) {
    const deadline = new AbortController();
    deadlineTimer.mockClear().mockReturnValue(deadline.signal);
    const stopped = vi.fn<() => void>();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let sent = 0; sent < chunks; sent += 1) controller.enqueue(new Uint8Array(40 * 1024));
      },
      cancel: stopped,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(() => Promise.resolve(new Response(body, { status: 500 }))),
    );

    const response = await proxyVerificationCodeRequest(codeRequest("{}"), "");

    await vi.waitFor(() => expect(deadlineTimer).toHaveBeenCalledOnce());
    expect(itemAt(itemAt(deadlineTimer.mock.calls, 0), 0)).toBeLessThanOrEqual(5000);

    if (deadlinePasses) deadline.abort(new DOMException("The deadline passed", "TimeoutError"));
    await vi.waitFor(() => expect(logged).toHaveBeenCalledOnce());
    expect(serverLogLines(logged)[0]).not.toHaveProperty("convexRequestId");

    await response.body?.cancel();
    expect(stopped).toHaveBeenCalledOnce();
    logged.mockRestore();
  }
});

test("a proxy secret that cannot name a header fails the server load without printing the secret", async () => {
  const secret = "leaked secret/7f3a";
  vi.stubEnv("VITE_APP_URL", APP_URL);
  vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");
  vi.stubEnv("HUIA_AUTH_PROXY_SECRET", secret);
  vi.resetModules();
  const logs = ["log", "info", "warn", "error"] as const;
  const logged = logs.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));

  const [failure] = await Promise.allSettled([import("@/lib/auth-server")]);

  const printed = inspect(
    logged.map((spy) => spy.mock.calls),
    { depth: null },
  );

  for (const spy of logged) spy.mockRestore();

  expect(failure).toMatchObject({
    status: "rejected",
    reason: { message: expect.stringContaining("HUIA_AUTH_PROXY_SECRET") },
  });
  expect(failure).not.toHaveProperty("reason.cause");
  expect(failure?.status === "rejected" && inspect(failure.reason)).not.toContain(secret);
  expect(printed).not.toContain(secret);
});
