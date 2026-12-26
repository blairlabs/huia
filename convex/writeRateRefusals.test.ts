/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { register as registerResend } from "@convex-dev/resend/test";
import { makeFunctionReference } from "convex/server";
import type { Value } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { api } from "@/convex/_generated/api";
import { internalMutation } from "@/convex/_generated/server";
import * as functionGuards from "@/convex/lib/functionGuards";
import * as manualEmails from "@/convex/lib/manualEmails";
import { readRegistrationCounts } from "@/convex/lib/registrationCounts";
import { WRITE_RATE_MESSAGE } from "@/convex/lib/writeConflicts";
import * as registrations from "@/convex/registrations";
import schema from "@/convex/schema";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import {
  insertEvent,
  insertOrganization,
  insertVerificationCode,
} from "@/convex/test/huiaFixtures.testHelper";
import { itemAt } from "@/shared/item-at-test-helper";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);

const DAY_MS = 24 * 60 * 60 * 1000;

const EMAIL = "ana@example.com";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
  vi.stubEnv("APP_URL", "https://tickets.example.com");
  vi.stubEnv("RESEND_API_KEY", "re_fixture");
  vi.stubGlobal("fetch", fetchMock);

  fetchMock.mockResolvedValue(Response.json({ id: "resend-1" }));
});

afterEach(() => {
  fetchMock.mockReset();
  vi.useRealTimers();
});

/** The app's modules, with every mutation that registering and its confirmation email run refusing its first `times` runs before it does anything, as Convex does while a deployment is writing too much. */
function modulesRefusingWrites(times: number) {
  const refusals: string[] = [];

  function refusing(path: string) {
    let runs = 0;

    return internalMutation({
      handler: async (ctx, args: Record<string, Value>): Promise<Value> => {
        runs += 1;

        if (runs <= times) {
          refusals.push(path);

          throw new Error(
            "Too many writes per second. Your deployment is limited to 4 MiB bytes written per second. Reduce your write rate or upgrade to a larger deployment.",
          );
        }

        return await ctx.runMutation(
          makeFunctionReference<"mutation", Record<string, Value>, Value>(`accepting/${path}`),
          args,
        );
      },
    });
  }

  const guards = {
    ...functionGuards,
    verifySubmissionCode: refusing("lib/functionGuards:verifySubmissionCode"),
  };

  const refusingRegistrations = {
    ...registrations,
    completeRegistration: refusing("registrations:completeRegistration"),
  };

  const refusingEmails = { ...manualEmails, claim: refusing("lib/manualEmails:claim") };

  const refusingModules = {
    ...modules,
    "./accepting/lib/functionGuards.ts": async () => await Promise.resolve(functionGuards),
    "./accepting/registrations.ts": async () => await Promise.resolve(registrations),
    "./accepting/lib/manualEmails.ts": async () => await Promise.resolve(manualEmails),
    "./lib/functionGuards.ts": async () => await Promise.resolve(guards),
    "./registrations.ts": async () => await Promise.resolve(refusingRegistrations),
    "./lib/manualEmails.ts": async () => await Promise.resolve(refusingEmails),
  };

  return { refusals, refusingModules };
}

/** Moves the faked timers on until `work` settles. Loading a function's module takes real time, so its retry timers can start after `vi.runAllTimersAsync` has run out of timers. */
async function settle<T>(work: Promise<T>): Promise<PromiseSettledResult<T>> {
  const progress = { settled: false };

  const outcome = Promise.allSettled([work]).finally(() => {
    progress.settled = true;
  });

  while (!progress.settled) await vi.advanceTimersByTimeAsync(50);

  return itemAt(await outcome, 0);
}

async function setUp(refusalsPerMutation: number) {
  const { refusals, refusingModules } = modulesRefusingWrites(refusalsPerMutation);
  const t = convexTest(schema, refusingModules);
  registerRateLimiter(t);
  registerResend(t);

  const event = await t.run(async (ctx) => {
    const organization = await insertOrganization(ctx);
    const inserted = await insertEvent(ctx, { orgId: organization._id });

    await ctx.db.patch("events", inserted._id, { startDate: Date.now() + 30 * DAY_MS });

    return inserted;
  });

  const code = await insertVerificationCode(t, { eventSlug: event.slug, email: EMAIL });

  const register = async () =>
    await t.action(api.registrations.register, {
      eventSlug: event.slug,
      attendeeName: "Ana Ngata",
      attendeeEmail: EMAIL,
      answers: {},
      ...code,
    });

  const stored = async () =>
    await t.run(async (ctx) => ({
      registrations: (await ctx.db.query("registrations").take(5)).length,
      tickets: (await ctx.db.query("tickets").take(5)).length,
      registeredCount: (await readRegistrationCounts(ctx, event._id)).registeredCount,
    }));

  return { t, refusals, register, stored };
}

test("someone registering while Convex refuses writes gets one registration, ticket and email", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  const { t, refusals, register, stored } = await setUp(2);

  expect(await settle(register())).toMatchObject({
    status: "fulfilled",
    value: { kind: "registered" },
  });

  expect(await settle(t.finishAllScheduledFunctions(vi.runOnlyPendingTimers))).toMatchObject({
    status: "fulfilled",
  });

  expect(await stored()).toEqual({ registrations: 1, tickets: 1, registeredCount: 1 });
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(refusals).toEqual([
    "lib/functionGuards:verifySubmissionCode",
    "lib/functionGuards:verifySubmissionCode",
    "registrations:completeRegistration",
    "registrations:completeRegistration",
    "lib/manualEmails:claim",
    "lib/manualEmails:claim",
  ]);
});

test("someone registering while Convex refuses every write is told to try again, and nothing is stored", async () => {
  vi.useFakeTimers();

  const { register, stored } = await setUp(Number.POSITIVE_INFINITY);

  expect(await settle(register())).toMatchObject({
    status: "rejected",
    reason: { data: WRITE_RATE_MESSAGE },
  });

  expect(await stored()).toEqual({ registrations: 0, tickets: 0, registeredCount: 0 });
  expect(fetchMock).not.toHaveBeenCalled();
});
