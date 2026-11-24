import { v, type Infer } from "convex/values";

export const emailAttachment = v.object({
  filename: v.string(),
  contentType: v.string(),
  text: v.string(),
});

export type EmailAttachment = Infer<typeof emailAttachment>;
