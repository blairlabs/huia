import { createChallenge, randomInt, verifySolution } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/web/pbkdf2";
import type { Challenge } from "altcha-lib/types";
import * as Data from "effect/Data";
import * as Result from "effect/Result";
import { z } from "zod";
import type { MutationCtx } from "@/convex/_generated/server";
import { parseJson } from "@/shared/json";
import { randomToken } from "@/shared/random-token";

/** Lifetime in milliseconds before an issued ALTCHA proof-of-work challenge expires. */
export const ALTCHA_CHALLENGE_TTL_MS = 5 * 60 * 1000;

const ALTCHA_ALGORITHM = "PBKDF2/SHA-256";
const ALTCHA_COST = 5_000;
const ALTCHA_COUNTER_MIN = 2_500;
const ALTCHA_COUNTER_MAX = 5_000;
const BASE64_PAYLOAD = /^(?:[\d+/A-Za-z]{4})*(?:[\d+/A-Za-z]{2}(?:==)?|[\d+/A-Za-z]{3}=?)?$/u;

const altchaPayloadSchema = z.object({
  challenge: z.object({
    parameters: z.object({
      algorithm: z.string(),
      nonce: z.string(),
      salt: z.string(),
      cost: z.number(),
      keyLength: z.number(),
      keyPrefix: z.string(),
      keySignature: z.string().optional(),
      expiresAt: z.number(),
    }),
    signature: z.string(),
  }),
  solution: z.object({
    counter: z.number(),
    derivedKey: z.string(),
    time: z.number().optional(),
  }),
});

/** Derives the HMAC signature and derived-key signature secrets for `altcha-lib` from a root secret. */
export function altchaSecretsFor(hmacSecret: string) {
  return {
    hmacSignatureSecret: hmacSecret,
    hmacKeySignatureSecret: `${hmacSecret}:derived-key`,
  };
}

async function altchaSecrets(ctx: MutationCtx) {
  const stored = await ctx.db.query("altchaSecrets").first();

  if (stored) return altchaSecretsFor(stored.hmacSecret);

  const hmacSecret = randomToken(32);
  await ctx.db.insert("altchaSecrets", { hmacSecret });

  return altchaSecretsFor(hmacSecret);
}

/** Creates a signed PBKDF2/SHA-256 ALTCHA challenge expiring after `ALTCHA_CHALLENGE_TTL_MS` using the persisted HMAC secret. */
export async function createAltchaChallenge(ctx: MutationCtx): Promise<Challenge> {
  return await createChallenge({
    algorithm: ALTCHA_ALGORITHM,
    cost: ALTCHA_COST,
    counter: randomInt(ALTCHA_COUNTER_MAX, ALTCHA_COUNTER_MIN),
    deriveKey,
    expiresAt: Math.floor((Date.now() + ALTCHA_CHALLENGE_TTL_MS) / 1000),
    ...(await altchaSecrets(ctx)),
  });
}

type AltchaPayload = z.infer<typeof altchaPayloadSchema>;

/** Failure returned when an ALTCHA solution payload is not base64 JSON in the solution shape. */
export class AltchaPayloadError extends Data.TaggedError("AltchaPayloadError")<{
  readonly operation: "parseAltchaPayload";
  readonly reason: "InvalidEncoding" | "InvalidJson" | "InvalidShape";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Failure returned when a well-formed ALTCHA solution has expired, does not verify, or was already used. */
export class AltchaVerificationError extends Data.TaggedError("AltchaVerificationError")<{
  readonly operation: "verifyAltchaPayload";
  readonly reason: "Expired" | "Unverified" | "Replayed";
  readonly message: string;
}> {}

function parseAltchaPayload(payload: string): Result.Result<AltchaPayload, AltchaPayloadError> {
  if (!BASE64_PAYLOAD.test(payload)) {
    return Result.fail(
      new AltchaPayloadError({
        operation: "parseAltchaPayload",
        reason: "InvalidEncoding",
        message: "The ALTCHA payload is not base64. Submit the payload the ALTCHA widget produced.",
      }),
    );
  }

  const json = Result.mapError(
    parseJson(atob(payload)),
    (cause) =>
      new AltchaPayloadError({
        operation: "parseAltchaPayload",
        reason: "InvalidJson",
        message: "The ALTCHA payload is not JSON. Submit the payload the ALTCHA widget produced.",
        cause,
      }),
  );

  return Result.flatMap(json, (value) => {
    const parsed = altchaPayloadSchema.safeParse(value);

    if (parsed.success) return Result.succeed(parsed.data);

    return Result.fail(
      new AltchaPayloadError({
        operation: "parseAltchaPayload",
        reason: "InvalidShape",
        message:
          "The ALTCHA payload is not a challenge and solution. Submit the payload the ALTCHA widget produced.",
        cause: parsed.error,
      }),
    );
  });
}

function altchaRejected(reason: AltchaVerificationError["reason"], message: string) {
  return Result.fail(
    new AltchaVerificationError({ operation: "verifyAltchaPayload", reason, message }),
  );
}

/**
 * Decodes and verifies a base64 ALTCHA solution payload, recording its nonce so it cannot be used again.
 *
 * @returns Nothing once the nonce is recorded, `AltchaPayloadError` when the payload is not a base64 JSON challenge and solution, or `AltchaVerificationError` when the challenge expired, the solution does not verify, or the nonce was already used.
 * @throws {Error} A defect when altcha-lib rejects the stored HMAC secret or cannot derive the key.
 */
export async function verifyAltchaPayload(
  ctx: MutationCtx,
  payload: string,
): Promise<Result.Result<void, AltchaPayloadError | AltchaVerificationError>> {
  const parsed = parseAltchaPayload(payload);

  if (Result.isFailure(parsed)) return Result.fail(parsed.failure);

  const { challenge, solution } = parsed.success;

  const result = await verifySolution({
    challenge,
    solution,
    deriveKey,
    ...(await altchaSecrets(ctx)),
  });

  if (result.expired) {
    return altchaRejected(
      "Expired",
      "The ALTCHA challenge expired. Solve a new challenge and retry.",
    );
  }

  if (!result.verified) {
    return altchaRejected(
      "Unverified",
      "The ALTCHA solution does not match its signed challenge. Solve a new challenge and retry.",
    );
  }

  const { nonce, expiresAt } = challenge.parameters;

  const used = await ctx.db
    .query("usedAltchaChallenges")
    .withIndex("by_nonce", (q) => q.eq("nonce", nonce))
    .first();

  if (used) {
    return altchaRejected(
      "Replayed",
      "The ALTCHA challenge was already used. Solve a new challenge and retry.",
    );
  }

  await ctx.db.insert("usedAltchaChallenges", { nonce, expiresAt: expiresAt * 1000 });

  return Result.void;
}
