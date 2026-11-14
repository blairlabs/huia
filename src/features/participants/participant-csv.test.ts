import { describe, expect, it } from "vitest";
import {
  buildParticipantsCsv,
  participantsCsvFilename,
  type CsvRegistration,
} from "@/features/participants/participant-csv";

const FIELDS = [
  { _id: "diet", label: "Diet" },
  { _id: "shirt", label: "Shirt" },
];

const REGISTRATION: CsvRegistration = {
  attendeeName: "Ada Lovelace",
  attendeeEmail: "ada@example.com",
  checkedIn: true,
  fieldValues: {
    diet: { value: "Vegan", labelSnapshot: "Diet", typeSnapshot: "text" },
    shirt: { value: false, labelSnapshot: "Shirt", typeSnapshot: "checkbox" },
  },
};

describe("buildParticipantsCsv", () => {
  it("writes the participant columns in order", () => {
    expect(buildParticipantsCsv([REGISTRATION], FIELDS)).toBe(
      "Name,Email,Checked in,Diet,Shirt\r\nAda Lovelace,ada@example.com,TRUE,Vegan,FALSE",
    );
  });

  it("leaves the header off for a later chunk", () => {
    expect(buildParticipantsCsv([REGISTRATION], FIELDS, { includeHeader: false })).toBe(
      "Ada Lovelace,ada@example.com,TRUE,Vegan,FALSE",
    );
  });

  it("writes a header for an empty table", () => {
    expect(buildParticipantsCsv([], FIELDS)).toBe("Name,Email,Checked in,Diet,Shirt");
  });
});

describe("participantsCsvFilename", () => {
  it("names the file after the slug", () => {
    expect(participantsCsvFilename("Spring Meetup")).toBe("spring-meetup-participants.csv");
  });
});
