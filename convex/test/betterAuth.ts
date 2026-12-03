/// <reference types="vite/client" />
import type { TestConvex } from "convex-test";
import type { GenericSchema, SchemaDefinition } from "convex/server";
import authSchema from "@/convex/betterAuth/schema";

const modules = import.meta.glob([
  "/convex/betterAuth/**/*.ts",
  "!/convex/betterAuth/**/*.test.ts",
]);

export function registerBetterAuth(t: TestConvex<SchemaDefinition<GenericSchema, boolean>>): void {
  t.registerComponent("betterAuth", authSchema, modules);
}
