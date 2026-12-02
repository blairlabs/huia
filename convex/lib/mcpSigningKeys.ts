import type { GenericEndpointContext } from "@better-auth/core";
import type { Jwk, JwtOptions } from "better-auth/plugins/jwt";
import { z } from "zod";

const SIGNING_ALG = "RS256";

const storedKeySchema = z.object({
  id: z.string(),
  publicKey: z.string(),
  privateKey: z.string(),
  createdAt: z.union([z.number(), z.string(), z.date()]),
  expiresAt: z.union([z.number(), z.string(), z.date(), z.null()]).optional(),
  alg: z.string().nullish(),
});

type StoredKey = z.infer<typeof storedKeySchema>;

function toSigningKey(key: StoredKey): Jwk | null {
  if (key.alg && key.alg !== SIGNING_ALG) return null;

  return {
    id: key.id,
    publicKey: key.publicKey,
    privateKey: key.privateKey,
    createdAt: new Date(key.createdAt),
    ...(key.expiresAt == null ? {} : { expiresAt: new Date(key.expiresAt) }),
    alg: SIGNING_ALG,
  };
}

function toSigningKeys(keys: unknown): Jwk[] {
  return z
    .array(storedKeySchema)
    .parse(keys)
    .flatMap((key) => toSigningKey(key) ?? []);
}

async function storedSigningKeys(ctx: GenericEndpointContext): Promise<Jwk[]> {
  return toSigningKeys(await ctx.context.adapter.findMany({ model: "jwks" }));
}

async function createStoredSigningKey(
  key: Omit<Jwk, "id">,
  ctx: GenericEndpointContext,
): Promise<Jwk> {
  const created = await ctx.context.adapter.create({
    model: "jwks",
    data: { ...key, createdAt: new Date() },
  });

  const [signingKey] = toSigningKeys([created]);

  if (!signingKey) throw new Error("The new signing key was not stored as RS256");

  return signingKey;
}

export function mcpSigningKeys(staticJwks: string | undefined): NonNullable<JwtOptions["adapter"]> {
  if (!staticJwks) return { getJwks: storedSigningKeys, createJwk: createStoredSigningKey };

  const keys = toSigningKeys(JSON.parse(staticJwks));

  return {
    getJwks: async () => keys,
    createJwk: () => {
      throw new Error("Rotate the static JWKS with auth:rotateKeys instead of creating a key");
    },
  };
}
