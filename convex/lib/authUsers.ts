import { ConvexError } from "convex/values";
import { z } from "zod";
import { components } from "@/convex/_generated/api";
import type { MutationCtx } from "@/convex/_generated/server";

const CREDENTIAL_PROVIDER_ID = "credential";

const authDocSchema = z.object({ _id: z.string() });

const sessionDeletionPageSchema = z.object({ isDone: z.boolean() });

const SESSION_DELETION_PAGE_SIZE = 100;

const authUserSchema = z.object({ _id: z.string(), emailVerified: z.boolean() });

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function upsertAuthUser(
  ctx: MutationCtx,
  email: string,
  name: string,
): Promise<string> {
  const existing = authUserSchema.nullable().parse(
    await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: "user",
      where: [{ field: "email", value: email }],
    }),
  );

  if (existing && !existing.emailVerified) {
    throw new ConvexError(
      `Someone signed in as ${email} through single sign-on without a verified email. Use another email, or verify it in your identity provider and sign in again first.`,
    );
  }

  if (existing) return existing._id;

  const now = Date.now();

  const created = authDocSchema.parse(
    await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: "user",
        data: { email, name, emailVerified: true, createdAt: now, updatedAt: now },
      },
    }),
  );

  return created._id;
}

async function revokeAuthSessions(ctx: MutationCtx, authUserId: string): Promise<void> {
  let isDone = false;

  while (!isDone) {
    const page = sessionDeletionPageSchema.parse(
      await ctx.runMutation(components.betterAuth.adapter.deleteMany, {
        input: { model: "session", where: [{ field: "userId", value: authUserId }] },
        paginationOpts: { cursor: null, numItems: SESSION_DELETION_PAGE_SIZE },
      }),
    );

    isDone = page.isDone;
  }
}

export async function setCredentialPassword(
  ctx: MutationCtx,
  authUserId: string,
  passwordHash: string,
): Promise<void> {
  const where = [
    { field: "userId" as const, value: authUserId },
    { field: "providerId" as const, value: CREDENTIAL_PROVIDER_ID, connector: "AND" as const },
  ];

  const existing = authDocSchema
    .nullable()
    .parse(await ctx.runQuery(components.betterAuth.adapter.findOne, { model: "account", where }));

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
