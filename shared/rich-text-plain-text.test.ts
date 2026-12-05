import { expect, test } from "vite-plus/test";
import {
  plainTextToRichText,
  richTextExcerpt,
  richTextToPlainText,
} from "@/shared/rich-text-plain-text";

test("richTextToPlainText round-trips line breaks and blank-line paragraphs", () => {
  const text = "### About UOACYS\n\nLorem ipsum\ndolor sit amet.\n\nSecond paragraph";

  expect(richTextToPlainText(plainTextToRichText(text))).toBe(text);
});

test("richTextToPlainText separates nested editor blocks and joins split text runs", () => {
  expect(
    richTextToPlainText({
      type: "doc",
      content: [
        { type: "heading", content: [{ type: "text", text: "Schedule" }] },
        { type: "paragraph" },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [
                    { type: "text", text: "Talks " },
                    { type: "text", text: "at 6pm" },
                  ],
                },
              ],
            },
            {
              type: "listItem",
              content: [{ type: "paragraph", content: [{ type: "text", text: "Pizza" }] }],
            },
          ],
        },
      ],
    }),
  ).toBe("Schedule\n\nTalks at 6pm\n\nPizza");
});

test("richTextToPlainText keeps hard breaks at the edges of a paragraph", () => {
  const rich = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Welcome" }] },
      {
        type: "paragraph",
        content: [
          { type: "hardBreak" },
          { type: "text", text: "See you there." },
          { type: "hardBreak" },
        ],
      },
    ],
  };

  expect(richTextToPlainText(rich)).toBe("Welcome\n\n\nSee you there.\n");
  expect(richTextExcerpt(rich, 100)).toBe("Welcome See you there.");
});

test("richTextExcerpt flattens line breaks onto one line", () => {
  const rich = plainTextToRichText("Opening remarks\nand welcome\n\nLightning talks");

  expect(richTextExcerpt(rich, 100)).toBe("Opening remarks and welcome Lightning talks");
  expect(richTextExcerpt(rich, 15)).toBe("Opening remarks…");
});
