import { ConvexError, v } from "convex/values";
import type { ObjectType, PropertyValidators, Validator, Value } from "convex/values";
import { z } from "zod";
import {
  customAction,
  customCtx,
  customMutation,
  customQuery,
} from "convex-helpers/server/customFunctions";
import { zCustomMutation } from "convex-helpers/server/zod4";
import type {
  ArgsArrayToObject,
  RegisteredAction,
  RegisteredMutation,
  RegisteredQuery,
  ValidatorTypeToReturnType,
} from "convex/server";
import { internal } from "@/convex/_generated/api";
import { action, mutation, query } from "@/convex/_generated/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "@/convex/_generated/server";
import {
  getActiveMembershipForUser,
  getOrganization,
  requireIdentity,
  requireMemberContext,
  requireSessionUser,
  withMemberCapabilities,
} from "@/convex/lib/auth";
import type { MemberActionContext, MemberContext } from "@/convex/lib/auth";
import { auditActor, captureMemberAudit, completeAuditBatch } from "@/convex/lib/auditLog";
import type { MemberAudit } from "@/convex/lib/auditLog";
import { shouldNeverHappen } from "@/shared/defects";
import type { Permission } from "@/shared/permissions";
import type {
  ResolvedTicket,
  SubmissionCodeVerification,
  VerifiedSubmissionContext,
} from "@/convex/lib/functionGuards";
import { assertLocalDeployment, isLocalDeployment } from "@/convex/lib/localMode";
import type { VerificationCodeRejected } from "@/convex/lib/verificationCodes";
import { validationError } from "@/convex/lib/zodMutations";
import { personEmailSchema } from "@/shared/person";
import { verificationCodeSchema } from "@/shared/verification-code";

/** Maximum UTF-16 code units allowed for public identifier arguments and object keys. */
export const PUBLIC_IDENTIFIER_MAX_CHARS = 256;

/** Maximum UTF-16 code units allowed for any single string value in public function arguments. */
export const PUBLIC_STRING_ARG_MAX_CHARS = 10_000;

/** Maximum combined UTF-16 code units across all string values and keys in a public function's arguments. */
export const PUBLIC_ARGS_TOTAL_CHARS = 32_768;

const INPUT_TOO_LONG_MESSAGE = "Input is too long. Shorten what you entered and try again.";

function isStringValue(value: Value | undefined): value is string {
  return typeof value === "string";
}

function isValueRecord(value: Value | undefined): value is Record<string, Value | undefined> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof ArrayBuffer)
  );
}

function countBoundedStrings(value: Value | undefined, total: { chars: number }): void {
  if (value === undefined || value === null) return;

  if (isStringValue(value)) {
    if (value.length > PUBLIC_STRING_ARG_MAX_CHARS) {
      throw new ConvexError(INPUT_TOO_LONG_MESSAGE);
    }

    total.chars += value.length;

    if (total.chars > PUBLIC_ARGS_TOTAL_CHARS) {
      throw new ConvexError(INPUT_TOO_LONG_MESSAGE);
    }

    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) countBoundedStrings(item, total);

    return;
  }

  if (!isValueRecord(value)) return;

  for (const [key, entry] of Object.entries(value)) {
    if (key.length > PUBLIC_IDENTIFIER_MAX_CHARS) {
      throw new ConvexError(INPUT_TOO_LONG_MESSAGE);
    }

    total.chars += key.length;

    if (total.chars > PUBLIC_ARGS_TOTAL_CHARS) {
      throw new ConvexError(INPUT_TOO_LONG_MESSAGE);
    }

    countBoundedStrings(entry, total);
  }
}

/** Recursively verifies that all object keys and string values in public function arguments stay within character limits. */
export function assertPublicStringArgsBounded(args: Record<string, Value | undefined>): void {
  countBoundedStrings(args, { chars: 0 });
}

function assertIdentifierBounded(value: string): void {
  if (value.length > PUBLIC_IDENTIFIER_MAX_CHARS) {
    throw new ConvexError(INPUT_TOO_LONG_MESSAGE);
  }
}

function readArg(args: Record<string, Value | undefined>, field: string): Value | undefined {
  return args[field];
}

function readBoundedIdentifier(args: Record<string, Value | undefined>, field: string): string {
  const value = readArg(args, field);

  if (!isStringValue(value))
    throw new ConvexError(`Invalid ${field}. Reload the page and try again.`);

  assertIdentifierBounded(value);

  return value;
}

type MemberFunctionExtra = {
  permission: Permission;
  sessionOnly?: boolean;
};

/** Convex query builder requiring an active Membership with `extra.permission`, supporting MCP `"read"` scope unless `sessionOnly` is set. */
export const memberQuery = customQuery(
  query,
  customCtx(
    async (ctx, extra: MemberFunctionExtra) =>
      await requireMemberContext(
        ctx,
        extra.permission,
        extra.sessionOnly ? "session-only" : "read",
      ),
  ),
);

const auditedMemberMutationContext = {
  args: {},
  input: async (
    ctx: MutationCtx,
    _args: Record<string, never>,
    extra: MemberFunctionExtra & { audit: MemberAudit | false },
  ) => {
    const member = await requireMemberContext(
      ctx,
      extra.permission,
      extra.sessionOnly ? "session-only" : "manage",
    );

    const { db, commit } = captureMemberAudit(ctx, member, extra.audit || undefined);

    return { ctx: { ...member, db }, args: {}, onSuccess: async () => await commit() };
  },
};

/** Convex mutation builder requiring an active Membership with `extra.permission` and recording an audit entry on success unless `audit` is `false`. */
export const memberMutation = customMutation(mutation, auditedMemberMutationContext);

/** Zod-validated Convex mutation builder requiring an active Membership with `extra.permission` and recording an audit entry unless `audit` is `false`. */
export const zMemberMutation = zCustomMutation(mutation, auditedMemberMutationContext);

const bulkAuditActiveSchema = z.boolean().optional();

/** Audited member mutation builder accepting an optional `auditBatchId` to group bulk edits and complete the batch on success. */
export const bulkMemberMutation = customMutation(mutation, {
  args: { auditBatchId: v.optional(v.id("auditLogOperations")) },
  input: async (ctx, { auditBatchId }, extra: MemberFunctionExtra & { audit: MemberAudit }) => {
    const member = await requireMemberContext(
      ctx,
      extra.permission,
      extra.sessionOnly ? "session-only" : "manage",
    );

    const { db, commit } = captureMemberAudit(ctx, member, extra.audit, auditBatchId);

    return {
      ctx: { ...member, db },
      args: {},
      onSuccess: async ({ args }) => {
        const active = bulkAuditActiveSchema.safeParse(args.active);

        if (!active.success) {
          return shouldNeverHappen(
            "bulkMemberMutation audit expects `active` to be a boolean or absent",
          );
        }

        await commit(active.data);
        await completeAuditBatch(ctx, auditBatchId, auditActor(member));
      },
    };
  },
});

/** Convex action builder resolving an active Membership and capabilities for `extra.permission` via `requireMemberActionContext`. */
export const memberAction = customAction(
  action,
  customCtx(async (ctx, extra: MemberFunctionExtra): Promise<MemberContext> => {
    const member: MemberActionContext = await ctx.runQuery(
      internal.lib.functionGuards.requireMemberActionContext,
      {
        permission: extra.permission,
        access: extra.sessionOnly ? "session-only" : "manage",
      },
    );

    return withMemberCapabilities(member);
  }),
);

/** Convex mutation builder requiring an authenticated caller identity with `"manage"` MCP scope, without requiring a Membership. */
export const authenticatedMutation = customMutation(
  mutation,
  customCtx(async (ctx) => ({ identity: await requireIdentity(ctx, "manage") })),
);

const auditedUserMutationContext = {
  args: {},
  input: async (
    ctx: MutationCtx,
    _args: Record<string, never>,
    extra: { audit: MemberAudit | false },
  ) => {
    const user = await requireSessionUser(ctx);

    if (!extra.audit) return { ctx: { user, db: ctx.db }, args: {} };

    const org = await getOrganization(ctx);
    const membership = org ? await getActiveMembershipForUser(ctx, org._id, user._id) : null;

    if (!org || !membership) return { ctx: { user, db: ctx.db }, args: {} };

    const { db, commit } = captureMemberAudit(
      ctx,
      { org, user, membership, role: membership.role },
      extra.audit,
    );

    return { ctx: { user, db }, args: {}, onSuccess: async () => await commit() };
  },
};

/** Session-only Convex mutation builder requiring a signed-in user record and auditing changes when the user has an active Membership, unless `audit` is `false`. */
export const userMutation = customMutation(mutation, auditedUserMutationContext);

/** Zod-validated session-only Convex mutation builder requiring a signed-in user record and auditing changes when the user has an active Membership, unless `audit` is `false`. */
export const zUserMutation = zCustomMutation(mutation, auditedUserMutationContext);

type LocalDevMutationExtra = {
  message?: string;
};

/** Convex mutation builder that rejects calls outside a local Convex deployment with `extra.message` or a default error. */
export const localDevMutation = customMutation(
  mutation,
  customCtx((_ctx, extra: LocalDevMutationExtra) => {
    assertLocalDeployment(
      extra.message ??
        "This function only runs on a local Convex backend. Set CONVEX_DEPLOYMENT to a local: deployment, or remove it from both the environment and .env.local, then run `pnpm dev` and call it again against that backend.",
    );

    return {};
  }),
);

/** Registers a public Convex query that returns `null` outside a local deployment instead of running the handler. */
export function localDevQuery<ArgsValidator extends PropertyValidators, ReturnValue>(config: {
  args: ArgsValidator;
  handler: (ctx: QueryCtx, args: ObjectType<ArgsValidator>) => Promise<ReturnValue> | ReturnValue;
}): RegisteredQuery<
  "public",
  ArgsArrayToObject<[ObjectType<ArgsValidator>]>,
  Promise<ReturnValue | null>
> {
  return query({
    args: v.object(config.args),
    handler: async (ctx, args): Promise<ReturnValue | null> => {
      if (!isLocalDeployment()) return null;

      return await config.handler(ctx, args);
    },
  });
}

/** Registers a public Convex query that enforces `assertPublicStringArgsBounded` before invoking the handler. */
export function publicQuery<ArgsValidator extends PropertyValidators, ReturnValue>(config: {
  args: ArgsValidator;
  returns: Validator<ReturnValue, "required", string>;
  handler: (
    ctx: QueryCtx,
    args: ObjectType<ArgsValidator>,
  ) => ValidatorTypeToReturnType<ReturnValue>;
}): RegisteredQuery<"public", ArgsArrayToObject<[ObjectType<ArgsValidator>]>, Promise<ReturnValue>>;
export function publicQuery<ArgsValidator extends PropertyValidators, ReturnValue>(config: {
  args: ArgsValidator;
  handler: (ctx: QueryCtx, args: ObjectType<ArgsValidator>) => Promise<ReturnValue> | ReturnValue;
}): RegisteredQuery<"public", ArgsArrayToObject<[ObjectType<ArgsValidator>]>, Promise<ReturnValue>>;
export function publicQuery<ArgsValidator extends PropertyValidators, ReturnValue>(config: {
  args: ArgsValidator;
  returns?: Validator<ReturnValue, "required", string>;
  handler: (
    ctx: QueryCtx,
    args: ObjectType<ArgsValidator>,
  ) => ValidatorTypeToReturnType<ReturnValue>;
}): RegisteredQuery<
  "public",
  ArgsArrayToObject<[ObjectType<ArgsValidator>]>,
  Promise<ReturnValue>
> {
  const argsValidator = v.object(config.args);

  if (config.returns === undefined) {
    return query({
      args: argsValidator,
      handler: async (ctx, args) => {
        assertPublicStringArgsBounded(args);

        return await config.handler(ctx, args);
      },
    });
  }

  return query({
    args: argsValidator,
    returns: config.returns,
    handler: async (ctx, args) => {
      assertPublicStringArgsBounded(args);

      return await config.handler(ctx, args);
    },
  });
}

/** Registers a public Convex mutation that enforces `assertPublicStringArgsBounded` before invoking the handler. */
export function publicMutation<ArgsValidator extends PropertyValidators, ReturnValue>(config: {
  args: ArgsValidator;
  returns: Validator<ReturnValue, "required", string>;
  handler: (
    ctx: MutationCtx,
    args: ObjectType<ArgsValidator>,
  ) => ValidatorTypeToReturnType<ReturnValue>;
}): RegisteredMutation<
  "public",
  ArgsArrayToObject<[ObjectType<ArgsValidator>]>,
  Promise<ReturnValue>
>;
export function publicMutation<ArgsValidator extends PropertyValidators, ReturnValue>(config: {
  args: ArgsValidator;
  handler: (
    ctx: MutationCtx,
    args: ObjectType<ArgsValidator>,
  ) => Promise<ReturnValue> | ReturnValue;
}): RegisteredMutation<
  "public",
  ArgsArrayToObject<[ObjectType<ArgsValidator>]>,
  Promise<ReturnValue>
>;
export function publicMutation<ArgsValidator extends PropertyValidators, ReturnValue>(config: {
  args: ArgsValidator;
  returns?: Validator<ReturnValue, "required", string>;
  handler: (
    ctx: MutationCtx,
    args: ObjectType<ArgsValidator>,
  ) => ValidatorTypeToReturnType<ReturnValue>;
}): RegisteredMutation<
  "public",
  ArgsArrayToObject<[ObjectType<ArgsValidator>]>,
  Promise<ReturnValue>
> {
  const argsValidator = v.object(config.args);

  if (config.returns === undefined) {
    return mutation({
      args: argsValidator,
      handler: async (ctx, args) => {
        assertPublicStringArgsBounded(args);

        return await config.handler(ctx, args);
      },
    });
  }

  return mutation({
    args: argsValidator,
    returns: config.returns,
    handler: async (ctx, args) => {
      assertPublicStringArgsBounded(args);

      return await config.handler(ctx, args);
    },
  });
}

/** Registers a public Convex action that enforces `assertPublicStringArgsBounded` before invoking the handler. */
export function publicAction<ArgsValidator extends PropertyValidators, ReturnValue>(config: {
  args: ArgsValidator;
  returns: Validator<ReturnValue, "required", string>;
  handler: (
    ctx: ActionCtx,
    args: ObjectType<ArgsValidator>,
  ) => ValidatorTypeToReturnType<ReturnValue>;
}): RegisteredAction<
  "public",
  ArgsArrayToObject<[ObjectType<ArgsValidator>]>,
  Promise<ReturnValue>
>;
export function publicAction<ArgsValidator extends PropertyValidators, ReturnValue>(config: {
  args: ArgsValidator;
  handler: (ctx: ActionCtx, args: ObjectType<ArgsValidator>) => Promise<ReturnValue> | ReturnValue;
}): RegisteredAction<
  "public",
  ArgsArrayToObject<[ObjectType<ArgsValidator>]>,
  Promise<ReturnValue>
>;
export function publicAction<ArgsValidator extends PropertyValidators, ReturnValue>(config: {
  args: ArgsValidator;
  returns?: Validator<ReturnValue, "required", string>;
  handler: (
    ctx: ActionCtx,
    args: ObjectType<ArgsValidator>,
  ) => ValidatorTypeToReturnType<ReturnValue>;
}): RegisteredAction<
  "public",
  ArgsArrayToObject<[ObjectType<ArgsValidator>]>,
  Promise<ReturnValue>
> {
  const argsValidator = v.object(config.args);

  if (config.returns === undefined) {
    return action({
      args: argsValidator,
      handler: async (ctx, args) => {
        assertPublicStringArgsBounded(args);

        return await config.handler(ctx, args);
      },
    });
  }

  return action({
    args: argsValidator,
    returns: config.returns,
    handler: async (ctx, args) => {
      assertPublicStringArgsBounded(args);

      return await config.handler(ctx, args);
    },
  });
}

/** Convex query builder taking a bounded `accessToken` string and injecting the matching `ticket` document (or `null`) into context. */
export const ticketQuery = customQuery(query, {
  args: { accessToken: v.string() },
  input: async (ctx, { accessToken }) => {
    assertIdentifierBounded(accessToken);

    const ticket = await ctx.db
      .query("tickets")
      .withIndex("by_access_token", (q) => q.eq("accessToken", accessToken))
      .unique();

    return { ctx: { ticket }, args: {} };
  },
});

/** Convex action builder taking a bounded `accessToken` string and injecting the resolved Ticket, Registration, and Event into context. */
export const ticketAction = customAction(action, {
  args: { accessToken: v.string() },
  input: async (
    ctx,
    { accessToken },
  ): Promise<{ ctx: ResolvedTicket; args: Record<string, never> }> => {
    assertIdentifierBounded(accessToken);

    const resolved: ResolvedTicket | null = await ctx.runQuery(
      internal.lib.functionGuards.resolveTicketByAccessToken,
      { accessToken },
    );

    if (!resolved)
      throw new ConvexError("Ticket not found. Check the ticket link in your confirmation email.");

    return { ctx: resolved, args: {} };
  },
});

type VerifiedSubmissionValidators = {
  eventSlug: ReturnType<typeof v.string>;
  verificationCode: ReturnType<typeof v.string>;
  verificationRequest: ReturnType<typeof v.string>;
};

type VerifiedSubmissionActionCtx = ActionCtx & { verified: VerifiedSubmissionContext };

/** Registers a public action that validates email and Verification code inputs, verifies the code without consuming it, and passes `verified` context to the handler. */
export function verifiedSubmissionAction<
  ArgsValidator extends PropertyValidators & VerifiedSubmissionValidators,
  Result,
>(config: {
  args: ArgsValidator;
  emailArg: keyof ArgsValidator & string;
  handler: (ctx: VerifiedSubmissionActionCtx, args: ObjectType<ArgsValidator>) => Promise<Result>;
}): RegisteredAction<
  "public",
  ArgsArrayToObject<[ObjectType<ArgsValidator>]>,
  Promise<Result | VerificationCodeRejected>
> {
  return action({
    args: v.object(config.args),
    handler: async (ctx, args): Promise<Result | VerificationCodeRejected> => {
      assertPublicStringArgsBounded(args);
      const eventSlug = readBoundedIdentifier(args, "eventSlug");
      const verificationCode = readBoundedIdentifier(args, "verificationCode");
      const verificationRequest = readBoundedIdentifier(args, "verificationRequest");

      const rawEmail = readArg(args, config.emailArg);

      if (!isStringValue(rawEmail)) {
        throw validationError([config.emailArg], "Enter a valid email address.");
      }

      const parsedEmail = personEmailSchema.safeParse(rawEmail);

      if (!parsedEmail.success) {
        throw validationError(
          [config.emailArg],
          parsedEmail.error.issues[0]?.message ?? "Enter a valid email address.",
        );
      }

      const parsedCode = verificationCodeSchema.safeParse(verificationCode);

      if (!parsedCode.success) {
        throw validationError(
          ["verificationCode"],
          parsedCode.error.issues[0]?.message ??
            "Invalid verification code. Enter the code from your email.",
        );
      }

      const check: SubmissionCodeVerification = await ctx.runMutation(
        internal.lib.functionGuards.verifySubmissionCode,
        {
          eventSlug,
          email: parsedEmail.data,
          code: parsedCode.data,
          request: verificationRequest,
        },
      );

      if (check.kind === "code-rejected") return check;

      return await config.handler(
        {
          ...ctx,
          verified: {
            eventId: check.eventId,
            email: check.email,
            verificationCodeId: check.verificationCodeId,
          },
        },
        args,
      );
    },
  });
}
