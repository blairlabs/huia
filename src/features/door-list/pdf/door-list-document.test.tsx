// @vitest-environment node
/// <reference types="node" />
import { fileURLToPath } from "node:url";
import type { ReactElement } from "react";
import { Document, Font, renderToBuffer } from "@react-pdf/renderer";
import type { DocumentProps, OnRenderProps } from "@react-pdf/renderer";
import { beforeAll, describe, expect, it } from "@effect/vitest";
import {
  BADGE_FALLBACK_FONTS,
  BADGE_FONTS,
  badgeLatinExtendedFontFamily,
} from "@/features/badges/badge-font-assets";
import type { BadgeFontSources } from "@/features/badges/badge-font-assets";
import { DoorListPdfDocument } from "@/features/door-list/pdf/door-list-document";
import type {
  DoorListPdfDocumentProps,
  DoorListPdfParticipant,
} from "@/features/door-list/pdf/door-list-document";

const PROJECT_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

/** Text of one laid-out node: react-pdf keeps a Text node's lines after layout. */
type LaidOutNode = { lines?: { string: string }[]; children?: LaidOutNode[] };

function registerFontFamily(family: string, weights: BadgeFontSources) {
  Font.register({
    family,
    fonts: Object.entries(weights).map(([fontWeight, src]) => ({
      src: `${PROJECT_ROOT}${src.replace(/^\//u, "")}`,
      fontWeight: Number(fontWeight),
    })),
  });
}

function participant(index: number): DoorListPdfParticipant {
  const id = String(index).padStart(4, "0");

  return {
    _id: `reg${id}`,
    attendeeName: `Participant ${id}`,
    attendeeEmail: `person${id}@example.org`,
    fieldValues: {},
    ticketRestriction: null,
  };
}

function documentProps(participants: DoorListPdfParticipant[]): DoorListPdfDocumentProps {
  return {
    eventName: "Hui",
    eventDates: "1 Nov 2026",
    generatedAt: "1 Nov 2026, 9:00 am",
    sessions: [{ id: "s0", name: "Morning" }],
    fields: [],
    includeEmail: true,
    participants,
  };
}

function textOf(node: LaidOutNode): string[] {
  const own = node.lines ? [node.lines.map((line) => line.string).join("")] : [];

  return [...own, ...(node.children ?? []).flatMap(textOf)];
}

function isLaidOutNode(value: unknown): value is LaidOutNode {
  return typeof value === "object" && value !== null;
}

/** The laid-out tree react-pdf hands `onRender`: the only text a test can read, as the PDF stores glyph IDs. */
function laidOutRoot(result: OnRenderProps): LaidOutNode {
  const root = "_INTERNAL__LAYOUT__DATA_" in result ? result._INTERNAL__LAYOUT__DATA_ : undefined;

  return isLaidOutNode(root) ? root : {};
}

/** Lay out the door list and return the text of each output page, in order. */
async function pageTexts(props: DoorListPdfDocumentProps): Promise<string[][]> {
  let root: LaidOutNode = {};

  /** SAFETY: DoorListPdfDocument calls no hooks and returns a react-pdf <Document> element. */
  const document = DoorListPdfDocument(props) as ReactElement<DocumentProps>;

  await renderToBuffer(
    <Document
      {...document.props}
      onRender={(result) => {
        root = laidOutRoot(result);
      }}
    />,
  );

  return (root.children ?? []).map(textOf);
}

describe("door-list PDF document", () => {
  beforeAll(() => {
    for (const font of BADGE_FONTS) {
      registerFontFamily(font.family, font.weights);
      registerFontFamily(badgeLatinExtendedFontFamily(font.family), font.latinExtendedWeights);
    }

    for (const font of BADGE_FALLBACK_FONTS) {
      registerFontFamily(font.family, font.weights);
    }

    Font.registerHyphenationCallback((word) => [word]);
  });

  it("repeats the header and numbered footer on every page and lists each participant once, in order", async () => {
    const participants = Array.from({ length: 300 }, (_, index) => participant(index));
    const pages = await pageTexts(documentProps(participants));

    expect(pages).toHaveLength(10);

    pages.forEach((texts, index) => {
      expect(texts.slice(0, 5)).toEqual(["Hui", "300 participants", "Name", "Morning", "Email"]);
      expect(texts.slice(-3)).toEqual([
        "1 Nov 2026",
        "Generated 1 Nov 2026, 9:00 am",
        `Page ${index + 1} of ${pages.length}`,
      ]);
    });

    const listedEmails = pages.flat().filter((text) => text.endsWith("@example.org"));

    expect(listedEmails).toEqual(participants.map((row) => row.attendeeEmail));
  });

  it("shows a count of 0 and the empty state when no participants are registered", async () => {
    const pages = await pageTexts(documentProps([]));

    expect(pages).toEqual([
      [
        "Hui",
        "0 participants",
        "Name",
        "Morning",
        "Email",
        "No participants are registered.",
        "1 Nov 2026",
        "Generated 1 Nov 2026, 9:00 am",
        "Page 1 of 1",
      ],
    ]);
  });
});
