"use node";

import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import { ConvexError, v } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { internalAction } from "@/convex/_generated/server";
import type { ActionCtx } from "@/convex/_generated/server";
import { renderBroadcastEmail } from "@/convex/communications/emails/broadcast";
import { runConvexAction } from "@/convex/lib/actionRuntime";
import type { EmailBrand } from "@/convex/lib/emailBrand";
import type { MemberContext } from "@/convex/lib/auth";
import { memberAction } from "@/convex/lib/functions";
import { isEmailConfigured, queueEmail } from "@/convex/lib/resend";
import type { SendEmailError } from "@/convex/lib/resend";
import { EmailConfigError } from "@/convex/lib/resendErrors";
import { richTextContent } from "@/shared/rich-text";
import type { RichTextContent } from "@/shared/rich-text";
import { parseOrThrow, validationError } from "@/convex/lib/zodMutations";
import { campaignBodyError, campaignSubjectSchema } from "@/shared/campaigns";
import { casesHandled } from "@/shared/defects";
import { annotateLogFields } from "@/shared/effect-line-logger";
import { sendAttemptIdSchema } from "@/shared/send-attempt-id";
import { errorLogFields } from "@/shared/error-log-fields";
import type { LogFields } from "@/shared/log-line";
import type { EmailSuppressionReason } from "@/shared/email-suppression";
import { buildTestVariableMap, buildVariableMap, interpolate } from "@/shared/template-variables";

type BatchSendData = NonNullable<
  FunctionReturnType<typeof internal.communications.campaignDispatch.batchSendData>
>;

type Recipient = BatchSendData["recipients"][number];

async function renderRecipient(data: BatchSendData, recipient: Recipient) {
  const vars = buildVariableMap(recipient.registration, data.fields);
  const subject = interpolate(data.subject, vars);

  const html = await renderBroadcastEmail({
    subject,
    body: data.body,
    vars,
    brand: data.brand,
    eventName: data.eventName,
  });

  return {
    deliveryId: recipient.deliveryId,
    toAddress: recipient.registration.attendeeEmail,
    subject,
    html,
    replyTo: data.contactEmail,
  };
}

const MAX_RENDER_ROUNDS = 3;

function failDeliveries(
  ctx: ActionCtx,
  deliveryIds: Id<"emailDeliveries">[],
  error: string,
): Effect.Effect<void> {
  return Effect.promise(() =>
    ctx.runMutation(internal.communications.campaignDispatch.failDeliveries, {
      deliveryIds,
      error,
    }),
  ).pipe(Effect.asVoid);
}

type RenderedEmail = Awaited<ReturnType<typeof renderRecipient>>;

/** HTML bytes per hand-off mutation: the Resend component stores each email's HTML, and this keeps the transaction well under Convex's 16 MiB write limit even for long Campaign bodies. */
const HAND_OFF_HTML_BYTES = 4 * 1024 * 1024;

/** Splits rendered emails into hand-off chunks of at most `HAND_OFF_HTML_BYTES` of HTML; a typical batch of 100 is one chunk. */
function handOffChunks(emails: RenderedEmail[]): RenderedEmail[][] {
  const chunks: RenderedEmail[][] = [];
  let chunk: RenderedEmail[] = [];
  let chunkBytes = 0;

  for (const email of emails) {
    const bytes = new TextEncoder().encode(email.html).byteLength;

    if (chunk.length > 0 && chunkBytes + bytes > HAND_OFF_HTML_BYTES) {
      chunks.push(chunk);
      chunk = [];
      chunkBytes = 0;
    }

    chunk.push(email);
    chunkBytes += bytes;
  }

  if (chunk.length > 0) chunks.push(chunk);

  return chunks;
}

/** Answers a defect as a `defect` result holding it as an `Error`, so one recipient cannot stop the batch. */
function catchRecipientDefect<A>(effect: Effect.Effect<A>) {
  return effect.pipe(
    Effect.catchDefect((defect) =>
      Effect.succeed({
        kind: "defect" as const,
        defect:
          defect instanceof Error
            ? defect
            : new Error("Campaign email batch encountered a defect", { cause: defect }),
      }),
    ),
  );
}

/** Renders one recipient's email, answering `defect` instead of dying. */
function renderRecipientEmail(data: BatchSendData, recipient: Recipient) {
  return catchRecipientDefect(
    Effect.promise(() => renderRecipient(data, recipient)).pipe(
      Effect.map((email) => ({ kind: "rendered" as const, email })),
    ),
  );
}

/** Hands off rendered emails in one mutation, answering `defect` instead of dying; the defect rolls back every email in the call. */
function enqueueEmails(ctx: ActionCtx, campaignId: Id<"emailCampaigns">, emails: RenderedEmail[]) {
  return catchRecipientDefect(
    Effect.promise(() =>
      ctx.runMutation(internal.communications.campaignDispatch.enqueueDeliveries, {
        campaignId,
        emails,
      }),
    ).pipe(Effect.map(({ staleDeliveryIds }) => ({ kind: "enqueued" as const, staleDeliveryIds }))),
  );
}

/** Logs a recipient's defect and fails its delivery. */
const failDefectiveRecipient = Effect.fnUntraced(function* (
  ctx: ActionCtx,
  deliveryId: Id<"emailDeliveries">,
  defect: Error,
) {
  yield* Effect.logError("Campaign email could not be queued", {
    deliveryId,
    ...errorLogFields(defect),
  } satisfies LogFields);
  yield* failDeliveries(ctx, [deliveryId], "Send failed");
});

/**
 * Hands off one chunk of rendered emails in a single mutation. If one email's defect rolls the chunk back, hands off each email alone so only that email's delivery fails.
 *
 * @returns The deliveries to render again, and the first defect to rethrow once the batch is done.
 */
const handOffChunk = Effect.fnUntraced(function* (
  ctx: ActionCtx,
  campaignId: Id<"emailCampaigns">,
  chunk: RenderedEmail[],
) {
  const chunkResult = yield* enqueueEmails(ctx, campaignId, chunk);

  switch (chunkResult.kind) {
    case "enqueued":
      return { staleDeliveryIds: chunkResult.staleDeliveryIds, firstDefect: undefined };
    case "defect":
      break;
    default:
      return casesHandled(chunkResult);
  }

  const staleDeliveryIds: Id<"emailDeliveries">[] = [];
  let firstDefect: Error | undefined;

  for (const email of chunk) {
    const emailResult = yield* enqueueEmails(ctx, campaignId, [email]);

    switch (emailResult.kind) {
      case "enqueued":
        staleDeliveryIds.push(...emailResult.staleDeliveryIds);
        break;
      case "defect":
        firstDefect ??= emailResult.defect;
        yield* failDefectiveRecipient(ctx, email.deliveryId, emailResult.defect);
        break;
      default:
        casesHandled(emailResult);
    }
  }

  return { staleDeliveryIds, firstDefect };
});

/**
 * Renders and enqueues every delivery in a Campaign batch, handing off the rendered emails in one mutation per chunk.
 *
 * @throws Dies with the first recipient's defect after trying every recipient, or with the rejection when loading the batch or failing a delivery rejects.
 */
const queueBatchEmails = Effect.fn("queueBatchEmails")(
  function* (
    ctx: ActionCtx,
    campaignId: Id<"emailCampaigns">,
    deliveryIds: Id<"emailDeliveries">[],
  ) {
    if (!isEmailConfigured()) {
      yield* Effect.logError(
        "Campaign emails were not sent because email delivery is not configured. Set RESEND_API_KEY on Convex.",
        { emailsNotSent: deliveryIds.length } satisfies LogFields,
      );

      return yield* failDeliveries(ctx, deliveryIds, "Email delivery is not configured");
    }

    let firstDefect: Error | undefined;
    let remaining = deliveryIds;

    for (let round = 0; round < MAX_RENDER_ROUNDS && remaining.length > 0; round += 1) {
      const batch = remaining;

      const data = yield* Effect.promise(() =>
        ctx.runQuery(internal.communications.campaignDispatch.batchSendData, {
          campaignId,
          deliveryIds: batch,
        }),
      );

      if (!data) {
        yield* failDeliveries(ctx, remaining, "Event no longer available");

        break;
      }

      const rendered: RenderedEmail[] = [];

      for (const recipient of data.recipients) {
        const result = yield* renderRecipientEmail(data, recipient);

        switch (result.kind) {
          case "rendered":
            rendered.push(result.email);
            break;
          case "defect":
            firstDefect ??= result.defect;
            yield* failDefectiveRecipient(ctx, recipient.deliveryId, result.defect);
            break;
          default:
            casesHandled(result);
        }
      }

      const stale: Id<"emailDeliveries">[] = [];

      for (const chunk of handOffChunks(rendered)) {
        const handedOff = yield* handOffChunk(ctx, campaignId, chunk);

        stale.push(...handedOff.staleDeliveryIds);
        firstDefect ??= handedOff.firstDefect;
      }

      remaining = stale;
    }

    if (firstDefect !== undefined) return yield* Effect.die(firstDefect);
  },
  (program, _ctx, campaignId) => program.pipe(annotateLogFields({ campaignId })),
);

/**
 * Render and enqueue a batch of Campaign emails, retrying up to three rounds when a Participant's email changes mid-flight and always finishing the batch.
 *
 * @throws The rejection from finishing the batch if there is one, because an unfinished batch stops the Campaign; otherwise the first recipient's defect.
 */
export const sendBatch = internalAction({
  args: {
    campaignId: v.id("emailCampaigns"),
    batchNumber: v.number(),
    deliveryIds: v.array(v.id("emailDeliveries")),
  },
  handler: async (ctx, { campaignId, batchNumber, deliveryIds }) => {
    await runConvexAction(
      Effect.gen(function* () {
        const queued = yield* Effect.exit(queueBatchEmails(ctx, campaignId, deliveryIds));

        yield* Effect.promise(() =>
          ctx.runMutation(internal.communications.campaignDispatch.finishCampaignBatch, {
            campaignId,
            batchNumber,
          }),
        );

        yield* queued;
      }),
      casesHandled,
    );
  },
});

type PreparedTestSend =
  | { kind: "event-not-found" }
  | { kind: "event-not-public" }
  | { kind: "suppressed"; reason: EmailSuppressionReason }
  | { kind: "rate-limited" }
  | { kind: "org-missing" }
  | {
      kind: "ready";
      eventName: string;
      contactEmail: string | null;
      brand: EmailBrand;
      fields: { key: string; label: string }[];
    };

type SendTestResult =
  | { status: "sent"; to: string }
  | { status: "suppressed"; reason: EmailSuppressionReason; to: string };

const EMAIL_NOT_CONFIGURED_MESSAGE =
  "Email delivery is not configured. Ask the person who runs Huia to set it up.";

/** Failure returned when a test Campaign email is refused before it is sent; `message` is shown to the member. */
class CampaignTestRefusedError extends Data.TaggedError("CampaignTestRefusedError")<{
  readonly operation: "sendCampaignTest";
  readonly reason: "EventNotFound" | "EventNotPublic" | "RateLimited" | "OrgMissing";
  readonly eventId: Id<"events">;
  readonly message: string;
}> {}

type CampaignTestSend = {
  eventId: Id<"events">;
  subject: string;
  body: RichTextContent;
  testId: string;
};

const sendCampaignTest = Effect.fn("sendCampaignTest")(function* (
  ctx: ActionCtx & Pick<MemberContext, "org" | "user">,
  { eventId, subject: subjectTemplate, body, testId }: CampaignTestSend,
): Effect.fn.Return<SendTestResult, CampaignTestRefusedError | SendEmailError> {
  const refused = (reason: CampaignTestRefusedError["reason"], message: string) =>
    Effect.fail(
      new CampaignTestRefusedError({ operation: "sendCampaignTest", reason, eventId, message }),
    );

  if (!isEmailConfigured()) {
    return yield* new EmailConfigError({
      operation: "sendCampaignTest",
      reason: "TransportNotConfigured",
      message: "Test campaign email could not be sent because email delivery is not configured.",
    });
  }

  const prepared: PreparedTestSend = yield* Effect.promise(() =>
    ctx.runMutation(internal.communications.campaigns.prepareTestSend, {
      eventId,
      orgId: ctx.org._id,
      userId: ctx.user._id,
      toAddress: ctx.user.email,
      testId,
    }),
  );

  switch (prepared.kind) {
    case "event-not-found":
      return yield* refused(
        "EventNotFound",
        "Event not found. Reload the page and check it still exists.",
      );
    case "event-not-public":
      return yield* refused("EventNotPublic", "Publish the event before emailing participants");
    case "rate-limited":
      return yield* refused(
        "RateLimited",
        "You've sent too many test emails. Try again in a few minutes.",
      );
    case "org-missing":
      return yield* refused("OrgMissing", "Organisation not found. Reload the page and try again.");
    case "suppressed":
      return { status: "suppressed", reason: prepared.reason, to: ctx.user.email };
    case "ready":
      break;
    default:
      return casesHandled(prepared);
  }

  const vars = buildTestVariableMap(
    { name: ctx.user.name, email: ctx.user.email },
    prepared.fields,
  );

  const subject = `[Test] ${interpolate(subjectTemplate, vars)}`;

  const html = yield* Effect.promise(() =>
    renderBroadcastEmail({
      subject,
      body,
      vars,
      brand: prepared.brand,
      eventName: prepared.eventName,
    }),
  );

  const sent = yield* queueEmail(ctx, {
    to: ctx.user.email,
    toName: ctx.user.name,
    replyTo: prepared.contactEmail,
    subject,
    html,
    seed: { purpose: "campaign-test", eventId, userId: ctx.user._id, testId },
  });

  return "suppressed" in sent
    ? { status: "suppressed", reason: sent.suppressed, to: ctx.user.email }
    : { status: "sent", to: ctx.user.email };
});

/**
 * Render and send a `[Test]` Campaign email to the requesting member's address after validating permissions, rate limits, and address suppression. A retry with the same `testId` neither sends a second email nor spends a second rate-limit slot.
 *
 * @throws {ConvexError} When an argument is invalid, the test is refused, or the email cannot be queued.
 */
export const sendTest = memberAction({
  permission: "campaigns:manage",
  args: {
    eventId: v.id("events"),
    subject: v.string(),
    body: richTextContent,
    testId: v.string(),
  },
  handler: async (ctx, args): Promise<SendTestResult> => {
    const testId = parseOrThrow(sendAttemptIdSchema, args.testId);
    const subject = parseOrThrow(campaignSubjectSchema, args.subject);
    const bodyError = campaignBodyError(args.body);

    if (bodyError) throw validationError(["body"], bodyError);

    return await runConvexAction(
      sendCampaignTest(ctx, { eventId: args.eventId, subject, body: args.body, testId }).pipe(
        Effect.catchTags({
          CampaignTestRefusedError: (error) => Effect.succeed(new ConvexError(error.message)),
          ResendProviderRejectedError: ({ operation, reason }) =>
            Effect.logError(
              "Test campaign email could not be queued. Check the logged reason and the Resend dashboard.",
              { eventId: args.eventId, operation, reason } satisfies LogFields,
            ).pipe(
              Effect.as(
                new ConvexError<string>("Could not send the test email. Try again shortly."),
              ),
            ),
        }),
      ),
      Match.valueTags({
        EmailConfigError: () => new ConvexError(EMAIL_NOT_CONFIGURED_MESSAGE),
      }),
    );
  },
});
