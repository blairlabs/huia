import { it } from "@effect/vitest";
import { expect } from "vite-plus/test";
import { personEmailSchema } from "@/shared/person";
import { scrubText } from "@/shared/scrub-text";
import { propertyOptions, typedEmail, typedText } from "@/shared/typed-text-test-helper";

it.prop(
  "an email the app accepts never survives in error text",
  { typed: typedEmail, before: typedText, after: typedText },
  ({ typed, before, after }) => {
    const email = personEmailSchema.parse(typed);

    expect(scrubText(`${before} ${email} ${after}`)).not.toContain(email);
  },
  propertyOptions(300),
);
