import {
  type Infer,
  ConvexError,
  v,
  type ObjectType,
  type PropertyValidators,
  type Validator,
  type Value,
} from "convex/values";
import type { Id } from "@/convex/_generated/dataModel";
import type { auditFilterKind } from "@/shared/audit-log";
import { paymentFilterLabels, paymentFilterSchema } from "@/shared/payments";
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
import {
  action,
  mutation,
  query,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from "@/convex/_generated/server";
import {
  getActiveMembershipForUser,
  getOrganization,
  requireIdentity,
  requireMemberContext,
  requireUser,
  withMemberCapabilities,
  type MemberActionContext,
  type MemberContext,
} from "@/convex/lib/auth";
import {
  appendAuditEntry,
  auditActor,
  captureMemberAudit,
  completeAuditBatch,
  type MemberAudit,
} from "@/convex/lib/auditLog";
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

export const PUBLIC_IDENTIFIER_MAX_CHARS = 256;
export const PUBLIC_STRING_ARG_MAX_CHARS = 10_000;
export const PUBLIC_ARGS_TOTAL_CHARS = 32_768;

const INPUT_TOO_LONG_MESSAGE = "Input is too long";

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

  if (!isStringValue(value)) throw new ConvexError(`Invalid ${field}`);

  assertIdentifierBounded(value);

  return value;
}

type MemberFunctionExtra = {
  permission: Permission;
};

export const memberQuery = customQuery(
  query,
  customCtx(
    async (ctx, extra: MemberFunctionExtra) => await requireMemberContext(ctx, extra.permission),
  ),
);

const auditedMemberMutationContext = {
  args: {},
  input: async (
    ctx: MutationCtx,
    _args: Record<string, never>,
    extra: MemberFunctionExtra & { audit: MemberAudit | false },
  ) => {
    const member = await requireMemberContext(ctx, extra.permission);

    const { db, commit } = captureMemberAudit(ctx, member, extra.audit || undefined);

    return { ctx: { ...member, db }, args: {}, onSuccess: async () => await commit() };
  },
};

export const memberMutation = customMutation(mutation, auditedMemberMutationContext);

export const zMemberMutation = zCustomMutation(mutation, auditedMemberMutationContext);

export const bulkMemberMutation = customMutation(mutation, {
  args: { auditBatchId: v.optional(v.id("auditLogOperations")) },
  input: async (ctx, { auditBatchId }, extra: MemberFunctionExtra & { audit: MemberAudit }) => {
    const member = await requireMemberContext(ctx, extra.permission);

    const { db, commit } = captureMemberAudit(ctx, member, extra.audit, auditBatchId);

    return {
      ctx: { ...member, db },
      args: {},
      onSuccess: async ({ args }) => {
        await commit(z.boolean().optional().parse(args.active));
        await completeAuditBatch(ctx, auditBatchId, auditActor(member), "batch");
      },
    };
  },
});

const auditDate = z.number().min(-8.64e15).max(8.64e15);

const csvExportAuditArgs = z.object({
  eventId: z.string().optional(),
  filter: z.string().optional(),
  filters: z
    .object({
      actor: z.string().optional(),
      action: z.string().optional(),
      event: z.string().optional(),
      term: z.string().optional(),
      from: auditDate.optional(),
      until: auditDate.optional(),
    })
    .optional(),
});

const csvExportPage = z.object({ isDone: z.boolean() });
const csvExportSelectedRows = z.array(z.object({ _id: z.string() }));

type CsvExportAuditConfig = MemberFunctionExtra & {
  exportLabel: string;
  selected?: true;
};

async function auditFilterLabel(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  kind: Infer<typeof auditFilterKind>,
  value: string | undefined,
) {
  if (!value) return undefined;

  const option = await ctx.db
    .query("auditLogFilterValues")
    .withIndex("by_org_and_kind_and_value_and_label", (q) =>
      q.eq("orgId", orgId).eq("kind", kind).eq("value", value),
    )
    .first();

  return option?.label;
}

export const csvExportMutation = customMutation(mutation, {
  args: { exportId: v.optional(v.id("auditLogOperations")) },
  input: async (ctx, { exportId }, extra: CsvExportAuditConfig) => {
    const member = await requireMemberContext(ctx, extra.permission);

    return {
      ctx: { ...member, exportId },
      args: {},
      onSuccess: async ({ args, result }) => {
        const auditArgs = csvExportAuditArgs.parse(args);
        const scopeInput = new TextEncoder().encode(JSON.stringify(auditArgs));
        const scope = new Uint8Array(await crypto.subtle.digest("SHA-256", scopeInput)).join(",");
        const requestedEvent = auditArgs.eventId ?? auditArgs.filters?.event;
        const eventId = requestedEvent ? ctx.db.normalizeId("events", requestedEvent) : null;
        const event = eventId ? await ctx.db.get("events", eventId) : null;

        if (auditArgs.eventId && event?.orgId !== member.org._id) return;

        const [actorLabel, actionLabel, eventLabel] = await Promise.all([
          auditFilterLabel(ctx, member.org._id, "actor", auditArgs.filters?.actor),
          auditFilterLabel(ctx, member.org._id, "action", auditArgs.filters?.action),
          auditFilterLabel(ctx, member.org._id, "event", auditArgs.filters?.event),
        ]);

        const details = [
          { field: "Scope", after: extra.selected ? "Selected records" : "All matching records" },
        ];

        if (actorLabel) details.push({ field: "Person filter", after: actorLabel });

        if (actionLabel) details.push({ field: "Action filter", after: actionLabel });

        const eventFilterLabel = event?.orgId === member.org._id ? event.name : eventLabel;

        if (auditArgs.filters?.event && eventFilterLabel)
          details.push({ field: "Event filter", after: eventFilterLabel });

        if (auditArgs.filters?.term) details.push({ field: "Search filter", after: "Applied" });

        if (auditArgs.filters?.from !== undefined)
          details.push({ field: "From", after: String(auditArgs.filters.from) });

        if (auditArgs.filters?.until !== undefined)
          details.push({ field: "Until (exclusive)", after: String(auditArgs.filters.until) });

        const status = paymentFilterSchema.safeParse(auditArgs.filter);

        if (status.success)
          details.push({ field: "Status filter", after: paymentFilterLabels[status.data] });

        const targets = extra.selected
          ? csvExportSelectedRows
              .parse(result)
              .map(({ _id }) => ({ id: _id, label: "Exported record", changes: [] }))
          : [];

        await appendAuditEntry(
          ctx,
          auditActor(member),
          `Prepared ${extra.selected ? "selected " : ""}${extra.exportLabel} CSV`,
          targets,
          event?.orgId === member.org._id || eventLabel ? (eventId ?? undefined) : undefined,
          exportId,
          { details, eventName: eventLabel, groupedTargets: Boolean(extra.selected), scope },
        );

        if (extra.selected) {
          await completeAuditBatch(ctx, exportId, auditActor(member), "batch");

          return;
        }

        const { isDone } = csvExportPage.parse(result);

        await completeAuditBatch(ctx, exportId, auditActor(member), isDone ? "last-page" : "page");
      },
    };
  },
});

export const memberAction = customAction(
  action,
  customCtx(async (ctx, extra: MemberFunctionExtra): Promise<MemberContext> => {
    const member: MemberActionContext = await ctx.runQuery(
      internal.lib.functionGuards.requireMemberActionContext,
      { permission: extra.permission },
    );

    return withMemberCapabilities(member);
  }),
);

export const authenticatedMutation = customMutation(
  mutation,
  customCtx(async (ctx) => ({ identity: await requireIdentity(ctx) })),
);

const auditedUserMutationContext = {
  args: {},
  input: async (
    ctx: MutationCtx,
    _args: Record<string, never>,
    extra: { audit: MemberAudit | false },
  ) => {
    const user = await requireUser(ctx);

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

export const userMutation = customMutation(mutation, auditedUserMutationContext);

export const zUserMutation = zCustomMutation(mutation, auditedUserMutationContext);

type LocalDevMutationExtra = {
  message?: string;
};

export const localDevMutation = customMutation(
  mutation,
  customCtx((_ctx, extra: LocalDevMutationExtra) => {
    assertLocalDeployment(extra.message ?? "This function only runs on a local Convex backend");

    return {};
  }),
);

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

    if (!resolved) throw new ConvexError("Ticket not found");

    return { ctx: resolved, args: {} };
  },
});

type VerifiedSubmissionValidators = {
  eventSlug: ReturnType<typeof v.string>;
  verificationCode: ReturnType<typeof v.string>;
  verificationRequest: ReturnType<typeof v.string>;
};

type VerifiedSubmissionActionCtx = ActionCtx & { verified: VerifiedSubmissionContext };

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
        throw validationError([config.emailArg], "A valid email is required");
      }

      const parsedEmail = personEmailSchema.safeParse(rawEmail);

      if (!parsedEmail.success) {
        throw validationError(
          [config.emailArg],
          parsedEmail.error.issues[0]?.message ?? "A valid email is required",
        );
      }

      const parsedCode = verificationCodeSchema.safeParse(verificationCode);

      if (!parsedCode.success) {
        throw validationError(
          ["verificationCode"],
          parsedCode.error.issues[0]?.message ?? "Invalid verification code",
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
