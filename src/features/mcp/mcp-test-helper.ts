/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { Effect, Result } from "effect";
import { expect, vi } from "vite-plus/test";
import { z } from "zod";
import { api, internal } from "@/convex/_generated/api";
import schema from "@/convex/schema";
import { registerBetterAuth } from "@/convex/test/betterAuth.testHelper";
import type { TestConvexApp } from "@/convex/test/huiaFixtures.testHelper";
import {
  APP_URL,
  MCP_TEST_ENV,
  authorizationCode,
  callerFor,
  claimsOf,
  exchangeCode,
  registerClient,
  signIn,
  signInAdmin,
} from "@/convex/test/mcpOAuth.testHelper";
import { classifyMcpConvexCaller } from "@/features/mcp/mcp-convex-client";
import type { McpConvexCaller } from "@/features/mcp/mcp-convex-client";
import {
  createBetterAuthMcpVerifier,
  createMcpRouteHandler,
} from "@/features/mcp/mcp-http-handler";
import type { McpRateLimiter } from "@/features/mcp/mcp-rate-limit";
import { createHuiaMcpServer } from "@/features/mcp/mcp-server";
import type { AnyMcpToolDefinition } from "@/features/mcp/mcp-tool-helpers";
import { itemAt } from "@/shared/item-at-test-helper";
import { parseJson } from "@/shared/json";
import type { MembershipRole } from "@/shared/permissions";

const convexModules = import.meta.glob([
  "/convex/**/*.ts",
  "!/convex/**/*.test.ts",
  "!/convex/betterAuth/**",
]);

const betterAuthModules = import.meta.glob("/convex/betterAuth/**/*.ts");

const HELPER_USER = {
  email: "helper@example.com",
  password: "correct-horse-battery",
  name: "Hal Helper",
};

/** A JWKS URL no other test app has used. Better Auth caches each JWKS by URL for the life of the worker, which later test files share and which `vi.resetModules` does not clear, so a reused URL would verify tokens against another app's keys. */
function uniqueJwksUrl(): string {
  return `${APP_URL}/api/auth/convex/jwks?instance=${crypto.randomUUID()}`;
}

/** Adapts an identity-bound Convex test app or `withIdentity` client to the classified MCP caller interface without changing authentication. */
function toMcpConvexCaller(
  identity: Pick<TestConvexApp, "query" | "mutation" | "action">,
): McpConvexCaller {
  // SAFETY: TestConvex accepts every public FunctionReference and its FunctionArgs; TypeScript cannot simplify TestConvex's deferred conditional rest-args signature when assigned to McpConvexCaller.
  // eslint-disable-next-line typescript/no-unsafe-type-assertion -- TestConvex matches McpConvexCaller for all public FunctionReferences; see above.
  return classifyMcpConvexCaller(identity as McpConvexCaller);
}

const textContentSchema = z.array(z.object({ type: z.literal("text"), text: z.string() })).min(1);

type ToolArguments = Parameters<Client["callTool"]>[0]["arguments"];

type StructuredContent = Awaited<ReturnType<Client["callTool"]>>["structuredContent"];

/** In-memory connected MCP client returned by `McpTestHelper.connect`, including its OAuth credentials and `close` to release the in-memory transport and server. */
export type ConnectedMcpClient = {
  readonly client: Client;
  /** Calls a tool that must succeed and returns its structured content, checked to equal its JSON text. */
  readonly result: (name: string, args: ToolArguments) => Promise<StructuredContent>;
  /** Calls a tool that must fail with `isError` and returns its error text. */
  readonly errorText: (name: string, args: ToolArguments) => Promise<string>;
  readonly clientId: string;
  readonly accessToken: string;
  readonly close: () => Promise<void>;
};

/** Test fixture with a fresh Convex app, an Admin cookie, an in-memory `connect` helper (default Admin with read, manage and offline_access scope), and an HTTP route handler factory. */
export type McpTestHelper = {
  readonly t: TestConvexApp;
  readonly adminCookie: string;
  readonly connect: (options?: {
    readonly role?: MembershipRole;
    readonly scope?: string;
    readonly extraTools?: readonly AnyMcpToolDefinition[];
  }) => Promise<ConnectedMcpClient>;
  readonly createHttpHandler: (options?: {
    readonly appUrl?: string;
    readonly rateLimiter?: McpRateLimiter;
    readonly extraTools?: readonly AnyMcpToolDefinition[];
  }) => (request: Request) => Promise<Response>;
};

async function ensureHelperCookie(t: TestConvexApp): Promise<string> {
  await t.action(internal.setup.createAdmin, HELPER_USER);

  await t.run(async (ctx) => {
    const org = await ctx.db.query("organizations").first();

    if (!org) throw new Error("Organisation not found");

    const users = await ctx.db.query("users").collect();
    const user = users.find((candidate) => candidate.email === HELPER_USER.email);

    if (!user) throw new Error("Helper user not found");

    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_org_and_user", (q) => q.eq("orgId", org._id).eq("userId", user._id))
      .unique();

    if (!membership) throw new Error("Helper membership not found");

    await ctx.db.patch("memberships", membership._id, { role: "helper", status: "active" });
  });

  return await signIn(t, HELPER_USER);
}

/** Stubs the MCP environment, creates a fresh Convex test app with an Admin session, and returns a helper that lazily creates the Helper session on first use. */
export async function createMcpTestHelper(): Promise<McpTestHelper> {
  for (const [name, value] of Object.entries(MCP_TEST_ENV)) {
    vi.stubEnv(name, value);
  }

  const t = convexTest(schema, convexModules);
  registerBetterAuth(t, betterAuthModules);
  registerRateLimiter(t);
  const adminCookie = await signInAdmin(t);
  let helperCookie: string | undefined;

  async function issueTokens(role: MembershipRole, scope: string) {
    const cookie = role === "admin" ? adminCookie : (helperCookie ??= await ensureHelperCookie(t));

    const clientId = await registerClient(t);
    const code = await authorizationCode(t, cookie, clientId, scope);
    const tokens = await exchangeCode(t, clientId, code);

    return { clientId, tokens };
  }

  return {
    t,
    adminCookie,
    async connect(options = {}) {
      const role = options.role ?? "admin";
      const scope = options.scope ?? "read manage offline_access";
      const { clientId, tokens } = await issueTokens(role, scope);
      const convex = toMcpConvexCaller(callerFor(t, tokens.access_token));
      const caller = await convex.query(api.mcp.callerContext, {});
      const server = createHuiaMcpServer(caller, convex, Effect.runPromise, options.extraTools);
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await server.connect(serverTransport);

      const client = new Client({ name: "mcp-test-client", version: "1.0.0" });
      await client.connect(clientTransport);

      return {
        client,
        result: async (name, args) => {
          const result = await client.callTool({ name, arguments: args });
          const { text } = itemAt(textContentSchema.parse(result.content), 0);

          expect(result.isError ? text : null).toBeNull();
          expect(result.structuredContent).toBeDefined();
          expect(Result.getOrThrow(parseJson(text))).toEqual(result.structuredContent);

          return result.structuredContent;
        },
        errorText: async (name, args) => {
          const result = await client.callTool({ name, arguments: args });

          expect(result.isError).toBe(true);

          return itemAt(textContentSchema.parse(result.content), 0).text;
        },
        clientId,
        accessToken: tokens.access_token,
        close: async () => {
          await client.close();
          await server.close();
        },
      };
    },
    createHttpHandler(options = {}) {
      const configuredAppUrl = options.appUrl ?? APP_URL;
      const originalFetch = globalThis.fetch;
      const jwksUrl = uniqueJwksUrl();

      const verifyFactory = createBetterAuthMcpVerifier({
        appUrl: configuredAppUrl,
        jwksUrl,
      });

      const wrappedVerifyFactory: typeof verifyFactory = (onVerified) => {
        const inner = verifyFactory(onVerified);

        return async (request) => {
          vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
            const url = input instanceof Request ? input.url : String(input);

            if (url === jwksUrl) {
              return await t.fetch("/api/auth/convex/jwks");
            }

            return await originalFetch(input, init);
          });

          try {
            return await inner(request);
          } finally {
            vi.stubGlobal("fetch", originalFetch);
          }
        };
      };

      const handler = Effect.runSync(
        createMcpRouteHandler({
          appUrl: configuredAppUrl,
          isAvailable: async () => await t.query(api.mcp.isAvailable, {}),
          createVerifiedHandler: wrappedVerifyFactory,
          createCaller: (token) => {
            const claims = claimsOf(token);

            return toMcpConvexCaller(
              t.withIdentity({
                issuer: claims.iss,
                subject: claims.sub,
                scope: claims.scope,
                client_id: claims.client_id,
                huia_issued_at: claims.huia_issued_at,
              }),
            );
          },
          rateLimiter: options.rateLimiter,
          extraTools: options.extraTools,
        }),
      );

      return async (request) => await Effect.runPromise(handler(request));
    },
  };
}

/** Connects one throwaway MCP client so the Convex and Better Auth modules that every connection loads lazily are already in memory. Call it from a `beforeAll`, so that loading them does not count towards a test's timeout. */
export async function preloadMcpTestModules(): Promise<void> {
  const helper = await createMcpTestHelper();
  const connection = await helper.connect();
  await connection.close();
}
