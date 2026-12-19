import { inspect } from "node:util";
import { Option, Result } from "effect";
import { afterEach, expect, test, vi } from "vite-plus/test";

const APP_URL = "http://localhost:3000";
const CONVEX_SITE_URL = "https://happy-animal-123.convex.site";

vi.stubEnv("VITE_APP_URL", APP_URL);

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const { proxyAuthRequest, proxyVerificationCodeRequest, requireConvexSiteUrl, ServerConfigError } =
  await import("@/lib/auth-server");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function codeRequest(body: BodyInit) {
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers: { origin: APP_URL, "content-type": "application/json" },
    body,
    duplex: "half",
  };

  return new Request(`${APP_URL}/api/verification-code`, init);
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

test("a proxy secret that cannot name a header is a defect that keeps the secret out of logs", async () => {
  const secret = "leaked secret/7f3a";
  vi.stubEnv("VITE_CONVEX_SITE_URL", CONVEX_SITE_URL);
  vi.stubEnv("HUIA_AUTH_PROXY_SECRET", secret);
  const upstream = unreachableConvex();
  const logs = ["log", "info", "warn", "error"] as const;
  const logged = logs.map((method) => vi.spyOn(console, method).mockImplementation(() => {}));

  const failures = await Promise.allSettled([
    proxyAuthRequest(new Request(`${APP_URL}/api/auth/get-session`), "203.0.113.30"),
    proxyVerificationCodeRequest(codeRequest("{}"), "203.0.113.30"),
  ]);

  const printed = inspect(
    logged.map((spy) => spy.mock.calls),
    { depth: null },
  );

  for (const spy of logged) spy.mockRestore();

  expect(upstream).not.toHaveBeenCalled();
  expect(printed).not.toContain(secret);

  for (const failure of failures) {
    expect(failure).toMatchObject({
      status: "rejected",
      reason: { message: expect.stringContaining("HUIA_AUTH_PROXY_SECRET") },
    });
    expect(failure).not.toHaveProperty("reason.cause");
    expect(failure.status === "rejected" && inspect(failure.reason)).not.toContain(secret);
  }
});

test("sign-in is unavailable while Convex cannot be reached", async () => {
  vi.stubEnv("VITE_CONVEX_SITE_URL", CONVEX_SITE_URL);
  const upstream = unreachableConvex();

  const response = await proxyAuthRequest(
    new Request(`${APP_URL}/api/auth/get-session`),
    undefined,
  );

  expect(upstream).toHaveBeenCalledOnce();
  expect(response.status).toBe(503);
  await expect(response.json()).resolves.toStrictEqual({
    message: "Sign-in isn't available right now. Try again later.",
  });
});
