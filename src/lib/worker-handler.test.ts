import { afterAll, afterEach, expect, test, vi } from "vite-plus/test";
import { serverLogLines } from "@/lib/server-log-test-helper";

const APP_URL = "https://huia.example.org";
const VISITOR = "203.0.113.30";

vi.stubEnv("VITE_APP_URL", APP_URL);

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

vi.stubEnv("VITE_CONVEX_SITE_URL", "https://happy-animal-123.convex.site");

vi.stubEnv("HUIA_AUTH_PROXY_SECRET", "s3cret");

/** Loads the Worker and the env modules it reads under the env above, not the copies an earlier test file in this worker loaded. */
vi.resetModules();

const { createWorkerHandler } = await import("@/lib/worker-handler");
const { proxyAuthRequest } = await import("@/lib/auth-server");
const { answerThrownError } = await import("@/lib/server-failures");

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Leaves neither this file's env nor the modules loaded under it to the next test file in this worker. */
afterAll(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** Sends one request to a Worker that answers with `serve`, and collects the work it leaves running. */
async function visit(
  pathname: string,
  serve: (request: Request) => Response | Promise<Response>,
  headers: HeadersInit = {},
) {
  const background: Promise<unknown>[] = [];

  const response = await createWorkerHandler(serve).fetch(
    new Request(`${APP_URL}${pathname}`, { headers }),
    {},
    { waitUntil: (work) => void background.push(work) },
  );

  return { response, background };
}

function expectNoFraming(response: Response) {
  expect(response.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
  expect(response.headers.get("x-frame-options")).toBe("DENY");
}

/** Proxies a sign-in request as the auth route does, with the address the Worker put on it. */
async function serveAuth(request: Request & { ip?: string }) {
  return await proxyAuthRequest({ request, route: "/api/auth/$" }, request.ip);
}

test("/health answers without reaching the app", async () => {
  const serve = vi.fn<() => Response>(() => new Response("page"));
  const { response } = await visit("/health", serve);

  expect(response.status).toBe(200);
  await expect(response.text()).resolves.toBe("ok");
  expectNoFraming(response);
  expect(serve).not.toHaveBeenCalled();
});

test("a page keeps its status, body and cookies, and cannot be framed", async () => {
  const headers = new Headers({ "content-type": "text/html" });
  headers.append("set-cookie", "a=1");
  headers.append("set-cookie", "b=2");

  const { response } = await visit(
    "/missing",
    () => new Response("<p>Not found</p>", { status: 404, headers }),
  );

  expect(response.status).toBe(404);
  await expect(response.text()).resolves.toBe("<p>Not found</p>");
  expect(response.headers.get("content-type")).toBe("text/html");
  expect(response.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
  expectNoFraming(response);
});

test("a redirect whose own headers cannot be changed still gets the security headers", async () => {
  const { response } = await visit("/login/", () => Response.redirect(`${APP_URL}/login`, 307));

  expect(response.status).toBe(307);
  expect(response.headers.get("location")).toBe(`${APP_URL}/login`);
  expectNoFraming(response);
});

test("an error answer gets the security headers", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});

  const { response } = await visit(
    "/t/s3cret",
    async (request) =>
      await answerThrownError(
        request,
        async () => await Promise.reject(new Error("router broken")),
        new Error("invariant broken"),
      ),
  );

  expect(response.status).toBe(500);
  expectNoFraming(response);
});

test("Convex is told the address Cloudflare names, and never one the visitor forwards", async () => {
  const addresses: (string | null)[] = [];

  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>((input, init) => {
      addresses.push(new Request(input, init).headers.get("x-huia-client-ip-s3cret"));

      return Promise.resolve(Response.json(null));
    }),
  );

  const forged = { "x-forwarded-for": "198.51.100.9", "x-huia-client-ip-s3cret": "198.51.100.9" };
  await visit("/api/auth/get-session", serveAuth, { ...forged, "cf-connecting-ip": VISITOR });
  await visit("/api/auth/get-session", serveAuth, forged);

  expect(addresses).toEqual([VISITOR, null]);
});

test("the Worker stays alive until the log line of a Convex failure is written", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const answer = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>();

  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(() => Promise.resolve(new Response(answer.readable, { status: 500 }))),
  );

  const { response, background } = await visit("/api/auth/get-session", serveAuth);

  expect(response.status).toBe(500);
  expect(background).toHaveLength(1);
  expect(logged).not.toHaveBeenCalled();

  const writer = answer.writable.getWriter();
  const failure = '{"code":"[Request ID: 18f348237fbd6def] Server Error"}';

  await Promise.all([
    writer.write(new TextEncoder().encode(failure)),
    writer.close(),
    response.text(),
    ...background,
  ]);

  expect(serverLogLines(logged)).toEqual([
    expect.objectContaining({
      message: "Convex answered with a server error",
      convexRequestId: "18f348237fbd6def",
    }),
  ]);
});
