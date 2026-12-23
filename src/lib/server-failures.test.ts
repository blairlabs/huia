import { createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import type { MockInstance } from "vite-plus/test";
import { ConvexHttpStatus } from "@/lib/convex-fetch-failures";
import { answerThrownError } from "@/lib/server-failures";
import { serverLogLines } from "@/lib/server-log-test-helper";

let logged: MockInstance<typeof console.error>;

beforeEach(() => {
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

function loadRouter() {
  const root = createRootRoute();
  const ticket = createRoute({ getParentRoute: () => root, path: "/t/$token" });

  return Promise.resolve(createRouter({ routeTree: root.addChildren([ticket]) }));
}

const ticketRequest = (init?: RequestInit) =>
  new Request("https://huia.example/t/s3cret?cs=cs_live_abc", init);

test("an error thrown past its route is one log line naming the route pattern, answered with 500", async () => {
  const response = await answerThrownError(
    ticketRequest(),
    loadRouter,
    new Error("invariant broken"),
  );

  expect(response.status).toBe(500);
  await expect(response.json()).resolves.toEqual({
    status: 500,
    statusText: "",
    unhandled: true,
    message: "HTTPError",
  });
  expect(serverLogLines(logged)).toEqual([
    expect.objectContaining({
      message: "Request failed",
      route: "/t/$token",
      method: "GET",
      status: 500,
      errorMessages: ["invariant broken"],
    }),
  ]);
  expect(JSON.stringify(serverLogLines(logged))).not.toMatch(/s3cret|cs_live/);
});

test("an error keeps its own HTTP status, also when only its cause has one", async () => {
  const unavailable = new ConvexHttpStatus({ status: 503 });

  for (const cause of [
    unavailable,
    new Error("Query failed", { cause: unavailable }),
    Object.assign(new Error("Busy"), { statusCode: "503" }),
  ]) {
    const response = await answerThrownError(ticketRequest(), loadRouter, cause);

    expect(response.status).toBe(503);
  }

  expect(serverLogLines(logged).map(({ status }) => status)).toEqual([503, 503, 503]);
});

test("a thrown Response and a request the client abandoned are not logged", async () => {
  const abandoned = ticketRequest({ signal: AbortSignal.abort() });

  const refused = new Response(null, { status: 403 });

  await expect(answerThrownError(ticketRequest(), loadRouter, refused)).resolves.toBe(refused);
  await answerThrownError(abandoned, loadRouter, abandoned.signal.reason);

  expect(logged).not.toHaveBeenCalled();
});

test("an error is still logged and answered when the router cannot load", async () => {
  const response = await answerThrownError(
    ticketRequest(),
    () => Promise.reject(new Error("router broken")),
    new Error("invariant broken"),
  );

  expect(response.status).toBe(500);
  expect(serverLogLines(logged)).toEqual([
    expect.objectContaining({ message: "Request failed", errorMessages: ["invariant broken"] }),
  ]);
});
