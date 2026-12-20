import { makeFunctionReference } from "convex/server";
import { expect, test } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import {
  McpConvexCallFailed,
  McpConvexRejected,
  createHttpMcpConvexCaller,
  isMcpConvexFailure,
} from "@/features/mcp/mcp-convex-client";
import type { McpConvexFailure } from "@/features/mcp/mcp-convex-client";

function callerFetching(fetchConvex: typeof globalThis.fetch) {
  return createHttpMcpConvexCaller("https://happy-animal-123.convex.cloud", undefined, fetchConvex);
}

async function rejection(call: Promise<unknown>): Promise<McpConvexFailure> {
  return await call.then(
    () => expect.unreachable("the call succeeded"),
    (cause: unknown) => {
      if (!isMcpConvexFailure(cause)) throw cause;

      return cause;
    },
  );
}

async function callerContextFailure(
  fetchConvex: typeof globalThis.fetch,
): Promise<McpConvexFailure> {
  return await rejection(callerFetching(fetchConvex).query(api.mcp.callerContext, {}));
}

function answering(response: () => Response): typeof globalThis.fetch {
  return async () => await Promise.resolve(response());
}

const unreachable: typeof globalThis.fetch = async () =>
  await Promise.reject(new TypeError("fetch failed"));

test("an unreachable deployment fails as unavailable", async () => {
  const failure = await callerContextFailure(unreachable);

  expect(failure).toBeInstanceOf(McpConvexCallFailed);
  expect(failure).toMatchObject({ reason: "Unavailable", functionName: "mcp:callerContext" });
});

test("a 5xx fails as unavailable", async () => {
  const failure = await callerContextFailure(
    answering(() => new Response("Bad gateway", { status: 502 })),
  );

  expect(failure).toBeInstanceOf(McpConvexCallFailed);
  expect(failure).toMatchObject({ reason: "Unavailable" });
});

test("an unavailable mutation says it may have run", async () => {
  const failure = await rejection(
    callerFetching(unreachable).mutation(
      makeFunctionReference<"mutation">("events/checkInSessions:remove"),
      {},
    ),
  );

  expect(failure).toBeInstanceOf(McpConvexCallFailed);
  expect(failure).toMatchObject({
    reason: "Unavailable",
    operation: "mutation",
    message: expect.stringContaining("may or may not have run"),
  });
});

test("a 4xx fails without suggesting a retry", async () => {
  const failure = await callerContextFailure(
    answering(() => new Response("No such deployment", { status: 404 })),
  );

  expect(failure).toBeInstanceOf(McpConvexCallFailed);
  expect(failure).toMatchObject({
    reason: "RequestFailed",
    message: expect.stringContaining("HTTP 404"),
  });
  expect(failure.message).not.toMatch(/retry/i);
});

test("a function that throws a plain error fails without suggesting a retry", async () => {
  const failure = await callerContextFailure(
    answering(() =>
      Response.json({ status: "error", errorMessage: "Server Error" }, { status: 560 }),
    ),
  );

  expect(failure).toBeInstanceOf(McpConvexCallFailed);
  expect(failure).toMatchObject({ reason: "RequestFailed" });
  expect(failure.message).not.toMatch(/retry/i);
});

test("a readable ConvexError still rejects with its message", async () => {
  const failure = await callerContextFailure(
    answering(() =>
      Response.json(
        { status: "error", errorMessage: "Not allowed", errorData: "Not allowed" },
        { status: 560 },
      ),
    ),
  );

  expect(failure).toBeInstanceOf(McpConvexRejected);
  expect(failure).toMatchObject({
    reason: "ConvexError",
    functionName: "mcp:callerContext",
    message: "Not allowed",
  });
});
