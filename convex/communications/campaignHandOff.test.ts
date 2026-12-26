/// <reference types="vite/client" />
import { register as registerResend } from "@convex-dev/resend/test";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { internal } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  HAND_OFF_HTML_BYTES,
  HAND_OFF_MAX_EMAILS,
  handOffChunker,
} from "@/convex/communications/campaignHandOff";
import { renderBroadcastEmail } from "@/convex/communications/emails/broadcast";
import schema from "@/convex/schema";
import { convexTest } from "@/convex/test/convexTest.testHelper";
import {
  insertAdmin,
  insertEvent,
  insertOrganization,
  insertRegistration,
  richTextDoc,
} from "@/convex/test/huiaFixtures.testHelper";
import { campaignBodyError } from "@/shared/campaigns";
import { itemAt } from "@/shared/item-at-test-helper";
import {
  CAMPAIGN_BODY_MAX_CHARS,
  CAMPAIGN_SUBJECT_MAX_CHARS,
  PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS,
} from "@/shared/limits";
import type { RichTextContent, RichTextNode } from "@/shared/rich-text";
import { buildVariableMap, interpolate } from "@/shared/template-variables";

const modules = import.meta.glob(["/convex/**/*.ts", "!/convex/**/*.test.ts"]);

type RenderedCampaignEmail = {
  deliveryId: Id<"emailDeliveries">;
  toAddress: string;
  subject: string;
  html: string;
  replyTo: string | null;
};

afterEach(() => {
  vi.unstubAllEnvs();
});

type Email = { id: string; html: string };

/** Feeds emails through a chunker the way `sendBatch` does, returning each chunk's ids. */
function chunkIds(emails: Email[], htmlBytes?: number): string[][] {
  const chunker = handOffChunker<Email>({ htmlBytes });
  const chunks: Email[][] = [];

  for (const email of emails) {
    const full = chunker.add(email);

    if (full) chunks.push(full);
  }

  const last = chunker.close();

  if (last) chunks.push(last);

  return chunks.map((chunk) => chunk.map((email) => email.id));
}

function htmlOf(id: string, bytes: number): Email {
  return { id, html: "x".repeat(bytes) };
}

test("emails just under the budget hand off as one chunk", () => {
  expect(chunkIds([htmlOf("a", 4), htmlOf("b", 5)], 10)).toEqual([["a", "b"]]);
});

test("emails exactly at the budget hand off as one chunk", () => {
  expect(chunkIds([htmlOf("a", 5), htmlOf("b", 5)], 10)).toEqual([["a", "b"]]);
});

test("an email that would take a chunk over the budget starts the next chunk", () => {
  expect(chunkIds([htmlOf("a", 5), htmlOf("b", 6), htmlOf("c", 4)], 10)).toEqual([
    ["a"],
    ["b", "c"],
  ]);
});

test("an email over the budget by itself hands off alone, between its neighbours", () => {
  expect(chunkIds([htmlOf("a", 3), htmlOf("big", 11), htmlOf("c", 3)], 10)).toEqual([
    ["a"],
    ["big"],
    ["c"],
  ]);
});

test("the budget counts UTF-8 bytes, not characters", () => {
  const twoByteChars = { id: "é", html: "é".repeat(3) };

  expect(chunkIds([htmlOf("a", 5), twoByteChars], 10)).toEqual([["a"], ["é"]]);
});

test("no emails make no chunk", () => {
  expect(chunkIds([])).toEqual([]);
});

test("the 1 MiB budget keeps four 256 KiB emails together and moves a fifth byte to the next chunk", () => {
  const quarter = 256 * 1024;

  expect(HAND_OFF_HTML_BYTES).toBe(4 * quarter);
  expect(
    chunkIds([
      htmlOf("a", quarter),
      htmlOf("b", quarter),
      htmlOf("c", quarter),
      htmlOf("d", quarter),
      htmlOf("e", 1),
    ]),
  ).toEqual([["a", "b", "c", "d"], ["e"]]);
  expect(chunkIds([htmlOf("under", HAND_OFF_HTML_BYTES - 1), htmlOf("one", 1)])).toEqual([
    ["under", "one"],
  ]);
  expect(chunkIds([htmlOf("over", HAND_OFF_HTML_BYTES + 1), htmlOf("next", 1)])).toEqual([
    ["over"],
    ["next"],
  ]);
});

test("a chunk holds at most HAND_OFF_MAX_EMAILS emails however small they are", () => {
  const emails = Array.from({ length: HAND_OFF_MAX_EMAILS * 2 + 1 }, (_, index) =>
    htmlOf(String(index), 1),
  );

  expect(chunkIds(emails).map((chunk) => chunk.length)).toEqual([
    HAND_OFF_MAX_EMAILS,
    HAND_OFF_MAX_EMAILS,
    1,
  ]);
});

/** A Campaign body at the visible-character cap where every word is bold and links to a long URL, ending with each Participant Field's answer. */
function densestCampaignBody(fieldKeys: string[]): RichTextContent {
  const href = `https://example.com/${"path/".repeat(16)}?utm_source=campaign`;
  const variables = fieldKeys.map((key) => `{{ ${key} }} `).join("");
  const words = Math.floor((CAMPAIGN_BODY_MAX_CHARS - variables.length) / 10);

  const word: RichTextNode = {
    type: "text",
    text: "Wordword ",
    marks: [{ type: "bold" }, { type: "italic" }, { type: "link", attrs: { href } }],
  };

  return {
    type: "doc",
    content: [
      ...Array.from({ length: words / 50 }, () => ({
        type: "paragraph",
        content: Array.from({ length: 50 }, () => word),
      })),
      { type: "paragraph", content: [{ type: "text", text: variables }] },
    ],
  };
}

const FIELD_KEYS = ["dietary", "access", "notes"];

/** Answers at the per-answer and per-Registration caps, in two-byte characters. */
const ANSWER_CHARS = [2000, 2000, PARTICIPANT_ANSWERS_TOTAL_MAX_CHARS - 4000];

/**
 * Renders a 100-Participant batch with maximal answers as `sendBatch` does, then hands off its largest chunk with Convex's transaction limits enforced through the Resend component.
 *
 * @returns Each chunk's size, and the largest chunk's transaction metrics.
 */
async function handOffLargestChunk(body: RichTextContent) {
  vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  const t = convexTest(schema, modules, { transactionLimits: true });

  registerResend(t);

  const { campaignId, deliveryIds } = await t.run(async (ctx) => {
    const org = await insertOrganization(ctx);
    const { user } = await insertAdmin(ctx, org._id);
    const event = await insertEvent(ctx, { orgId: org._id });

    const fields = [];

    for (const [order, key] of FIELD_KEYS.entries()) {
      const fieldId = await ctx.db.insert("participantFields", {
        eventId: event._id,
        key,
        label: key,
        type: "textarea",
        filledBy: "participant",
        required: false,
        order,
        answerCount: 100,
        optionAnswerCounts: {},
        optionsRevision: 1,
        updatedAt: Date.now(),
      });

      fields.push({ _id: fieldId, key, label: key });
    }

    const registrations = [];

    for (let index = 0; index < 100; index += 1) {
      const { registration } = await insertRegistration(ctx, {
        event,
        email: `participant${index}@example.com`,
        fieldValues: Object.fromEntries(
          fields.map((field, position) => [
            field._id,
            {
              labelSnapshot: field.label,
              typeSnapshot: "textarea" as const,
              value: "é".repeat(itemAt(ANSWER_CHARS, position)),
            },
          ]),
        ),
      });

      registrations.push(registration);
    }

    const insertedCampaignId = await ctx.db.insert("emailCampaigns", {
      eventId: event._id,
      subject: "x".repeat(CAMPAIGN_SUBJECT_MAX_CHARS),
      fields,
      status: "sending",
      dispatchStartedAt: Date.now(),
      createdByUserId: user._id,
      recipientCount: 100,
      dispatchedCount: 0,
      batchesStarted: 1,
      updatedAt: Date.now(),
    });

    await ctx.db.insert("emailCampaignBodies", {
      campaignId: insertedCampaignId,
      eventId: event._id,
      body,
    });

    const insertedDeliveryIds = [];

    for (const registration of registrations) {
      insertedDeliveryIds.push(
        await ctx.db.insert("emailDeliveries", {
          campaignId: insertedCampaignId,
          eventId: event._id,
          registrationId: registration._id,
          toAddress: registration.attendeeEmail,
          status: "pending",
          updatedAt: Date.now(),
        }),
      );
    }

    return { campaignId: insertedCampaignId, deliveryIds: insertedDeliveryIds };
  });

  const data = await t.query(internal.communications.campaignDispatch.batchSendData, {
    campaignId,
    deliveryIds,
  });

  if (!data) throw new Error("Expected batch send data");

  const chunker = handOffChunker<RenderedCampaignEmail>();
  const chunks: RenderedCampaignEmail[][] = [];

  for (const recipient of data.recipients) {
    const vars = buildVariableMap(recipient.registration, data.fields);
    const subject = interpolate(data.subject, vars);

    const full = chunker.add({
      deliveryId: recipient.deliveryId,
      toAddress: recipient.registration.attendeeEmail,
      subject,
      html: await renderBroadcastEmail({
        subject,
        body: data.body,
        vars,
        brand: data.brand,
        eventName: data.eventName,
      }),
      replyTo: data.contactEmail,
    });

    if (full) chunks.push(full);
  }

  const last = chunker.close();

  if (last) chunks.push(last);

  const largest = itemAt(
    chunks.toSorted((left, right) => right.length - left.length),
    0,
  );

  const metrics = await t.run(async (ctx) => {
    await ctx.runMutation(internal.communications.campaignDispatch.enqueueDeliveries, {
      campaignId,
      emails: largest,
    });

    return await ctx.meta.getTransactionMetrics();
  });

  expect(
    await t.run(async (ctx) => (await ctx.db.get("emailCampaigns", campaignId))?.dispatchedCount),
  ).toBe(largest.length);

  return { chunkSizes: chunks.map((chunk) => chunk.length), metrics };
}

test("a chunk of the most heavily formatted valid Campaign stays well within Convex's write limits", async () => {
  const body = densestCampaignBody(FIELD_KEYS);

  expect(campaignBodyError(body)).toBeUndefined();

  const { chunkSizes, metrics } = await handOffLargestChunk(body);

  /** About 250 KB per email, so a batch of 100 hands off in 25 chunks of at most 1 MiB. */
  expect(chunkSizes).toEqual(Array.from({ length: 25 }, () => 4));
  expect(metrics.bytesWritten.used).toBeLessThan(HAND_OFF_HTML_BYTES * 1.1);
  expect(metrics.documentsWritten.used).toBeLessThan(100);
});

test("a full chunk of emails with the longest answers stays well within Convex's read limits", async () => {
  const body = richTextDoc(FIELD_KEYS.map((key) => `{{ ${key} }}`).join(" "));

  const { chunkSizes, metrics } = await handOffLargestChunk(body);

  expect(chunkSizes).toEqual(Array.from({ length: 10 }, () => 10));
  expect(metrics.bytesRead.used).toBeLessThan(metrics.bytesRead.remaining / 4);
  expect(metrics.bytesWritten.used).toBeLessThan(HAND_OFF_HTML_BYTES * 1.1);
  expect(metrics.documentsRead.used).toBeLessThan(1000);
});
