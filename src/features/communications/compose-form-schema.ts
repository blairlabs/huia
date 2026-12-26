import { z } from "zod";
import { dateTimeInputToTimestamp } from "@/lib/format";
import { campaignScheduledForSchema, campaignSubjectSchema } from "@/shared/campaigns";

/** Builds the schema that parses the Campaign composer's input, reading the "Send at" time in the Organisation's `timeZone`. */
export function composeFormSchema(timeZone: string) {
  return z
    .object({
      subject: campaignSubjectSchema,
      schedule: z.boolean(),
      scheduledAt: z.string(),
    })
    .superRefine((value, ctx) => {
      if (!value.schedule) return;

      const scheduledFor = dateTimeInputToTimestamp(value.scheduledAt, timeZone);

      if (scheduledFor === undefined) {
        ctx.addIssue({ code: "custom", path: ["scheduledAt"], message: "Choose a date and time" });

        return;
      }

      for (const issue of campaignScheduledForSchema.safeParse(scheduledFor).error?.issues ?? []) {
        ctx.addIssue({ code: "custom", path: ["scheduledAt"], message: issue.message });
      }
    })
    .transform(({ schedule, scheduledAt, subject }) => ({
      subject,
      scheduledFor: schedule ? dateTimeInputToTimestamp(scheduledAt, timeZone) : undefined,
    }));
}
