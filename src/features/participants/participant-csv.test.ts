import { describe, expect, it } from "vitest";
import {
  buildParticipantsCsv,
  participantsCsvFilename,
  type CsvRegistration,
} from "./participant-csv";

const FIELDS = [
  { _id: "diet", label: "Diet" },
  { _id: "shirt", label: "Shirt" },
];

const REGISTRATION: CsvRegistration = {
  _id: "reg1",
  attendeeName: "Ada Lovelace",
  attendeeEmail: "ada@example.com",
  checkedIn: true,
  fieldValues: {
    diet: { value: "Vegan" },
    shirt: { value: false },
  },
};

describe("buildParticipantsCsv", () => {
  it("writes the participant columns in order", () => {
    expect(buildParticipantsCsv([REGISTRATION], FIELDS)).toBe(
      "Registration ID,Name,Email,Checked in,Diet,Shirt\r\nreg1,Ada Lovelace,ada@example.com,TRUE,Vegan,FALSE",
    );
  });

  it("leaves the header off for a later chunk", () => {
    expect(buildParticipantsCsv([REGISTRATION], FIELDS, { includeHeader: false })).toBe(
      "reg1,Ada Lovelace,ada@example.com,TRUE,Vegan,FALSE",
    );
  });

  it("writes a header for an empty table", () => {
    expect(buildParticipantsCsv([], FIELDS)).toBe(
      "Registration ID,Name,Email,Checked in,Diet,Shirt",
    );
  });
});

describe("participantsCsvFilename", () => {
  it("names the file after the slug", () => {
    expect(participantsCsvFilename("Spring Meetup")).toBe("spring-meetup-participants.csv");
  });
});
