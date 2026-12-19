import { hashPassword } from "better-auth/crypto";
import { ConvexError, v } from "convex/values";
import { Match, Result } from "effect";
import { z } from "zod";
import { internal } from "@/convex/_generated/api";
import { env, internalAction, internalMutation, internalQuery } from "@/convex/_generated/server";
import { normalizeEmail, setCredentialPassword, upsertAuthUser } from "@/convex/lib/authUsers";
import { grantAdminMembership } from "@/convex/lib/memberships";
import { applyIdentity, ensureOrg } from "@/convex/lib/users";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@/shared/auth";

const adminArgs = z.object({
  email: z.string().transform(normalizeEmail).pipe(z.email()),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  name: z.string().trim().min(1).max(200),
});

/** Internal action that validates Admin credentials, hashes the password, and saves the Admin user and Membership. */
export const createAdmin = internalAction({
  args: { email: v.string(), password: v.string(), name: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const parsed = adminArgs.safeParse(args);

    if (!parsed.success) {
      throw new ConvexError(
        `Enter a valid email and a password of ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`,
      );
    }

    const { email, password, name } = parsed.data;

    await ctx.runMutation(internal.setup.saveAdmin, {
      email,
      name,
      passwordHash: await hashPassword(password),
    });

    return null;
  },
});

/** Internal mutation that upserts the Better Auth credential user, syncs the app user, and grants an Admin Membership on the Organisation. */
export const saveAdmin = internalMutation({
  args: { email: v.string(), name: v.string(), passwordHash: v.string() },
  returns: v.null(),
  handler: async (ctx, { email, name, passwordHash }) => {
    const authUser = await upsertAuthUser(ctx, email, name);

    if (Result.isFailure(authUser)) {
      throw Match.valueTags(authUser.failure, {
        UnverifiedSsoEmailError: () =>
          new ConvexError(
            `Someone signed in as ${email} through single sign-on without a verified email. Use another email, or verify it in your identity provider and sign in again first.`,
          ),
      });
    }

    const authUserId = authUser.success;
    await setCredentialPassword(ctx, authUserId, passwordHash);

    const userId = await applyIdentity(ctx, {
      subject: authUserId,
      email,
      name,
      pictureUrl: undefined,
    });

    await grantAdminMembership(ctx, await ensureOrg(ctx), userId);

    return null;
  },
});

/** Internal query returning the deployment's Convex cloud and site URLs from environment variables. */
export const deploymentUrls = internalQuery({
  args: {},
  returns: v.object({ cloudUrl: v.string(), siteUrl: v.string() }),
  handler: () => ({ cloudUrl: env.CONVEX_CLOUD_URL, siteUrl: env.CONVEX_SITE_URL }),
});
