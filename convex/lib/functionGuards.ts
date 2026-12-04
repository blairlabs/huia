import { v } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalMutation, internalQuery } from "@/convex/_generated/server";
import { requireMemberActionContextData, type MemberActionContext } from "@/convex/lib/auth";
import { requirePublicEventBySlug } from "@/convex/lib/events";
import {
  checkVerificationCode,
  type VerificationCodeRejected,
} from "@/convex/lib/verificationCodes";
import { mcpScopeValidator } from "@/shared/mcp";
import { permissionValidator } from "@/shared/permissions";

export type ResolvedTicket = {
  ticket: Doc<"tickets">;
  registration: Doc<"registrations">;
  event: Doc<"events">;
};

export type VerifiedSubmissionContext = {
  eventId: Id<"events">;
  email: string;
  verificationCodeId: Id<"verificationCodes">;
};

export type SubmissionCodeVerification =
  | ({ kind: "verified" } & VerifiedSubmissionContext)
  | VerificationCodeRejected;

const callerAccessValidator = v.union(mcpScopeValidator, v.literal("session-only"));

export const requireMemberActionContext = internalQuery({
  args: { permission: permissionValidator, access: callerAccessValidator },
  handler: async (ctx, { permission, access }): Promise<MemberActionContext> =>
    await requireMemberActionContextData(ctx, permission, access),
});

export const resolveTicketByAccessToken = internalQuery({
  args: { accessToken: v.string() },
  handler: async (ctx, { accessToken }): Promise<ResolvedTicket | null> => {
    const ticket = await ctx.db
      .query("tickets")
      .withIndex("by_access_token", (q) => q.eq("accessToken", accessToken))
      .unique();

    if (!ticket) return null;

    const [registration, event] = await Promise.all([
      ctx.db.get("registrations", ticket.registrationId),
      ctx.db.get("events", ticket.eventId),
    ]);

    if (!registration || !event) return null;

    return { ticket, registration, event };
  },
});

export const verifySubmissionCode = internalMutation({
  args: {
    eventSlug: v.string(),
    email: v.string(),
    code: v.string(),
    request: v.string(),
  },
  handler: async (ctx, args): Promise<SubmissionCodeVerification> => {
    const { event } = await requirePublicEventBySlug(ctx, args.eventSlug);

    const check = await checkVerificationCode(ctx, {
      eventId: event._id,
      email: args.email,
      code: args.code,
      request: args.request,
    });

    if (check.kind === "code-rejected") return check;

    return {
      kind: "verified",
      eventId: event._id,
      email: args.email,
      verificationCodeId: check.verificationCodeId,
    };
  },
});
