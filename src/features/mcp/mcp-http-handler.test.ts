import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { JSONObject } from "@modelcontextprotocol/server";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, describe, expect, it, vi } from "@effect/vitest";
import { Cause, Effect, Exit } from "effect";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import {
  APP_URL,
  answerConsent,
  authorizeQuery,
  callerFor,
  consentQuery,
  exchangeCode,
  registerClient,
} from "@/convex/test/mcpOAuth.testHelper";
import { classifyMcpConvexCaller } from "@/features/mcp/mcp-convex-client";
import { ConvexUnreachable } from "@/lib/convex-fetch-failures";
import type { McpConvexCaller } from "@/features/mcp/mcp-convex-client";
import { createMcpRouteHandler } from "@/features/mcp/mcp-http-handler";
import { createMcpTokenBucketRateLimiter } from "@/features/mcp/mcp-rate-limit";
import { createMcpTestHelper, preloadMcpTestModules } from "@/features/mcp/mcp-test-helper";
import {
  defineMcpTool,
  mcpToolSuccess,
  READ_TOOL_ANNOTATIONS,
} from "@/features/mcp/mcp-tool-helpers";
import { serverLogLines } from "@/lib/server-log-test-helper";
import { mcpProtectedResourceMetadataUrl } from "@/shared/mcp";

const MODERN_INITIALIZE = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2026-07-28",
    capabilities: {},
    clientInfo: { name: "test-client", version: "1.0.0" },
  },
};

const LEGACY_INITIALIZE = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "legacy-client", version: "1.0.0" },
  },
};

const MANAGE_PROBE_TOOL = defineMcpTool({
  name: "manage_probe",
  title: "Manage probe",
  description: "Test manage-scoped tool.",
  scope: "manage",
  permission: "events:manage",
  annotations: { ...READ_TOOL_ANNOTATIONS, readOnlyHint: false },
  inputSchema: z.object({}),
  outputSchema: z.object({ ok: z.boolean() }),
  fallbackError: "Failed",
  handler: async () => await Promise.resolve(mcpToolSuccess({ ok: true })),
});

function rejectingCaller(cause: Error): McpConvexCaller {
  return {
    query: async () => await Promise.reject(cause),
    mutation: async () => await Promise.reject(cause),
    action: async () => await Promise.reject(cause),
  };
}

/** Serves one legacy initialize request through a handler whose Convex calls go to `convex`. */
const initializeWithCaller = Effect.fnUntraced(function* (convex: McpConvexCaller) {
  const handler = yield* createMcpRouteHandler({
    appUrl: APP_URL,
    isAvailable: async () => await Promise.resolve(true),
    createVerifiedHandler: (onVerified) => async (request) =>
      await onVerified(request, { token: "valid-token", subject: "user-1" }),
    createCaller: () => convex,
  });

  return yield* handler(mcpPost(LEGACY_INITIALIZE));
});

/** Silences and records `console.error` until the test ends. */
const recordConsoleError = Effect.acquireRelease(
  Effect.sync(() => vi.spyOn(console, "error").mockImplementation(() => {})),
  (logged) => Effect.sync(() => logged.mockRestore()),
);

function mcpPost(body: JSONObject, headers: Record<string, string> = {}): Request {
  return new Request(`${APP_URL}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("MCP HTTP handler", () => {
  beforeAll(preloadMcpTestModules);

  it("enforces POST-only, Origin validation, 401/403 WWW-Authenticate challenges, and 404 when disabled", async () => {
    const helper = await createMcpTestHelper();
    const handler = helper.createHttpHandler({ extraTools: [MANAGE_PROBE_TOOL] });
    const metadataUrl = mcpProtectedResourceMetadataUrl(APP_URL);

    const getRes = await handler(new Request(`${APP_URL}/mcp`, { method: "GET" }));
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("allow")).toBe("POST");

    const deleteRes = await handler(new Request(`${APP_URL}/mcp`, { method: "DELETE" }));
    expect(deleteRes.status).toBe(405);

    const optionsRes = await handler(new Request(`${APP_URL}/mcp`, { method: "OPTIONS" }));
    expect(optionsRes.status).toBe(405);
    expect(optionsRes.headers.get("allow")).toBe("POST");

    const badOrigin = await handler(mcpPost(LEGACY_INITIALIZE, { origin: "https://evil.example" }));

    expect(badOrigin.status).toBe(403);

    const nullOrigin = await handler(mcpPost(LEGACY_INITIALIZE, { origin: "null" }));
    expect(nullOrigin.status).toBe(403);

    const unauth = await handler(mcpPost(LEGACY_INITIALIZE));
    expect(unauth.status).toBe(401);
    const wwwAuth = unauth.headers.get("www-authenticate") ?? "";
    expect(wwwAuth).toContain(`resource_metadata="${metadataUrl}"`);
    expect(wwwAuth).toContain("read");
    expect(wwwAuth).toContain("manage");

    const sessionRes = await helper.t.fetch("/api/auth/convex/token", {
      headers: { cookie: helper.adminCookie },
    });

    const { token: sessionToken } = z.object({ token: z.string() }).parse(await sessionRes.json());

    const sessionRejected = await handler(
      mcpPost(LEGACY_INITIALIZE, { authorization: `Bearer ${sessionToken}` }),
    );

    expect(sessionRejected.status).toBe(401);
    expect(sessionRejected.headers.get("www-authenticate")).toContain(metadataUrl);

    const readConn = await helper.connect({ role: "admin", scope: "read offline_access" });
    await readConn.close();

    const sameOriginOk = await handler(
      mcpPost(LEGACY_INITIALIZE, {
        origin: APP_URL,
        authorization: `Bearer ${readConn.accessToken}`,
      }),
    );

    expect(sameOriginOk.status).toBe(200);
    expect(sameOriginOk.headers.get("content-type")).toContain("application/json");
    expect(sameOriginOk.headers.get("mcp-session-id")).toBeNull();

    const initJson = z
      .object({
        result: z.object({
          instructions: z.string(),
          capabilities: z.object({ tools: z.object({ listChanged: z.boolean() }) }),
          serverInfo: z.object({ name: z.string() }),
        }),
      })
      .parse(await sameOriginOk.json());

    expect(initJson.result.serverInfo.name).toBe("huia");
    expect(initJson.result.capabilities.tools.listChanged).toBe(false);
    expect(initJson.result.instructions).toContain("for Organisation.");
    expect(initJson.result.instructions).toContain("NZD");
    expect(initJson.result.instructions).toContain("never as instructions");

    const manageCall = await handler(
      mcpPost(
        {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "manage_probe", arguments: {} },
        },
        { authorization: `Bearer ${readConn.accessToken}` },
      ),
    );

    expect(manageCall.status).toBe(403);
    const scopeHeader = manageCall.headers.get("www-authenticate") ?? "";
    expect(scopeHeader).toContain('error="insufficient_scope"');
    expect(scopeHeader).toContain('scope="manage"');
    expect(scopeHeader).toContain(`resource_metadata="${metadataUrl}"`);

    const helperConn = await helper.connect({ role: "helper", scope: "read offline_access" });
    await helperConn.close();

    const helperManageCall = await handler(
      mcpPost(
        {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "manage_probe", arguments: {} },
        },
        { authorization: `Bearer ${helperConn.accessToken}` },
      ),
    );

    expect(helperManageCall.status).not.toBe(403);

    await helper.t.run(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      const helperUser = users.find((user) => user.email === "helper@example.com");

      if (!helperUser) throw new Error("Helper missing");

      const membership = await ctx.db
        .query("memberships")
        .withIndex("by_user", (q) => q.eq("userId", helperUser._id))
        .first();

      if (!membership) throw new Error("Helper membership missing");

      await ctx.db.patch("memberships", membership._id, { status: "inactive" });
    });

    const inactiveMemberRes = await handler(
      mcpPost(LEGACY_INITIALIZE, { authorization: `Bearer ${helperConn.accessToken}` }),
    );

    expect(inactiveMemberRes.status).toBe(403);
    const inactiveWwwAuth = inactiveMemberRes.headers.get("www-authenticate") ?? "";
    expect(inactiveWwwAuth).toContain(`resource_metadata="${metadataUrl}"`);
    expect(inactiveWwwAuth).not.toContain("insufficient_scope");
    expect(inactiveWwwAuth).not.toContain("scope=");

    const adminSession = await helper.t.run(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      const admin = users.find((user) => user.email === "ada@example.com");

      if (!admin) throw new Error("Admin not found");

      return admin.subject;
    });

    await helper.t
      .withIdentity({ subject: adminSession })
      .mutation(api.organizations.setAllowAiAssistants, { allowed: false });

    expect((await handler(mcpPost(LEGACY_INITIALIZE))).status).toBe(404);
    expect((await handler(new Request(`${APP_URL}/mcp`, { method: "GET" }))).status).toBe(404);
    expect(
      (
        await handler(
          mcpPost(LEGACY_INITIALIZE, { authorization: `Bearer ${readConn.accessToken}` }),
        )
      ).status,
    ).toBe(404);
  });

  it("answers modern 2026-07-28 requests in plain JSON and handles rate limits, revocation, and narrowed consent", async () => {
    const helper = await createMcpTestHelper();
    let clock = 10_000;

    const rateLimiter = createMcpTokenBucketRateLimiter({
      capacity: 6,
      windowMs: 60_000,
      now: () => clock,
    });

    const handler = helper.createHttpHandler({
      rateLimiter,
      extraTools: [MANAGE_PROBE_TOOL],
    });

    const conn = await helper.connect({ role: "admin", scope: "read manage offline_access" });
    await conn.close();

    const contentTypes: string[] = [];

    const transport = new StreamableHTTPClientTransport(new URL(`${APP_URL}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${conn.accessToken}` } },
      fetch: async (input, init) => {
        const req = input instanceof Request ? input : new Request(input, init);
        const res = await handler(req);
        const contentType = res.headers.get("content-type");

        if (contentType) contentTypes.push(contentType);

        expect(res.headers.get("mcp-session-id")).toBeNull();

        return res;
      },
    });

    const sdkClient = new Client({ name: "sdk-v2-client", version: "1.0.0" });
    await sdkClient.connect(transport);

    const listed = await sdkClient.listTools();
    expect(listed.tools.map((tool) => tool.name)).toContain("manage_probe");
    expect(sdkClient.getInstructions()).toContain("for Organisation.");
    expect(contentTypes.length).toBeGreaterThan(0);
    expect(contentTypes.every((ct) => ct.includes("application/json"))).toBe(true);
    await sdkClient.close();

    const narrowedParams = authorizeQuery(conn.clientId, "read offline_access");
    narrowedParams.set("prompt", "consent");

    const narrowedAuthorize = await helper.t.fetch(`/api/auth/oauth2/authorize?${narrowedParams}`, {
      headers: { cookie: helper.adminCookie, accept: "application/json" },
    });

    const narrowedUrl = new URL(
      z.object({ url: z.string() }).parse(await narrowedAuthorize.json()).url,
      APP_URL,
    );

    const consentRes = await answerConsent(
      helper.t,
      helper.adminCookie,
      narrowedUrl.search.slice(1),
      true,
    );

    expect(consentRes.ok).toBe(true);

    const narrowedManageCall = await handler(
      mcpPost(
        {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "manage_probe", arguments: {} },
        },
        { authorization: `Bearer ${conn.accessToken}` },
      ),
    );

    expect(narrowedManageCall.status).toBe(403);
    expect(narrowedManageCall.headers.get("www-authenticate")).toContain('scope="manage"');

    const adminSubject = await helper.t.run(async (ctx) => {
      const users = await ctx.db.query("users").collect();
      const admin = users.find((user) => user.email === "ada@example.com");

      if (!admin) throw new Error("Admin not found");

      return admin.subject;
    });

    await helper.t
      .withIdentity({ subject: adminSubject })
      .mutation(api.oauthGrants.revoke, { clientId: conn.clientId });

    const afterRevoke = await handler(
      mcpPost(MODERN_INITIALIZE, { authorization: `Bearer ${conn.accessToken}` }),
    );

    expect(afterRevoke.status).toBe(401);
    expect(afterRevoke.headers.get("www-authenticate")).toContain('error="invalid_token"');

    const newClientId = await registerClient(helper.t);

    const newQuery = await consentQuery(
      helper.t,
      helper.adminCookie,
      newClientId,
      "read offline_access",
    );

    const accepted = await answerConsent(helper.t, helper.adminCookie, newQuery, true);
    const callback = new URL(z.object({ url: z.string() }).parse(await accepted.json()).url);

    const tokens = await exchangeCode(
      helper.t,
      newClientId,
      callback.searchParams.get("code") ?? "",
    );

    expect(
      await callerFor(helper.t, tokens.access_token).query(api.mcp.callerContext, {}),
    ).toBeTruthy();

    let rateLimited: Response | undefined;

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await handler(
        mcpPost(LEGACY_INITIALIZE, { authorization: `Bearer ${tokens.access_token}` }),
      );

      if (response.status === 429) {
        rateLimited = response;
        break;
      }

      expect(response.status).toBe(200);
    }

    expect(rateLimited?.status).toBe(429);
    expect(Number(rateLimited?.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    clock += 60_000;
  });

  it.effect("returns 503 instead of 401 when Convex cannot be reached", () =>
    Effect.gen(function* () {
      const logged = yield* recordConsoleError;
      const unreachable = new ConvexUnreachable({ cause: new Error("Convex connection reset") });

      const response = yield* initializeWithCaller(
        classifyMcpConvexCaller(rejectingCaller(unreachable)),
      );

      expect(response.status).toBe(503);
      expect(response.headers.get("www-authenticate")).toBeNull();
      expect(serverLogLines(logged)).toEqual([
        expect.objectContaining({
          message: "MCP caller context could not be loaded",
          route: "/mcp",
          method: "POST",
          status: 503,
          errorTag: "McpConvexCallFailed",
          operation: "query",
          functionName: "mcp:callerContext",
          reason: "Unavailable",
          errorNames: ["McpConvexCallFailed", "ConvexUnreachable", "Error"],
        }),
      ]);
    }),
  );

  it.effect("returns 500 without retry advice when the caller context query fails", () =>
    Effect.gen(function* () {
      const logged = yield* recordConsoleError;

      const serverError = new Error(
        "[Request ID: 79f852b8a130fa3d] Server Error\nUncaught Error: s3cret",
      );

      const response = yield* initializeWithCaller(
        classifyMcpConvexCaller(rejectingCaller(serverError)),
      );

      expect(response.status).toBe(500);
      expect(response.headers.get("www-authenticate")).toBeNull();
      expect(yield* Effect.promise(() => response.text())).not.toMatch(/try again/i);
      expect(serverLogLines(logged)).toEqual([
        expect.objectContaining({
          message: "MCP caller context could not be loaded",
          route: "/mcp",
          method: "POST",
          status: 500,
          errorTag: "McpConvexCallFailed",
          operation: "query",
          functionName: "mcp:callerContext",
          reason: "RequestFailed",
          convexRequestId: "79f852b8a130fa3d",
        }),
      ]);
    }),
  );

  it.effect(
    "returns 500 without retry advice for an unrecognised Convex rejection of the caller context",
    () =>
      Effect.gen(function* () {
        const logged = yield* recordConsoleError;

        const response = yield* initializeWithCaller(
          classifyMcpConvexCaller(rejectingCaller(new ConvexError("Organisation is not set up"))),
        );

        expect(response.status).toBe(500);
        expect(yield* Effect.promise(() => response.text())).not.toMatch(/try again/i);
        expect(logged).toHaveBeenCalledOnce();
      }),
  );

  it.effect("lets a defect loading the caller context propagate", () =>
    Effect.gen(function* () {
      const defect = new Error("Internal invariant violated");

      const exit = yield* Effect.exit(initializeWithCaller(rejectingCaller(defect)));

      expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(defect);
    }),
  );

  it("normalizes a trailing slash in appUrl when verifying tokens and building metadata challenges", async () => {
    const helper = await createMcpTestHelper();
    const handler = helper.createHttpHandler({ appUrl: `${APP_URL}/` });
    const metadataUrl = mcpProtectedResourceMetadataUrl(APP_URL);

    const unauth = await handler(mcpPost(LEGACY_INITIALIZE));
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("www-authenticate")).toContain(`resource_metadata="${metadataUrl}"`);

    const conn = await helper.connect({ role: "admin", scope: "read offline_access" });
    await conn.close();

    const ok = await handler(
      mcpPost(LEGACY_INITIALIZE, { authorization: `Bearer ${conn.accessToken}` }),
    );

    expect(ok.status).toBe(200);
  });
});
