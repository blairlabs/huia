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
  amountPaidCents: 2_250,
  discountCode: "EARLY",
  fieldValues: {
    diet: { value: "Vegan", labelSnapshot: "Diet", typeSnapshot: "text" },
    shirt: { value: false, labelSnapshot: "Shirt", typeSnapshot: "checkbox" },
  },
};

describe("buildParticipantsCsv", () => {
  it("writes the participant columns in order", () => {
    expect(buildParticipantsCsv([REGISTRATION], FIELDS, TIME_ZONE)).toBe(
      "Registration ID,Name,Email,Registered at (Pacific/Auckland),Checked in,Amount paid (NZD),Discount Code,Diet,Shirt\r\nregistration-1,Ada Lovelace,ada@example.com,2026-01-02 16:04,TRUE,22.50,EARLY,Vegan,FALSE",
    );
  });

  it("leaves the payment columns blank for a Registration without a Checkout", () => {
    expect(
      buildParticipantsCsv(
        [{ ...REGISTRATION, amountPaidCents: null, discountCode: null }],
        FIELDS,
        TIME_ZONE,
        { includeHeader: false },
      ),
    ).toBe("registration-1,Ada Lovelace,ada@example.com,2026-01-02 16:04,TRUE,,,Vegan,FALSE");
  });

  it("escapes formula-shaped names with a line break and text answers", () => {
    const csv = buildParticipantsCsv(
      [
        {
          ...REGISTRATION,
          attendeeName: '=HYPERLINK("https://evil.example","click\nhere")',
          fieldValues: {
            diet: { value: "+1\n2", labelSnapshot: "Diet", typeSnapshot: "text" },
            shirt: { value: "@x", labelSnapshot: "Shirt", typeSnapshot: "text" },
          },
        },
      ],
      FIELDS,
      TIME_ZONE,
    );

    expect(csv).toContain('"\'=HYPERLINK(""https://evil.example"",""click\nhere"")"');
    expect(csv).toContain('"\'+1\n2","\'@x"');
  });

  it("leaves the header off for a later chunk", () => {
    expect(buildParticipantsCsv([REGISTRATION], FIELDS, TIME_ZONE, { includeHeader: false })).toBe(
      "registration-1,Ada Lovelace,ada@example.com,2026-01-02 16:04,TRUE,22.50,EARLY,Vegan,FALSE",
    );
  });

  it("writes a header for an empty table", () => {
    expect(buildParticipantsCsv([], FIELDS, TIME_ZONE)).toBe(
      "Registration ID,Name,Email,Registered at (Pacific/Auckland),Checked in,Amount paid (NZD),Discount Code,Diet,Shirt",
    );
  });
});

describe("participantsCsvFilename", () => {
  it("names the file after the slug", () => {
    expect(participantsCsvFilename("Spring Meetup")).toBe("spring-meetup-participants.csv");
  });
});
