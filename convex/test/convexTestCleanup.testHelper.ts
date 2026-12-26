/**
 * Vitest setup file, run before every test file, even in a worker reused across files. It ends the scheduled functions of the `convex-test` apps a file creates in `beforeAll` hooks, which `convexTest` cannot tie to one test.
 *
 * Its hooks are registered before the file's own, and Vitest runs the last registered first, so they follow the file's hooks, which may still use the apps.
 */
import { afterAll, afterEach } from "vite-plus/test";
import { discardScheduledFunctionsOfSharedApps } from "@/convex/test/convexTest.testHelper";

afterEach(() => discardScheduledFunctionsOfSharedApps(false));

afterAll(() => discardScheduledFunctionsOfSharedApps(true));
