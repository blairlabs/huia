// @vitest-environment happy-dom
import { expect, test, vi } from "vite-plus/test";

vi.stubEnv("VITE_APP_URL", "https://huia.example");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const { getRouter } = await import("@/router");

const OVERVIEW_DATA = { access: { kind: "none" as const } };

/** Hydrates a page that streamed `convexToken` and overview data, and returns the overview data it kept. */
async function hydratedOverviewData(convexToken: Promise<string | undefined>) {
  const router = getRouter();

  const page = {
    convexToken,
    overviewData: Promise.resolve(OVERVIEW_DATA),
    query: { stream: new ReadableStream({ start: (controller) => controller.close() }) },
  };

  await router.options.hydrate?.(page);

  return await router.options.context.pageOverviewData.pending;
}

test("a page that brought its Convex token keeps the overview data streamed with it", async () => {
  await expect(hydratedOverviewData(Promise.resolve("a.b.c"))).resolves.toEqual(OVERVIEW_DATA);
});

test("a page whose Convex token did not arrive leaves its overview data unused, since showing it would query Convex signed out", async () => {
  await expect(hydratedOverviewData(Promise.resolve(undefined))).resolves.toBeUndefined();
});
