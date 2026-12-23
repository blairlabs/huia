// @vitest-environment node
/// <reference types="vite/client" />
import { readFileSync } from "node:fs";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { createAuthSchemaOptions } from "@/convex/auth";
import schema from "@/convex/schema";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function tableDefinitions(code: string): string {
  const start = code.indexOf("export const tables");
  const end = code.indexOf("};", start);

  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);

  return code
    .slice(start, end + 1)
    .replaceAll(/\s+/g, "")
    .replaceAll(/,(?=[\])}])/g, "");
}

test("the Better Auth component schema matches the tables the auth plugins need", async () => {
  const t = convexTest(schema, modules);

  const generated = await t.run(async (ctx) => {
    const options = createAuthSchemaOptions(ctx);

    const result = await options.database(options).createSchema?.(options, "schema.ts");

    return result?.code ?? "";
  });

  const committed = readFileSync("convex/betterAuth/schema.ts", "utf8");

  expect(tableDefinitions(committed)).toBe(tableDefinitions(generated));
});
