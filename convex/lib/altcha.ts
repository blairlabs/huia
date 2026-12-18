import { createChallenge, randomInt, verifySolution } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/web/pbkdf2";
import type { Challenge } from "altcha-lib/types";
import { ConvexError } from "convex/values";
import { z } from "zod";
import type { MutationCtx } from "@/convex/_generated/server";
import { randomToken } from "@/shared/random-token";

/** Lifetime in milliseconds before an issued ALTCHA proof-of-work challenge expires. */
export const ALTCHA_CHALLENGE_TTL_MS = 5 * 60 * 1000;

const ALTCHA_ALGORITHM = "PBKDF2/SHA-256";
const ALTCHA_COST = 5_000;
const ALTCHA_COUNTER_MIN = 2_500;
const ALTCHA_COUNTER_MAX = 5_000;
const ALTCHA_FAILED = "The spam check failed. Wait for it to finish, then try again.";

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

function parseAltchaPayload(payload: string) {
  try {
    return altchaPayloadSchema.parse(JSON.parse(atob(payload)));
  } catch {
    return null;
  }
}

/** Decodes and verifies a base64 ALTCHA solution payload, rejecting expired or replayed nonces and recording used nonces. */
export async function verifyAltchaPayload(ctx: MutationCtx, payload: string): Promise<void> {
  const parsed = parseAltchaPayload(payload);

  if (!parsed) throw new ConvexError(ALTCHA_FAILED);

  const result = await verifySolution({
    challenge: parsed.challenge,
    solution: parsed.solution,
    deriveKey,
    ...(await altchaSecrets(ctx)),
  });

  if (result.expired) {
    throw new ConvexError("The spam check expired. Wait for it to finish again, then try again.");
  }

  if (!result.verified) throw new ConvexError(ALTCHA_FAILED);

  const { nonce, expiresAt } = parsed.challenge.parameters;

  const used = await ctx.db
    .query("usedAltchaChallenges")
    .withIndex("by_nonce", (q) => q.eq("nonce", nonce))
    .first();

  if (used) throw new ConvexError(ALTCHA_FAILED);

  await ctx.db.insert("usedAltchaChallenges", { nonce, expiresAt: expiresAt * 1000 });
}
