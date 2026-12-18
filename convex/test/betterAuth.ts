import type { TestConvex } from "convex-test";
import type { GenericSchema, SchemaDefinition } from "convex/server";
import authSchema from "@/convex/betterAuth/schema";

type TestApp = TestConvex<SchemaDefinition<GenericSchema, boolean>>;

/** Registers the Better Auth Convex component schema and modules on a `convex-test` harness instance. */
export function registerBetterAuth(
  t: TestApp,
  modules: Parameters<TestApp["registerComponent"]>[2],
): void {
  t.registerComponent("betterAuth", authSchema, modules);
}
