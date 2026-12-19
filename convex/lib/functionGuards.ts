import { v } from "convex/values";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { internalMutation, internalQuery } from "@/convex/_generated/server";
import { requireMemberActionContextData } from "@/convex/lib/auth";
import type { MemberActionContext } from "@/convex/lib/auth";
import { requirePublicEventBySlug } from "@/convex/lib/events";
import { checkVerificationCode } from "@/convex/lib/verificationCodes";
import type { VerificationCodeRejected } from "@/convex/lib/verificationCodes";
import { mcpScopeValidator } from "@/shared/mcp";
import { permissionValidator } from "@/shared/permissions";

/** Ticket document paired with its owning Registration and Event. */
export type ResolvedTicket = {
  ticket: Doc<"tickets">;
  registration: Doc<"registrations">;
  event: Doc<"events">;
};

/** Event ID, verified email address, and Verification code record ID produced after verifying a public submission's Verification code. */
export type VerifiedSubmissionContext = {
  eventId: Id<"events">;
  email: string;
  verificationCodeId: Id<"verificationCodes">;
};

/** Outcome of checking a public submission's Verification code, either verified context or a rejection message. */
export type SubmissionCodeVerification =
  | ({ kind: "verified" } & VerifiedSubmissionContext)
  | VerificationCodeRejected;

const callerAccessValidator = v.union(mcpScopeValidator, v.literal("session-only"));

/** Internal query enforcing active Membership, permission, and MCP or session access rules for `memberAction`. */
export const requireMemberActionContext = internalQuery({
  args: { permission: permissionValidator, access: callerAccessValidator },
  handler: async (ctx, { permission, access }): Promise<MemberActionContext> =>
    await requireMemberActionContextData(ctx, permission, access),
});

/** Internal query looking up a Ticket, Registration, and Event by Ticket access token, returning `null` if any record is missing. */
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

/** Internal mutation validating a Verification code against a public Event and email before a public submission runs. */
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
