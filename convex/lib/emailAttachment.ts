import { v } from "convex/values";
import type { Infer } from "convex/values";

/** Convex validator for a plain-text email attachment (`filename`, `contentType`, and UTF-8 `text`). */
export const emailAttachment = v.object({
  filename: v.string(),
  contentType: v.string(),
  text: v.string(),
});

/** Plain-text email attachment payload such as an `.ics` calendar invite. */
export type EmailAttachment = Infer<typeof emailAttachment>;
