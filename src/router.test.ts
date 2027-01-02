// @vitest-environment happy-dom
import { beforeEach, expect, test, vi } from "vite-plus/test";
import type { getRouter } from "@/router";

vi.stubEnv("VITE_APP_URL", "https://huia.example");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const listed = [{ name: "events/queries:listForOrg", args: {} }];

const SHELL = ["users:current", "memberships:current", "organizations:get"];

let router: ReturnType<typeof getRouter>;

beforeEach(async () => {
  vi.resetModules();
  router = (await import("@/router")).getRouter();
});

test.each([
  [
    "arrives with its Convex token asks for the dashboard's queries and its own",
    "token",
    [...SHELL, "events/queries:listForOrg"],
  ],
  ["arrives without one asks for nothing early, since it would be signed out", undefined, []],
])("a dashboard page that %s", async (_what, token, expected) => {
  const page = {
    convexToken: Promise.resolve(token),
    earlyQueries: listed,
    query: { stream: new ReadableStream({ start: (stream) => stream.close() }) },
  };

  await router.options.hydrate?.(page);

  expect(router.options.context.earlyQueries.map(({ name }) => name)).toEqual(expected);
});
