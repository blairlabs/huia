import { z } from "zod";
import { zid } from "convex-helpers/server/zod4";
import type { RichTextContent, RichTextNode } from "@/convex/lib/richText";
import {
  CAMPAIGN_BODY_MAX_CHARS,
  CAMPAIGN_SUBJECT_MAX_CHARS,
  MAX_CAMPAIGN_SCHEDULE_AHEAD_MS,
} from "@/shared/limits";
import { safeAbsoluteLinkHref } from "@/shared/rich-text-links";

const MAX_CAMPAIGN_NODE_DEPTH = 13;
const headingLevelSchema = z.number().int();

/** Trims the Campaign subject before checking that it is non-empty and within the length limit. */
export const campaignSubjectSchema = z
  .string()
  .trim()
  .min(1, "A subject is required")
  .max(
    CAMPAIGN_SUBJECT_MAX_CHARS,
    `Subject must be ${CAMPAIGN_SUBJECT_MAX_CHARS} characters or fewer`,
  );

type CampaignBodyCounts = {
  visibleChars: number;
  hasNonWhitespace: boolean;
};

function hasValidInlineMarks(marks: RichTextNode["marks"]): boolean {
  if (!marks) return true;

  for (const mark of marks) {
    if (mark.type === "bold" || mark.type === "italic") continue;

    if (mark.type === "link" && safeAbsoluteLinkHref(mark.attrs?.href) !== null) continue;

    return false;
  }

  return true;
}

function validateInlineNodes(
  nodes: readonly RichTextNode[],
  depth: number,
  counts: CampaignBodyCounts,
): string | undefined {
  if (depth > MAX_CAMPAIGN_NODE_DEPTH) return "Message has too many nested lists";

  for (const node of nodes) {
    if (node.content !== undefined) return "Message contains unsupported formatting";

    if (!hasValidInlineMarks(node.marks)) return "Message contains unsupported formatting";

    if (node.type === "text") {
      if (node.text === undefined || node.text.length === 0) {
        return "Message contains unsupported formatting";
      }

      counts.visibleChars += node.text.length;

      if (!counts.hasNonWhitespace && node.text.trim().length > 0) {
        counts.hasNonWhitespace = true;
      }

      continue;
    }

    if (node.type === "hardBreak") {
      if (node.text !== undefined) return "Message contains unsupported formatting";

      continue;
    }

    return "Message contains unsupported formatting";
  }

  return undefined;
}

function validateBlockNodes(
  nodes: readonly RichTextNode[],
  depth: number,
  counts: CampaignBodyCounts,
): string | undefined {
  if (depth > MAX_CAMPAIGN_NODE_DEPTH) return "Message has too many nested lists";

  for (const node of nodes) {
    if (node.text !== undefined || node.marks !== undefined) {
      return "Message contains unsupported formatting";
    }

    if (depth >= MAX_CAMPAIGN_NODE_DEPTH && node.content !== undefined) {
      return "Message has too many nested lists";
    }

    switch (node.type) {
      case "paragraph": {
        if (node.content) {
          const err = validateInlineNodes(node.content, depth + 1, counts);

          if (err) return err;
        }

        break;
      }

      case "heading": {
        const level = headingLevelSchema.safeParse(node.attrs?.level);

        if (!level.success || (level.data !== 2 && level.data !== 3)) {
          return "Message contains unsupported formatting";
        }

        if (node.content) {
          const err = validateInlineNodes(node.content, depth + 1, counts);

          if (err) return err;
        }

        break;
      }

      case "bulletList":
      case "orderedList": {
        if (!node.content || node.content.length === 0) {
          return "Message contains unsupported formatting";
        }

        for (const item of node.content) {
          if (item.type !== "listItem") return "Message contains unsupported formatting";

          if (item.text !== undefined || item.marks !== undefined) {
            return "Message contains unsupported formatting";
          }

          if (depth + 1 >= MAX_CAMPAIGN_NODE_DEPTH && item.content !== undefined) {
            return "Message has too many nested lists";
          }

          if (!item.content || item.content.length === 0 || item.content[0]?.type !== "paragraph") {
            return "Message contains unsupported formatting";
          }

          const err = validateBlockNodes(item.content, depth + 2, counts);

          if (err) return err;
        }

        break;
      }

      default:
        return "Message contains unsupported formatting";
    }
  }

  return undefined;
}

/** Returns the first Campaign body validation error, counting only text nodes towards the length limit. */
export function campaignBodyError(content: RichTextContent | undefined): string | undefined {
  if (!content || content.type !== "doc") return "A message is required";

  const counts: CampaignBodyCounts = { visibleChars: 0, hasNonWhitespace: false };

  if (content.content) {
    const structureError = validateBlockNodes(content.content, 0, counts);

    if (structureError) return structureError;
  }

  if (!counts.hasNonWhitespace) return "A message is required";

  if (counts.visibleChars > CAMPAIGN_BODY_MAX_CHARS) {
    return `Message must be ${CAMPAIGN_BODY_MAX_CHARS} characters or fewer`;
  }

  return undefined;
}

/** Accepts a Unix timestamp in milliseconds strictly in the future and within the next 365 days. */
export const campaignScheduledForSchema = z
  .number()
  .refine((scheduledFor) => scheduledFor > Date.now(), "Pick a time in the future")
  .refine(
    (scheduledFor) => scheduledFor <= Date.now() + MAX_CAMPAIGN_SCHEDULE_AHEAD_MS,
    "Pick a time within the next year",
  );

/** Validates the shared Campaign creation arguments without the body; omit `scheduledFor` to send now. */
export const createCampaignArgs = z.object({
  eventId: zid("events"),
  subject: campaignSubjectSchema,
  scheduledFor: campaignScheduledForSchema.optional(),
});
