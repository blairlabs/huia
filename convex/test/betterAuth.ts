import type { TestConvex } from "convex-test";
import type { GenericSchema, SchemaDefinition } from "convex/server";
import authSchema from "@/convex/betterAuth/schema";

type TestApp = TestConvex<SchemaDefinition<GenericSchema, boolean>>;

export function registerBetterAuth(
  t: TestApp,
  modules: Parameters<TestApp["registerComponent"]>[2],
): void {
  t.registerComponent("betterAuth", authSchema, modules);
}
