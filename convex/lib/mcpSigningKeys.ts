import type { GenericEndpointContext } from "@better-auth/core";
import type { Jwk, JwtOptions } from "better-auth/plugins/jwt";
import { z } from "zod";
import { shouldNeverHappen } from "@/shared/defects";

const SIGNING_ALG = "RS256";

const timestamp = z.union([z.number(), z.string(), z.date()]).transform((value) => new Date(value));

const storedKeys = z.array(
  z.object({
    id: z.string(),
    publicKey: z.string(),
    privateKey: z.string(),
    createdAt: timestamp,
    expiresAt: timestamp.nullish(),
    alg: z.string().nullish(),
  }),
);

type StoredKey = z.infer<typeof storedKeys>[number];

function toSigningKey({ id, publicKey, privateKey, createdAt, expiresAt }: StoredKey): Jwk {
  const key: Jwk = { id, publicKey, privateKey, createdAt, alg: SIGNING_ALG };

  if (expiresAt) key.expiresAt = expiresAt;

  return key;
}

function signingKeys(keys: ReadonlyArray<StoredKey>): Jwk[] {
  return keys.flatMap((key) => (!key.alg || key.alg === SIGNING_ALG ? [toSigningKey(key)] : []));
}

async function storedSigningKeys(ctx: GenericEndpointContext): Promise<Jwk[]> {
  return signingKeys(storedKeys.parse(await ctx.context.adapter.findMany({ model: "jwks" })));
}

async function createStoredSigningKey(
  key: Omit<Jwk, "id">,
  ctx: GenericEndpointContext,
): Promise<Jwk> {
  const created = await ctx.context.adapter.create({
    model: "jwks",
    data: { ...key, createdAt: new Date() },
  });

  const [signingKey] = signingKeys(storedKeys.parse([created]));

  if (!signingKey) shouldNeverHappen(`The new signing key was not stored as ${SIGNING_ALG}`);

  return signingKey;
}

/** Builds the Better Auth JWT signing-key adapter from a static JWKS JSON string or the database-backed `jwks` store, filtering to RS256 keys. */
export function mcpSigningKeys(staticJwks: string | undefined): NonNullable<JwtOptions["adapter"]> {
  if (!staticJwks) return { getJwks: storedSigningKeys, createJwk: createStoredSigningKey };

  const keys = signingKeys(storedKeys.parse(JSON.parse(staticJwks)));

  return {
    getJwks: () => Promise.resolve(keys),
    createJwk: () => {
      throw new Error("Rotate the static JWKS with auth:rotateKeys instead of creating a key");
    },
  };
}
