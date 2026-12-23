/// <reference types="vite/client" />
import { createChallenge, solveChallenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/web/pbkdf2";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import { Result } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import {
  ALTCHA_CHALLENGE_TTL_MS,
  AltchaPayloadError,
  AltchaVerificationError,
  altchaSecretsFor,
  verifyAltchaPayload,
} from "@/convex/lib/altcha";
import { JsonParseError } from "@/shared/json";
import schema from "@/convex/schema";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

const SECRET = "altcha-test-secret";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-28T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

async function solvedAltcha(): Promise<string> {
  const challenge = await createChallenge({
    algorithm: "PBKDF2/SHA-256",
    cost: 1,
    counter: 3,
    deriveKey,
    expiresAt: Math.floor((Date.now() + ALTCHA_CHALLENGE_TTL_MS) / 1000),
    ...altchaSecretsFor(SECRET),
  });

  return btoa(
    JSON.stringify({ challenge, solution: await solveChallenge({ challenge, deriveKey }) }),
  );
}

type Verified = Awaited<ReturnType<typeof verifyAltchaPayload>>;

async function setUp(hmacSecret = SECRET) {
  const t = convexTest(schema, modules);

  await t.run(async (ctx) => {
    await ctx.db.insert("altchaSecrets", { hmacSecret });
  });

  async function verify(payload: string, check: (verified: Verified) => void = () => {}) {
    await t.run(async (ctx) => {
      check(await verifyAltchaPayload(ctx, payload));
    });
  }

  return { t, verify };
}

function failureOf(verified: Verified) {
  return Result.isFailure(verified) ? verified.failure : null;
}

test("a solved, unused spam check is accepted and its nonce recorded", async () => {
  const { t, verify } = await setUp();

  await verify(await solvedAltcha(), (verified) => {
    expect(verified).toEqual(Result.void);
  });

  expect(
    await t.run(async (ctx) => await ctx.db.query("usedAltchaChallenges").take(2)),
  ).toHaveLength(1);
});

test("a payload that is not base64 JSON in the solution shape is a typed payload error", async () => {
  const { verify } = await setUp();

  await verify("not a payload!", (verified) => {
    expect(failureOf(verified)).toBeInstanceOf(AltchaPayloadError);
    expect(failureOf(verified)).toMatchObject({
      operation: "parseAltchaPayload",
      reason: "InvalidEncoding",
    });
  });

  await verify(btoa("{nope"), (verified) => {
    expect(failureOf(verified)).toMatchObject({ reason: "InvalidJson" });
    expect(failureOf(verified)?.cause).toBeInstanceOf(JsonParseError);
  });

  await verify(btoa(JSON.stringify({ challenge: {} })), (verified) => {
    expect(failureOf(verified)).toMatchObject({ reason: "InvalidShape" });
  });
});

test("an expired, forged or reused spam check is a typed verification error", async () => {
  const { verify } = await setUp();

  const forged = JSON.parse(atob(await solvedAltcha()));
  forged.challenge.parameters.cost = 2;

  await verify(btoa(JSON.stringify(forged)), (verified) => {
    expect(failureOf(verified)).toBeInstanceOf(AltchaVerificationError);
    expect(failureOf(verified)).toMatchObject({
      operation: "verifyAltchaPayload",
      reason: "Unverified",
    });
  });

  const used = await solvedAltcha();
  await verify(used);

  await verify(used, (verified) => {
    expect(failureOf(verified)).toMatchObject({ reason: "Replayed" });
  });

  const expiring = await solvedAltcha();
  vi.advanceTimersByTime(ALTCHA_CHALLENGE_TTL_MS + 1_000);

  await verify(expiring, (verified) => {
    expect(failureOf(verified)).toMatchObject({ reason: "Expired" });
  });
});

test("a broken stored HMAC secret is a defect, not a failed spam check", async () => {
  const { verify } = await setUp("");

  await expect(verify(await solvedAltcha())).rejects.toThrow(
    "hmacSignatureSecret must be a non-empty string",
  );
});
