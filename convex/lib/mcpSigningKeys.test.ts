import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { McpSigningKeysError, mcpSigningKeys } from "@/convex/lib/mcpSigningKeys";
import { JsonParseError } from "@/shared/json";

function failureOf(staticJwks: string) {
  const adapter = mcpSigningKeys(staticJwks);

  return Result.isFailure(adapter) ? adapter.failure : null;
}

test("a static JWKS that is not JSON is a typed error naming the variable", () => {
  const failure = failureOf("[{");

  expect(failure).toBeInstanceOf(McpSigningKeysError);
  expect(failure).toMatchObject({
    operation: "readStaticJwks",
    reason: "InvalidJson",
    message: expect.stringContaining("JWKS is not valid JSON"),
  });
  expect(failure?.cause).toBeInstanceOf(JsonParseError);
});

test("a static JWKS without signing keys is a typed error naming the variable", () => {
  const failure = failureOf(JSON.stringify({ keys: [{ kid: "public-only" }] }));

  expect(failure).toMatchObject({
    operation: "readStaticJwks",
    reason: "InvalidShape",
    message: expect.stringContaining("JWKS does not list signing keys"),
  });
});

test("without a static JWKS the adapter reads the database store", () => {
  expect(Result.isSuccess(mcpSigningKeys(undefined))).toBe(true);
});
