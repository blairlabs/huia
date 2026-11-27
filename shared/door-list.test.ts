import { describe, expect, it } from "vite-plus/test";
import {
  compareDoorListParticipants,
  doorListAnswerNeedsAppendix,
  doorListColumnWidthsMm,
  doorListLayout,
  doorListPdfFilename,
  formatDoorListAnswer,
  sortDoorListParticipants,
  wrapDoorListCellText,
} from "@/shared/door-list";

function participant(id: string, attendeeName: string, attendeeEmail = `${id}@example.com`) {
  return { _id: id, attendeeName, attendeeEmail };
}

describe("sortDoorListParticipants", () => {
  it("sorts by the final name part, then full name, email, and id", () => {
    const sorted = sortDoorListParticipants([
      participant("c", "Mary W. Shelley"),
      participant("a", "Zoe Adams"),
      participant("b", "Adam Smith"),
    ]);

    expect(sorted.map((row) => row.attendeeName)).toEqual([
      "Zoe Adams",
      "Mary W. Shelley",
      "Adam Smith",
    ]);
  });

  it("uses the full name when the final name parts tie", () => {
    const sorted = sortDoorListParticipants([
      participant("b", "Zoe Smith"),
      participant("a", "Adam Smith"),
    ]);

    expect(sorted.map((row) => row.attendeeName)).toEqual(["Adam Smith", "Zoe Smith"]);
  });

  it("uses Unicode-aware collation for surname keys", () => {
    expect(
      compareDoorListParticipants(participant("a", "Ana Žagar"), participant("b", "Bożena Zimmer")),
    ).toBeLessThan(0);
  });
});

function sessionNames(
  count: number,
  name: (index: number) => string = (index) => `Day ${index + 1}`,
) {
  return Array.from({ length: count }, (_, index) => name(index));
}

describe("doorListLayout", () => {
  it("names sessions in a portrait list when they fit", () => {
    expect(
      doorListLayout({
        sessionNames: ["Friday dinner", "Saturday workshops", "Sunday brunch"],
        includeEmail: false,
        fieldCount: 1,
      }),
    ).toMatchObject({ orientation: "portrait", sessionHeaders: "names" });
  });

  it("names a single session even when its name is long", () => {
    expect(
      doorListLayout({
        sessionNames: ["Whakawhanaungatanga and welcome for everyone arriving on Friday evening"],
        includeEmail: false,
        fieldCount: 0,
      }),
    ).toMatchObject({ orientation: "portrait", sessionHeaders: "names" });
  });

  it("turns to landscape to keep session names", () => {
    expect(
      doorListLayout({
        sessionNames: sessionNames(12, (index) => `Workshop ${index + 1}`),
        includeEmail: false,
        fieldCount: 0,
      }),
    ).toMatchObject({ orientation: "landscape", sessionHeaders: "names" });
  });

  it("numbers sessions when their names cannot fit", () => {
    expect(
      doorListLayout({
        sessionNames: sessionNames(20, (index) => `Day ${index + 1} morning`),
        includeEmail: false,
        fieldCount: 0,
      }),
    ).toEqual({ orientation: "landscape", sessionMm: 8, sessionHeaders: "numbers" });
  });

  it("numbers sessions when a single word is too long for a column", () => {
    expect(
      doorListLayout({
        sessionNames: ["Whakawhanaungatanga", "Lunch", "Close"],
        includeEmail: false,
        fieldCount: 0,
      }),
    ).toEqual({ orientation: "portrait", sessionMm: 8, sessionHeaders: "numbers" });
  });

  it("numbers sessions when full-width names are too wide for a column", () => {
    expect(
      doorListLayout({
        sessionNames: ["青少年文化交流工作坊上午场", "青少年文化交流工作坊下午场"],
        includeEmail: false,
        fieldCount: 0,
      }),
    ).toMatchObject({ sessionHeaders: "numbers" });
  });

  it("uses landscape when optional columns make the list too wide", () => {
    expect(
      doorListLayout({ sessionNames: sessionNames(3), includeEmail: true, fieldCount: 3 }),
    ).toMatchObject({ orientation: "landscape", sessionHeaders: "names" });
  });
});

describe("doorListColumnWidthsMm", () => {
  it("keeps minimum widths and fills the rest of the page", () => {
    const layout = { orientation: "landscape", sessionMm: 20, sessionHeaders: "names" } as const;

    const widths = doorListColumnWidthsMm({
      layout,
      sessionCount: 3,
      includeEmail: true,
      fieldCount: 3,
    });

    expect(widths.nameMm).toBeGreaterThanOrEqual(45);
    expect(widths.emailMm).toBeGreaterThanOrEqual(45);
    expect(widths.fieldMm).toBeGreaterThanOrEqual(30);
    expect(widths.nameMm + widths.emailMm + widths.fieldMm * 3).toBeCloseTo(277 - 60);
  });

  it("shrinks every column to fit when the page is too narrow for the minimums", () => {
    const layout = { orientation: "landscape", sessionMm: 8, sessionHeaders: "numbers" } as const;

    const widths = doorListColumnWidthsMm({
      layout,
      sessionCount: 20,
      includeEmail: true,
      fieldCount: 2,
    });

    expect(widths.nameMm + widths.emailMm + widths.fieldMm * 2).toBeCloseTo(277 - 160);
  });
});

describe("formatDoorListAnswer", () => {
  it("formats checkbox answers and leaves empty answers blank", () => {
    expect(formatDoorListAnswer(true)).toBe("Yes");
    expect(formatDoorListAnswer(false)).toBe("");
    expect(formatDoorListAnswer(null)).toBe("");
    expect(formatDoorListAnswer(undefined)).toBe("");
    expect(formatDoorListAnswer("Nut allergy")).toBe("Nut allergy");
  });
});

describe("doorListPdfFilename", () => {
  it("names the PDF after the event", () => {
    expect(doorListPdfFilename("Kiwi Camp 2026!")).toBe("kiwi-camp-2026-door-list.pdf");
  });

  it("falls back when the event name has no usable characters", () => {
    expect(doorListPdfFilename("!!!")).toBe("door-list.pdf");
  });
});

describe("doorListAnswerNeedsAppendix", () => {
  it("moves long answers to the appendix", () => {
    expect(doorListAnswerNeedsAppendix("a".repeat(501), 40)).toBe(true);
  });

  it("moves answers with many explicit lines to the appendix before they outgrow a row", () => {
    expect(doorListAnswerNeedsAppendix(Array.from({ length: 31 }, () => "x").join("\n"), 40)).toBe(
      true,
    );
    expect(doorListAnswerNeedsAppendix(Array.from({ length: 30 }, () => "x").join("\n"), 40)).toBe(
      false,
    );
  });

  it("keeps compact answers in the table", () => {
    expect(doorListAnswerNeedsAppendix("Nut allergy", 40)).toBe(false);
  });
});

describe("wrapDoorListCellText", () => {
  it("hard-wraps space-free text inside the cell width", () => {
    expect(wrapDoorListCellText("rachel.williams@example.com", 20)).toBe(
      "rachel.wi\nlliams@ex\nample.com",
    );
  });

  it("counts full-width characters as wider when hard-wrapping", () => {
    expect(wrapDoorListCellText("青少年文化交流工作坊上午场", 20)).toBe(
      "青少年文\n化交流工\n作坊上午\n场",
    );
  });

  it("leaves ordinary wrapped words intact", () => {
    expect(wrapDoorListCellText("Nut allergy", 20)).toBe("Nut allergy");
  });
});
