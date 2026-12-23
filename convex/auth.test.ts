import { afterEach, expect, test, vi } from "vite-plus/test";
import { z } from "zod";
import { configuredMcpRegistration, requireAuthSecret } from "@/convex/auth";
import { configuredJwks, createAuthConfig } from "@/convex/auth.config";
import { loggedLines } from "@/convex/lib/log.testHelper";

const customJwtProviderSchema = z.object({
  type: z.literal("customJwt"),
  algorithm: z.literal("RS256"),
  jwks: z.string(),
});

const publicJwksSchema = z.object({
  keys: z.array(z.looseObject({ kid: z.string(), alg: z.string(), kty: z.string() })).min(1),
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test("an invalid MCP registration switch disables only that method and reports the setting without its value", () => {
  const diagnostics = vi.spyOn(console, "error").mockImplementation(() => {});

  vi.stubEnv("MCP_DCR", "DCR_RAW_VALUE_539");
  vi.stubEnv("MCP_CIMD", "on");

  expect(configuredMcpRegistration()).toEqual({ dynamic: false, metadataDocuments: true });

  vi.stubEnv("MCP_DCR", "on");
  vi.stubEnv("MCP_CIMD", "CIMD_RAW_VALUE_539");

  expect(configuredMcpRegistration()).toEqual({ dynamic: true, metadataDocuments: false });

  const lines = loggedLines(diagnostics);

  expect(lines).toEqual([
    expect.objectContaining({ setting: "MCP_DCR", message: expect.stringContaining("MCP_DCR") }),
    expect.objectContaining({ setting: "MCP_CIMD", message: expect.stringContaining("MCP_CIMD") }),
  ]);
  expect(JSON.stringify(lines)).not.toContain("RAW_VALUE_539");
});

test("MCP registration switches stay on by default and honour on and off", () => {
  vi.stubEnv("MCP_DCR", "");
  vi.stubEnv("MCP_CIMD", "");

  expect(configuredMcpRegistration()).toEqual({ dynamic: true, metadataDocuments: true });

  vi.stubEnv("MCP_DCR", "off");
  vi.stubEnv("MCP_CIMD", "on");

  expect(configuredMcpRegistration()).toEqual({ dynamic: false, metadataDocuments: true });
});

test("outside local mode, sign-in refuses to start without a strong proxy secret", () => {
  vi.stubEnv("AUTH_PROXY_SECRET", "short");

  expect(() => requireAuthSecret("AUTH_PROXY_SECRET", true)).toThrow("AUTH_PROXY_SECRET");
  expect(requireAuthSecret("AUTH_PROXY_SECRET", false)).toBe("short");
});

test("when JWKS is unset, auth config falls back to the JWKS route without throwing", () => {
  vi.stubEnv("CONVEX_SITE_URL", "https://deployment.convex.site");
  vi.stubEnv("JWKS", "");

  expect(configuredJwks()).toBeUndefined();

  const provider = customJwtProviderSchema.parse(createAuthConfig().providers[0]);

  expect(provider.jwks).toBe("https://deployment.convex.site/api/auth/convex/jwks");
});

test.each([
  ["invalid JSON", '[{"id":"key-1","privateKey":SECRET693}]'],
  ["an object instead of the key array", '{"privateKey":"SECRET693"}'],
  ["keys without a public key", '[{"id":"key-1","privateKey":"SECRET693"}]'],
  [
    "a key with malformed public JSON",
    JSON.stringify([
      { id: "key-1", publicKey: "{", privateKey: JSON.stringify("SECRET693"), createdAt: 1 },
    ]),
  ],
  [
    "a key with malformed private JSON",
    JSON.stringify([{ id: "key-1", publicKey: "{}", privateKey: "SECRET693", createdAt: 1 }]),
  ],
  ["null", "null"],
  ["an empty key array", "[]"],
])("when JWKS is %s, auth config fails naming JWKS without its value", (_case, stored) => {
  vi.stubEnv("CONVEX_SITE_URL", "https://deployment.convex.site");
  vi.stubEnv("JWKS", stored);

  const failure = (() => {
    try {
      createAuthConfig();

      return null;
    } catch (cause) {
      return cause;
    }
  })();

  expect(failure).toBeInstanceOf(Error);
  expect(String(failure)).toContain("JWKS");
  expect(String(failure)).toContain("unset JWKS before running authKeys:getLatestJwks");
  expect(String(failure)).not.toContain("SECRET693");
});

test("when JWKS is set, auth config embeds only the public keys as a data URI", () => {
  vi.stubEnv("CONVEX_SITE_URL", "https://deployment.convex.site");

  const stored = JSON.stringify([
    {
      id: "key-1",
      alg: "RS256",
      createdAt: 1,
      publicKey: JSON.stringify({ kty: "RSA", n: "abc", e: "AQAB" }),
      privateKey: JSON.stringify("encrypted-private-material"),
    },
  ]);

  vi.stubEnv("JWKS", stored);

  const provider = customJwtProviderSchema.parse(createAuthConfig().providers[0]);

  expect(provider.jwks.startsWith("data:text/plain;charset=utf-8;base64,")).toBe(true);

  const encoded = provider.jwks.slice("data:text/plain;charset=utf-8;base64,".length);
  const decoded = Buffer.from(encoded, "base64").toString("utf8");

  expect(decoded).not.toContain("encrypted-private-material");
  expect(decoded).not.toContain("privateKey");

  const parsed = publicJwksSchema.parse(JSON.parse(decoded));

  expect(parsed.keys[0]?.kid).toBe("key-1");
  expect(parsed.keys[0]?.alg).toBe("RS256");
});
