import * as Data from "effect/Data";
import * as Result from "effect/Result";
import { z } from "zod";
import { components } from "@/convex/_generated/api";
import type { MutationCtx } from "@/convex/_generated/server";
import { shouldNeverHappen } from "@/shared/defects";

const CREDENTIAL_PROVIDER_ID = "credential";

const authDocSchema = z.object({ _id: z.string() });

const sessionDeletionPageSchema = z.object({ isDone: z.boolean() });

const SESSION_DELETION_PAGE_SIZE = 100;

const authUserSchema = z.object({ _id: z.string(), emailVerified: z.boolean() });

/** Failure returned when an existing single sign-on user for an email has not verified it. */
export class UnverifiedSsoEmailError extends Data.TaggedError("UnverifiedSsoEmailError")<{
  readonly operation: "upsertAuthUser";
  readonly reason: "UnverifiedEmail";
  readonly authUserId: string;
  readonly message: string;
}> {}

function componentResult<T>(parsed: z.ZodSafeParseResult<T>, operation: string): T {
  if (parsed.success) return parsed.data;

  const paths = parsed.error.issues.map((issue) => issue.path.join(".") || "(root)");

  return shouldNeverHappen(
    `Better Auth ${operation} returned an unexpected shape at ${paths.join(", ")}`,
  );
}

/** Trims surrounding whitespace and lowercases an email address for canonical lookup and storage. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Returns the Better Auth user ID for `email`, creating a verified user if absent.
 *
 * @returns The user ID, or `UnverifiedSsoEmailError` when an existing single sign-on user for `email` has an unverified address.
 * @throws {Error} A defect when the Better Auth component returns a user in an unexpected shape.
 */
export async function upsertAuthUser(
  ctx: MutationCtx,
  email: string,
  name: string,
): Promise<Result.Result<string, UnverifiedSsoEmailError>> {
  const existing = componentResult(
    authUserSchema.nullable().safeParse(
      await ctx.runQuery(components.betterAuth.adapter.findOne, {
        model: "user",
        where: [{ field: "email", value: email }],
      }),
    ),
    "user findOne",
  );

  if (existing && !existing.emailVerified) {
    return Result.fail(
      new UnverifiedSsoEmailError({
        operation: "upsertAuthUser",
        reason: "UnverifiedEmail",
        authUserId: existing._id,
        message:
          "A single sign-on user with this email has not verified it. Use another email, or verify it in the identity provider and sign in again first.",
      }),
    );
  }

  if (existing) return Result.succeed(existing._id);

  const now = Date.now();

  const created = componentResult(
    authDocSchema.safeParse(
      await ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: "user",
          data: { email, name, emailVerified: true, createdAt: now, updatedAt: now },
        },
      }),
    ),
    "user create",
  );

  return Result.succeed(created._id);
}

async function revokeAuthSessions(ctx: MutationCtx, authUserId: string): Promise<void> {
  let isDone = false;

  while (!isDone) {
    const page = componentResult(
      sessionDeletionPageSchema.safeParse(
        await ctx.runMutation(components.betterAuth.adapter.deleteMany, {
          input: { model: "session", where: [{ field: "userId", value: authUserId }] },
          paginationOpts: { cursor: null, numItems: SESSION_DELETION_PAGE_SIZE },
        }),
      ),
      "session deleteMany",
    );

    isDone = page.isDone;
  }
}

/**
 * Sets or updates the credential password hash for `authUserId`, revoking existing sessions on update.
 *
 * @throws {Error} A defect when the Better Auth component returns an account or session page in an unexpected shape.
 */
export async function setCredentialPassword(
  ctx: MutationCtx,
  authUserId: string,
  passwordHash: string,
): Promise<void> {
  const where = [
    { field: "userId" as const, value: authUserId },
    { field: "providerId" as const, value: CREDENTIAL_PROVIDER_ID, connector: "AND" as const },
  ];

  const existing = componentResult(
    authDocSchema
      .nullable()
      .safeParse(
        await ctx.runQuery(components.betterAuth.adapter.findOne, { model: "account", where }),
      ),
    "account findOne",
  );

  const now = Date.now();

  if (existing) {
    await ctx.runMutation(components.betterAuth.adapter.updateOne, {
      input: { model: "account", update: { password: passwordHash, updatedAt: now }, where },
    });
    await revokeAuthSessions(ctx, authUserId);

    return;
  }

  await ctx.runMutation(components.betterAuth.adapter.create, {
    input: {
      model: "account",
      data: {
        accountId: authUserId,
        providerId: CREDENTIAL_PROVIDER_ID,
        userId: authUserId,
        password: passwordHash,
        createdAt: now,
        updatedAt: now,
      },
    },
  });
}
