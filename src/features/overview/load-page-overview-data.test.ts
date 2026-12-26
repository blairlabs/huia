import type { Value } from "convex/values";
import { Redacted } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import type { MockInstance } from "vite-plus/test";
import { z } from "zod";
import { serverLogLines } from "@/lib/server-log-test-helper";

vi.stubEnv("VITE_APP_URL", "https://huia.example");

vi.stubEnv("VITE_CONVEX_URL", "https://happy-animal-123.convex.cloud");

const { loadPageOverviewData } = await import("@/features/overview/load-page-overview-data");

const USER = "users:current";
const ACCESS = "memberships:current";
const ORG = "organizations:get";
const WORKING_SET = "events/queries:workingSetForOrg";
const DAILY = "analytics:dailyRegistrationsForOrg";

const ANSWERS = new Map<string, Value>([
  [
    USER,
    {
      _id: "user",
      subject: "auth-user",
      avatarStorageId: "avatar",
      email: "ana@example.com",
      name: "Ana Moana",
    },
  ],
  [ACCESS, { kind: "member", role: "admin" }],
  [
    ORG,
    {
      _id: "org",
      name: "Wrenfield Commons",
      timeZone: "Pacific/Auckland",
      links: [{ id: "link", platform: "website", url: "https://wrenfield.example" }],
    },
  ],
  [WORKING_SET, { hasEvents: true, events: [{ _id: "event", name: "Tech Night" }] }],
  [DAILY, [{ day: 0, count: 3 }]],
]);

const convexQueryRequest = z.object({ path: z.string(), args: z.array(z.unknown()) });

type Query = { path: string; args: unknown[]; authorization: string | null };

const answered = (value: Value | undefined) => Response.json({ status: "success", value });

const refused = () =>
  Response.json(
    {
      status: "error",
      errorMessage: "You do not have access to this organisation",
      errorData: "You do not have access to this organisation",
    },
    { status: 560 },
  );

const rejectedToken = () =>
  Response.json({ code: "InvalidAuthHeader", message: "Token expired" }, { status: 401 });

/** Stubs Convex's HTTP query endpoint and returns the queries it was sent. */
function stubConvex(answer: (query: Query) => Response | Promise<Response>) {
  const queries: Query[] = [];

  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);

    const query = {
      ...convexQueryRequest.parse(await request.json()),
      authorization: request.headers.get("authorization"),
    };

    queries.push(query);

    return await answer(query);
  });

  return queries;
}

const load = (token = "a.b.c") => loadPageOverviewData(Promise.resolve(Redacted.make(token)));

let logged: MockInstance<typeof console.warn>;

beforeEach(() => {
  logged = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("the overview page gets the results of its five queries, each asked for with the page's own token", async () => {
  const queries = stubConvex(({ path }) => answered(ANSWERS.get(path)));

  await expect(load()).resolves.toMatchObject({
    user: { name: "Ana Moana" },
    access: { kind: "member", role: "admin" },
    org: { name: "Wrenfield Commons" },
    workingSet: { hasEvents: true, events: [{ name: "Tech Night" }] },
    dailyRegistrations: { days: [{ day: 0, count: 3 }] },
  });
  expect(queries.map(({ path }) => path).toSorted()).toEqual([...ANSWERS.keys()].toSorted());
  expect(new Set(queries.map(({ authorization }) => authorization))).toEqual(
    new Set(["Bearer a.b.c"]),
  );
  expect(logged).not.toHaveBeenCalled();
});

test("a field the page does not name stays out of its data", async () => {
  const secret = { secret: "s3cret" };

  stubConvex(({ path }) => {
    switch (path) {
      case WORKING_SET:
        return answered({
          ...secret,
          hasEvents: true,
          events: [{ name: "Tech Night", ...secret }],
        });
      case DAILY:
        return answered([{ day: 0, count: 3, ...secret }]);
      case ORG:
        return answered({
          timeZone: "Pacific/Auckland",
          links: [{ id: "link", ...secret }],
          ...secret,
        });
      case ACCESS:
        return answered({ kind: "member", role: "admin", ...secret });
      case USER:
        return answered({ name: "Ana Moana", ...secret });
      default:
        return answered(ANSWERS.get(path));
    }
  });

  const data = JSON.stringify(await load());

  expect(data).toContain("Tech Night");
  expect(data).not.toContain("s3cret");
});

test("the person's auth subject and avatar file id stay out of the page", async () => {
  stubConvex(({ path }) => answered(ANSWERS.get(path)));

  const { user } = (await load()) ?? {};

  expect(user).toMatchObject({ email: "ana@example.com" });
  expect(user).not.toHaveProperty("subject");
  expect(user).not.toHaveProperty("avatarStorageId");
});

test("a signed-out page asks Convex for nothing", async () => {
  const queries = stubConvex(refused);

  await expect(loadPageOverviewData(Promise.resolve(undefined))).resolves.toBeUndefined();
  expect(queries).toEqual([]);
});

test("a page whose token Convex rejects gets no data, with one log line that leaves out the token", async () => {
  stubConvex(rejectedToken);

  await expect(load("expired.token.sig")).resolves.toBeUndefined();

  const lines = serverLogLines(logged);

  expect(lines).toEqual([
    expect.objectContaining({ route: "/dashboard", operation: "loadPageOverviewData" }),
  ]);
  expect(JSON.stringify(lines)).not.toContain("expired.token.sig");
});

test("a person whose Access was removed gets only their own user record, and nothing is logged", async () => {
  stubConvex(({ path }) => {
    if (path === USER) return answered(ANSWERS.get(USER));

    return path === ACCESS ? answered({ kind: "none" }) : refused();
  });

  const { user, access, ...rest } = (await load()) ?? {};

  expect(user).toMatchObject({ email: "ana@example.com" });
  expect(access).toEqual({ kind: "none" });
  expect(Object.values(rest).filter((result) => result !== undefined)).toEqual([]);
  expect(logged).not.toHaveBeenCalled();
});

test.each([
  ["has just lost their Access", () => answered({ kind: "none" })],
  ["has an Access query that failed", () => new Response("boom", { status: 500 })],
])(
  "a person who %s gets only their own record, whatever the other queries found",
  async (_reason, answerAccess) => {
    const queries = stubConvex(({ path }) =>
      path === ACCESS ? answerAccess() : answered(ANSWERS.get(path)),
    );

    const data = await load();

    expect(queries).toHaveLength(ANSWERS.size);
    expect(data?.user).toMatchObject({ name: "Ana Moana" });
    expect(JSON.stringify(data)).not.toMatch(/Wrenfield|Tech Night|count/u);
  },
);

test("a person whose Access query takes over two seconds gets only their own record", async () => {
  vi.useFakeTimers();
  stubConvex(({ path }) => (path === ACCESS ? new Promise(() => {}) : answered(ANSWERS.get(path))));

  const loading = load();
  await vi.advanceTimersByTimeAsync(2000);

  expect(Object.keys((await loading) ?? {}).toSorted()).toEqual(["access", "user"]);
  await expect(loading).resolves.toMatchObject({ user: { name: "Ana Moana" }, access: undefined });
});

test("an admin made a helper between two queries keeps the organisation but gets no drafts or registration totals", async () => {
  stubConvex(({ path }) =>
    answered(path === ACCESS ? { kind: "member", role: "helper" } : ANSWERS.get(path)),
  );

  const data = await load();

  expect(data?.org).toMatchObject({ name: "Wrenfield Commons" });
  expect(data?.workingSet).toBeUndefined();
  expect(data?.dailyRegistrations).toBeUndefined();
});

test("a query that fails is left out and logged, and the page keeps the others", async () => {
  stubConvex(({ path }) =>
    path === WORKING_SET ? new Response("boom", { status: 500 }) : answered(ANSWERS.get(path)),
  );

  const data = await load();

  expect(data?.workingSet).toBeUndefined();
  expect(data).toMatchObject({ org: { name: "Wrenfield Commons" }, dailyRegistrations: {} });
  expect(serverLogLines(logged)).toHaveLength(1);
});

test("an answer the page cannot read leaves it without data instead of breaking it", async () => {
  stubConvex(({ path }) => answered(path === WORKING_SET ? {} : ANSWERS.get(path)));

  await expect(load()).resolves.toBeUndefined();
  expect(serverLogLines(logged)).toHaveLength(1);
});

test("the page stops waiting for a query after two seconds and keeps the others", async () => {
  vi.useFakeTimers();
  stubConvex(({ path }) => (path === DAILY ? new Promise(() => {}) : answered(ANSWERS.get(path))));

  const settled = vi.fn<(data: Awaited<ReturnType<typeof loadPageOverviewData>>) => void>();
  void load().then(settled);

  await vi.advanceTimersByTimeAsync(1999);
  expect(settled).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(1);
  expect(settled).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      org: expect.objectContaining({ name: "Wrenfield Commons" }),
      dailyRegistrations: undefined,
    }),
  );
  expect(serverLogLines(logged)).toHaveLength(1);
});

test("daily registrations are asked for by the day in the organisation's time zone", async () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 0, 15, 11, 30), toFake: ["Date"] });

  const queries = stubConvex(({ path }) => answered(ANSWERS.get(path)));
  const data = await load();
  const today = Date.UTC(2026, 0, 16);

  expect(data?.dailyRegistrations?.today).toBe(today);
  expect(queries).toContainEqual(expect.objectContaining({ path: DAILY, args: [{ today }] }));
});

test("two pages rendered at once each get only their own session's data", async () => {
  const secondAnswered = Promise.withResolvers<void>();

  stubConvex(async ({ path, authorization }) => {
    if (authorization === "Bearer first") await secondAnswered.promise;

    return answered(path === USER ? { name: authorization } : ANSWERS.get(path));
  });

  const firstPage = load("first");
  const second = await load("second");
  secondAnswered.resolve();
  const first = await firstPage;

  expect(first?.user?.name).toBe("Bearer first");
  expect(second?.user?.name).toBe("Bearer second");
});
