// @vitest-environment node
/// <reference types="node" />
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { ReactElement } from "react";
import { Document, Font, renderToBuffer } from "@react-pdf/renderer";
import type { DocumentProps, OnRenderProps } from "@react-pdf/renderer";
import { Effect } from "effect";
import { beforeAll, describe, expect, it } from "@effect/vitest";
import {
  BADGE_FALLBACK_FONTS,
  BADGE_FONTS,
  badgeLatinExtendedFontFamily,
} from "@/features/badges/badge-font-assets";
import type { BadgeFontSources } from "@/features/badges/badge-font-assets";
import { asId } from "@/shared/ids";
import { DoorListPdfDocument } from "@/features/door-list/pdf/door-list-document";
import { createBadgeFontLoader } from "@/features/badges/badge-text-metrics";
import { loadDoorListFonts } from "@/features/door-list/pdf/door-list-fonts";
import type {
  DoorListPdfDocumentProps,
  DoorListPdfParticipant,
} from "@/features/door-list/pdf/door-list-document";

const PROJECT_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

const loadMeasurer = createBadgeFontLoader((src) =>
  Effect.promise(
    async () => new Uint8Array(await readFile(`${PROJECT_ROOT}${src.replace(/^\//u, "")}`)),
  ),
);

type LaidOutRun = { glyphs: { id: number }[] };

/** One laid-out node: react-pdf keeps a Text node's lines and every node's resolved style after layout. */
type LaidOutNode = {
  lines?: { string: string; runs: LaidOutRun[] }[];
  style?: { fontFamily?: string | string[] };
  children?: LaidOutNode[];
};

function registerFontFamily(family: string, weights: BadgeFontSources) {
  Font.register({
    family,
    fonts: Object.entries(weights).map(([fontWeight, src]) => ({
      src: `${PROJECT_ROOT}${src.replace(/^\//u, "")}`,
      fontWeight: Number(fontWeight),
    })),
  });
}

const LONG_NAME =
  "Wolfeschlegelsteinhausenbergerdorff Hubert Blaine Maximilian Alexander Featherstonehaugh-Cholmondeley";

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

/** Unique markers through one long answer, to show that no part of it is lost at a page break. */
function answerMarkers(index: number): string[] {
  return Array.from({ length: 7 + (index % 5) }, (_, part) => `#${index}.${part};`);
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

/** Lay out the door list and return its output pages, in order. */
const layOutPages = Effect.fnUntraced(function* (props: DoorListPdfDocumentProps) {
  let root: LaidOutNode = {};

  const fonts = yield* loadDoorListFonts(props, loadMeasurer);

  /** SAFETY: DoorListPdfDocument calls no hooks and returns a react-pdf <Document> element. */
  const document = DoorListPdfDocument({ ...props, fonts }) as ReactElement<DocumentProps>;

  yield* Effect.promise(() =>
    renderToBuffer(
      <Document
        {...document.props}
        onRender={(result) => {
          root = laidOutRoot(result);
        }}
      />,
    ),
  );

  return root.children ?? [];
});

/** Lay out the door list and return the text of each output page, in order. */
const pageTexts = Effect.fnUntraced(function* (props: DoorListPdfDocumentProps) {
  return (yield* layOutPages(props)).map(textOf);
});

function textNodes(node: LaidOutNode): LaidOutNode[] {
  return [...(node.lines ? [node] : []), ...(node.children ?? []).flatMap(textNodes)];
}

/** Font loads react-pdf queues for a node and its subtree: one per family in each node's stack. */
function fontLoads(node: LaidOutNode): number {
  const family = node.style?.fontFamily;
  const own = family === undefined ? 0 : [family].flat().length;

  return own + (node.children ?? []).reduce((sum, child) => sum + fontLoads(child), 0);
}

function textNodesWithoutFont(node: LaidOutNode): number {
  const own = node.lines && node.style?.fontFamily === undefined ? 1 : 0;

  return own + (node.children ?? []).reduce((sum, child) => sum + textNodesWithoutFont(child), 0);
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

  it.effect(
    "repeats the header and numbered footer on every page and lists each participant once, in order",
    () =>
      Effect.gen(function* () {
        const participants = Array.from({ length: 300 }, (_, index) =>
          index % 7 === 3
            ? {
                ...participant(index),
                attendeeName: `${participant(index).attendeeName} ${LONG_NAME}`,
              }
            : participant(index),
        );

        const laidOutPages = yield* layOutPages(documentProps(participants));
        const pages = laidOutPages.map(textOf);

        expect(pages).toHaveLength(11);

        pages.forEach((texts, index) => {
          expect(texts.slice(0, 5)).toEqual([
            "Hui",
            "300 participants",
            "Name",
            "Morning",
            "Email",
          ]);
          expect(texts.slice(-3)).toEqual([
            "1 Nov 2026",
            "Generated 1 Nov 2026, 9:00 am",
            `Page ${index + 1} of ${pages.length}`,
          ]);
        });

        const listedEmails = pages.flat().filter((text) => text.endsWith("@example.org"));

        expect(listedEmails).toEqual(participants.map((row) => row.attendeeEmail));

        for (const texts of pages) {
          const namesOnPage = texts.flatMap(
            (text) => /^Participant (\d{4})/u.exec(text)?.[1] ?? [],
          );

          const emailsOnPage = texts.flatMap((text) => /^person(\d{4})@/u.exec(text)?.[1] ?? []);

          expect(namesOnPage).toEqual(emailsOnPage);
        }

        /** ASCII text needs one font each; every fallback family on every node overflows `Promise.all` on a long list. */
        const loads = laidOutPages.reduce((sum, page) => sum + fontLoads(page), 0);

        expect(laidOutPages.reduce((sum, page) => sum + textNodesWithoutFont(page), 0)).toBe(0);
        expect(loads / participants.length).toBeLessThan(6);
      }),
  );

  it.effect("draws each script in a bundled font and prints a placeholder where none has it", () =>
    Effect.gen(function* () {
      const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";

      const drawnNames: [name: string, drawn: string, fonts: string[]][] = [
        ["Иван Петров", "Иван Петров", ["Geist Cyrillic"]],
        ["Γιώργος", "Γιώργος", ["Noto Sans Greek"]],
        ["สมชาย", "สมชาย", ["Noto Sans Thai"]],
        ["דוד", "דוד", ["Noto Sans Hebrew"]],
        ["Nguyễn", "Nguyễn", ["Geist", "Geist Vietnamese", "Geist"]],
        [`Sam 🎉${family}`, `Sam 🎉${family}`, ["Geist", "Noto Emoji"]],
        ["Sam\u3000山田", "Sam 山田", ["Geist", "Noto Sans SC"]],
        ["\u02BBOfa Anne\u2011Marie", "\u2018Ofa Anne-Marie", ["Geist"]],
        ["Ann नमस्ते", "Ann [?]", ["Geist"]],
        ["Ko မောင်မောင်", "Ko [?]", ["Geist"]],
      ];

      const participants = drawnNames.map(([attendeeName], index) => ({
        ...participant(index),
        attendeeName,
      }));

      const texts = (yield* layOutPages(documentProps(participants))).flatMap(textNodes);

      for (const [, drawn, fonts] of drawnNames) {
        const node = texts.find((text) => textOf(text)[0] === drawn);
        const runs = node?.children?.filter((child) => child.style) ?? [];

        expect(
          runs.length > 0 ? runs.map((run) => run.style?.fontFamily) : [node?.style?.fontFamily],
        ).toEqual(fonts);
        /** Glyph 0 is the box a font draws for a character it lacks. */
        expect(
          node?.lines?.flatMap((line) =>
            line.runs.flatMap((run) => run.glyphs.map((glyph) => glyph.id)),
          ),
        ).not.toContain(0);
      }
    }),
  );

  it.effect("splits a long appendix across pages instead of squashing it onto one", () =>
    Effect.gen(function* () {
      const participants = Array.from({ length: 600 }, (_, index) => ({
        ...participant(index),
        fieldValues: {
          diet: {
            value: answerMarkers(index)
              .map(
                (marker) =>
                  `${marker} Severe allergy to peanuts, tree nuts, sesame and shellfish; carries an EpiPen.`,
              )
              .join(" "),
          },
        },
      }));

      const pages = yield* pageTexts({
        ...documentProps(participants),
        fields: [{ _id: asId<"participantFields">("diet"), label: "Dietary requirements" }],
      });

      const notesPerPage = pages.map(
        (texts) => texts.filter((text) => /^\d+\. Participant \d{4}$/u.test(text)).length,
      );

      const notes = pages.flat().filter((text) => /^\d+\. Participant \d{4}$/u.test(text));

      expect(notes).toEqual(participants.map((row, index) => `${index + 1}. ${row.attendeeName}`));
      expect(Math.max(...notesPerPage)).toBeLessThan(20);
      expect(pages.flat().flatMap((text) => text.match(/#\d+\.\d+;/gu) ?? [])).toEqual(
        participants.flatMap((_, index) => answerMarkers(index)),
      );

      pages.forEach((texts, index) => {
        expect(texts.at(-1)).toBe(`Page ${index + 1} of ${pages.length}`);
      });
    }),
  );

  it.effect("shows a count of 0 and the empty state when no participants are registered", () =>
    Effect.gen(function* () {
      const pages = yield* pageTexts(documentProps([]));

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
    }),
  );
});
