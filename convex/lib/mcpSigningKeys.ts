import type { GenericEndpointContext } from "@better-auth/core";
import type { Jwk, JwtOptions } from "better-auth/plugins/jwt";
import * as Data from "effect/Data";
import * as Result from "effect/Result";
import { z } from "zod";
import { shouldNeverHappen } from "@/shared/defects";
import { parseJson } from "@/shared/json";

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

function serializedJwkField(schema: z.ZodType) {
  return z.string().refine((value) => {
    const json = parseJson(value);

    return Result.isSuccess(json) && schema.safeParse(json.success).success;
  });
}

const staticStoredKeys = z
  .array(
    storedKeys.element.extend({
      publicKey: serializedJwkField(z.looseObject({})),
      privateKey: serializedJwkField(z.string()),
    }),
  )
  .min(1);

const STATIC_JWKS_RECOVERY =
  "Restore a known-good key array, or unset JWKS before running authKeys:getLatestJwks.";

type StoredKey = z.infer<typeof storedKeys>[number];

/** Failure returned when MCP signing keys from the `JWKS` environment variable or the `jwks` store cannot be read. */
export class McpSigningKeysError extends Data.TaggedError("McpSigningKeysError")<{
  readonly operation: "readStaticJwks" | "readStoredJwks" | "createStoredJwk";
  readonly reason: "InvalidJson" | "InvalidShape";
  readonly message: string;
  readonly cause: unknown;
}> {}

function toSigningKey({ id, publicKey, privateKey, createdAt, expiresAt }: StoredKey): Jwk {
  const key: Jwk = { id, publicKey, privateKey, createdAt, alg: SIGNING_ALG };

  if (expiresAt) key.expiresAt = expiresAt;

  return key;
}

function signingKeys(keys: ReadonlyArray<StoredKey>): Jwk[] {
  return keys.flatMap((key) => (!key.alg || key.alg === SIGNING_ALG ? [toSigningKey(key)] : []));
}

function signingKeysFrom(
  operation: McpSigningKeysError["operation"],
  parsed: z.ZodSafeParseResult<StoredKey[]>,
  message: string,
): Result.Result<Jwk[], McpSigningKeysError> {
  if (!parsed.success) {
    return Result.fail(
      new McpSigningKeysError({ operation, reason: "InvalidShape", message, cause: parsed.error }),
    );
  }

  return Result.succeed(signingKeys(parsed.data));
}

const STORED_KEYS_MESSAGE =
  "MCP signing keys in the jwks table have an unexpected shape. Rotate the keys with authKeys:rotateKeys.";

async function storedSigningKeys(ctx: GenericEndpointContext): Promise<Jwk[]> {
  const rows = await ctx.context.adapter.findMany({ model: "jwks" });

  return Result.getOrThrow(
    signingKeysFrom("readStoredJwks", storedKeys.safeParse(rows), STORED_KEYS_MESSAGE),
  );
}

async function createStoredSigningKey(
  key: Omit<Jwk, "id">,
  ctx: GenericEndpointContext,
): Promise<Jwk> {
  const created = await ctx.context.adapter.create({
    model: "jwks",
    data: { ...key, createdAt: new Date() },
  });

  const [signingKey] = Result.getOrThrow(
    signingKeysFrom("createStoredJwk", storedKeys.safeParse([created]), STORED_KEYS_MESSAGE),
  );

  if (!signingKey) shouldNeverHappen(`The new signing key was not stored as ${SIGNING_ALG}`);

  return signingKey;
}

/**
 * Parses the `JWKS` environment variable into its RS256 signing keys.
 *
 * @returns The keys, or `McpSigningKeysError` whose message names `JWKS` and leaves out its value when it is not JSON or does not list at least one signing key.
 */
export function parseStaticJwks(staticJwks: string): Result.Result<Jwk[], McpSigningKeysError> {
  return Result.flatMap(
    Result.mapError(
      parseJson(staticJwks),
      (cause) =>
        new McpSigningKeysError({
          operation: "readStaticJwks",
          reason: "InvalidJson",
          message: `JWKS is not valid JSON. ${STATIC_JWKS_RECOVERY}`,
          cause,
        }),
    ),
    (json) =>
      signingKeysFrom(
        "readStaticJwks",
        staticStoredKeys.safeParse(json),
        `JWKS does not list signing keys with id, createdAt, a publicKey JSON object and an encrypted privateKey JSON string. ${STATIC_JWKS_RECOVERY}`,
      ),
  );
}

/**
 * Builds the Better Auth JWT signing-key adapter from a static JWKS JSON string or the database-backed `jwks` store, filtering to RS256 keys.
 * The adapter's `getJwks` and `createJwk` reject with `McpSigningKeysError` when a stored key has an unexpected shape, as Better Auth's adapter contract requires.
 *
 * @returns The adapter, or `McpSigningKeysError` when `staticJwks` is not JSON or does not list signing keys.
 */
export function mcpSigningKeys(
  staticJwks: string | undefined,
): Result.Result<NonNullable<JwtOptions["adapter"]>, McpSigningKeysError> {
  if (!staticJwks) {
    return Result.succeed({ getJwks: storedSigningKeys, createJwk: createStoredSigningKey });
  }

  return Result.map(parseStaticJwks(staticJwks), (keys) => ({
    getJwks: () => Promise.resolve(keys),
    createJwk: () =>
      shouldNeverHappen(
        "Rotate the static JWKS with authKeys:rotateKeys instead of creating a key",
      ),
  }));
}
