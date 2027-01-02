import { it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Schema from "effect/Schema";
import { expect } from "vite-plus/test";
import { cutText } from "@/shared/cut-text";
import { truncate } from "@/shared/notification-content";
import { plainTextToRichText, richTextExcerpt } from "@/shared/rich-text-plain-text";
import { propertyOptions, typedText } from "@/shared/typed-text-test-helper";

const limit = Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 })));

it.prop(
  "text cut to a limit keeps whole characters and fits",
  { text: typedText, limit },
  ({ text, limit: maxLength }) => {
    const cut = cutText(text, maxLength);
    const excerpt = richTextExcerpt(plainTextToRichText(text), maxLength);
    const truncated = truncate(text, maxLength);

    expect([cut, excerpt, truncated].filter((result) => !result.isWellFormed())).toEqual([]);
    expect(text.startsWith(cut)).toBe(true);
    expect(cut.length).toBeGreaterThanOrEqual(Math.min(text.length, maxLength - 1));
    expect(cut.length).toBeLessThanOrEqual(maxLength);
    expect(excerpt.length).toBeLessThanOrEqual(maxLength + 1);
    expect(truncated.length).toBeLessThanOrEqual(maxLength);
  },
  propertyOptions(300),
);
