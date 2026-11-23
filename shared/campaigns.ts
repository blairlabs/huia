import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import {
  CAMPAIGN_BODY_MAX_CHARS,
  CAMPAIGN_SUBJECT_MAX_CHARS,
  MAX_CAMPAIGN_SCHEDULE_AHEAD_MS,
} from "@/shared/limits";
import {
  hasRichTextContent,
  richTextPlainTextLength,
  type RichTextPlainTextNode,
} from "@/shared/rich-text-plain-text";

export const campaignSubjectSchema = z
  .string()
  .trim()
  .min(1, "A subject is required")
  .max(
    CAMPAIGN_SUBJECT_MAX_CHARS,
    `Subject must be ${CAMPAIGN_SUBJECT_MAX_CHARS} characters or fewer`,
  );

export function campaignBodyError(content: RichTextPlainTextNode | undefined): string | undefined {
  if (!content || !hasRichTextContent(content)) return "A message is required";

  if (richTextPlainTextLength(content, CAMPAIGN_BODY_MAX_CHARS) > CAMPAIGN_BODY_MAX_CHARS) {
    return `Message must be ${CAMPAIGN_BODY_MAX_CHARS} characters or fewer`;
  }

  return undefined;
}

export const campaignScheduledForSchema = z
  .number()
  .refine((scheduledFor) => scheduledFor > Date.now(), "Pick a time in the future")
  .refine(
    (scheduledFor) => scheduledFor <= Date.now() + MAX_CAMPAIGN_SCHEDULE_AHEAD_MS,
    "Pick a time within the next year",
  );

export const createCampaignArgs = z.object({
  eventId: zid("events"),
  subject: campaignSubjectSchema,
  scheduledFor: campaignScheduledForSchema.optional(),
});
