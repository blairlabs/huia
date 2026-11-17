import { describe, expect, it } from "vite-plus/test";
import {
  buildParticipantsCsv,
  participantsCsvFilename,
  type CsvRegistration,
} from "@/features/participants/participant-csv";

const TIME_ZONE = "Pacific/Auckland";

const FIELDS = [
  { _id: "diet", label: "Diet" },
  { _id: "shirt", label: "Shirt" },
];

const REGISTRATION: CsvRegistration = {
  _id: "registration-1",
  _creationTime: Date.UTC(2026, 0, 2, 3, 4, 5),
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
    expect(buildParticipantsCsv([REGISTRATION], FIELDS, TIME_ZONE)).toBe(
      "Registration ID,Name,Email,Registered at (Pacific/Auckland),Checked in,Diet,Shirt\r\nregistration-1,Ada Lovelace,ada@example.com,2026-01-02 16:04,TRUE,Vegan,FALSE",
    );
  });

  it("leaves the header off for a later chunk", () => {
    expect(buildParticipantsCsv([REGISTRATION], FIELDS, TIME_ZONE, { includeHeader: false })).toBe(
      "registration-1,Ada Lovelace,ada@example.com,2026-01-02 16:04,TRUE,Vegan,FALSE",
    );
  });

  it("writes a header for an empty table", () => {
    expect(buildParticipantsCsv([], FIELDS, TIME_ZONE)).toBe(
      "Registration ID,Name,Email,Registered at (Pacific/Auckland),Checked in,Diet,Shirt",
    );
  });
});

describe("participantsCsvFilename", () => {
  it("names the file after the slug", () => {
    expect(participantsCsvFilename("Spring Meetup")).toBe("spring-meetup-participants.csv");
  });
});
