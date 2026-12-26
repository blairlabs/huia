/**
 * Vitest setup file, run before every test file, even in a worker reused across files. It starts each file as a fresh worker would: without the env and globals an earlier file stubbed, even one whose `afterAll` hooks never ran because a filter skipped its tests, and with modules loaded anew under the file's own env. It also ends the scheduled functions of the `convex-test` apps a file creates in `beforeAll` hooks, which `convexTest` cannot tie to one test.
 *
 * Its hooks are registered before the file's own, and Vitest runs the last registered first, so they follow the file's hooks, which may still use the apps.
 */
import { afterAll, afterEach, vi } from "vite-plus/test";
import { discardScheduledFunctionsOfSharedApps } from "@/convex/test/convexTest.testHelper";

vi.unstubAllEnvs();

vi.unstubAllGlobals();

vi.resetModules();

afterEach(() => discardScheduledFunctionsOfSharedApps(false));

afterAll(() => discardScheduledFunctionsOfSharedApps(true));
