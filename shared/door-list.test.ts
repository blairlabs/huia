import { describe, expect, it } from "vite-plus/test";
import {
  compareDoorListParticipants,
  doorListAnswerNeedsAppendix,
  doorListOrientation,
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

describe("doorListOrientation", () => {
  it("uses portrait for a compact list", () => {
    expect(doorListOrientation({ sessionCount: 3, includeEmail: true, fieldCount: 1 })).toBe(
      "portrait",
    );
  });

  it("uses landscape when many sessions make the compact list too wide", () => {
    expect(doorListOrientation({ sessionCount: 20, includeEmail: false, fieldCount: 0 })).toBe(
      "landscape",
    );
  });

  it("uses landscape when optional columns make the list too wide", () => {
    expect(doorListOrientation({ sessionCount: 3, includeEmail: true, fieldCount: 3 })).toBe(
      "landscape",
    );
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

  it("leaves ordinary wrapped words intact", () => {
    expect(wrapDoorListCellText("Nut allergy", 20)).toBe("Nut allergy");
  });
});
