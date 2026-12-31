import { Text } from "@react-pdf/renderer";
import type { ComponentProps } from "react";
import type { BadgeFontRun } from "@/features/badges/badge-text-metrics";
import { DEFAULT_BADGE_FONT_FAMILY } from "@/shared/badge-config";

/**
 * A react-pdf `Text` that draws each run in its one font. A font stack does not work here: react-pdf
 * splits text at each emoji, then draws the second of two adjacent emoji from the first font in the
 * stack, as a box.
 */
export function PdfText({
  runs,
  style,
  hyphenationPenalty,
}: {
  runs: BadgeFontRun[];
  style?: Exclude<ComponentProps<typeof Text>["style"], undefined | unknown[]>;
  hyphenationPenalty?: number;
}) {
  const [first, ...rest] = runs;

  return (
    <Text
      hyphenationPenalty={hyphenationPenalty}
      style={{ ...style, fontFamily: first?.family ?? DEFAULT_BADGE_FONT_FAMILY }}
    >
      {rest.length === 0
        ? (first?.text ?? "")
        : runs.map((run, index) => (
            // oxlint-disable-next-line react/no-array-index-key -- runs have no identity, and a PDF renders once
            <Text key={index} style={{ fontFamily: run.family }}>
              {run.text}
            </Text>
          ))}
    </Text>
  );
}
