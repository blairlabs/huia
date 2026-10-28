/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import schema from "./schema";

// Every Convex module, so convex-test can resolve function references by path.
const modules = import.meta.glob("./**/*.ts");

/** Creates an in-memory Convex backend seeded with the real schema and modules. */
export function createTestConvex() {
  return convexTest(schema, modules);
}
