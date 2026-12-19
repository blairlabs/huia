import { describe, expect, it } from "vite-plus/test";
import {
  buildParticipantsCsv,
  participantsCsvFilename,
} from "@/features/participants/participant-csv";
import type { CsvRegistration } from "@/features/participants/participant-csv";

const TIME_ZONE = "Pacific/Auckland";

const FIELDS = [
  { _id: "diet", label: "Diet" },
  { _id: "shirt", label: "Shirt" },
  { _id: "mobile", label: "Mobile" },
];

const REGISTRATION: CsvRegistration = {
  _id: "registration-1",
  _creationTime: Date.UTC(2026, 0, 2, 3, 4, 5),
  attendeeName: "Ada Lovelace",
  attendeeEmail: "ada@example.com",
  checkedIn: true,
  checkedInSessionIds: ["s_1"],
  amountPaidCents: 2_250,
  discountCode: "EARLY",
  fieldValues: {
    diet: { value: "Vegan", labelSnapshot: "Diet", typeSnapshot: "text" },
    shirt: { value: false, labelSnapshot: "Shirt", typeSnapshot: "checkbox" },
    mobile: {
      value: { country: "NZ", e164: "+64211234567" },
      labelSnapshot: "Mobile",
      typeSnapshot: "phone",
    },
  },
};

describe("buildParticipantsCsv", () => {
  it("writes the participant columns in order", () => {
    expect(buildParticipantsCsv([REGISTRATION], FIELDS, TIME_ZONE)).toBe(
      'Registration ID,Name,Email,Registered at (Pacific/Auckland),Checked in,Amount paid (NZD),Discount code,Diet,Shirt,Mobile\r\nregistration-1,Ada Lovelace,ada@example.com,2026-01-02 16:04,TRUE,22.50,EARLY,Vegan,FALSE,"\'+64211234567"',
    );
  });

  it("leaves the payment columns blank for a registration without a checkout", () => {
    expect(
      buildParticipantsCsv(
        [{ ...REGISTRATION, amountPaidCents: null, discountCode: null }],
        FIELDS,
        TIME_ZONE,
        { includeHeader: false },
      ),
    ).toBe(
      'registration-1,Ada Lovelace,ada@example.com,2026-01-02 16:04,TRUE,,,Vegan,FALSE,"\'+64211234567"',
    );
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
            mobile: { value: null, labelSnapshot: "Mobile", typeSnapshot: "phone" },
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
      'registration-1,Ada Lovelace,ada@example.com,2026-01-02 16:04,TRUE,22.50,EARLY,Vegan,FALSE,"\'+64211234567"',
    );
  });

  it("writes a header for an empty table", () => {
    expect(buildParticipantsCsv([], FIELDS, TIME_ZONE)).toBe(
      "Registration ID,Name,Email,Registered at (Pacific/Auckland),Checked in,Amount paid (NZD),Discount code,Diet,Shirt,Mobile",
    );
  });

  it("exports one Check-in: <session name> column per session in order for multi-session events", () => {
    const sessions = [
      { id: "s_2", name: "Day 1" },
      { id: "s_1", name: "Day 2" },
    ];

    expect(
      buildParticipantsCsv(
        [
          { ...REGISTRATION, checkedInSessionIds: ["s_2"] },
          {
            ...REGISTRATION,
            _id: "registration-2",
            attendeeName: "Grace Hopper",
            attendeeEmail: "grace@example.com",
            checkedIn: false,
            checkedInSessionIds: [],
          },
        ],
        FIELDS,
        TIME_ZONE,
        { checkInSessions: sessions },
      ),
    ).toBe(
      [
        "Registration ID,Name,Email,Registered at (Pacific/Auckland),Check-in: Day 1,Check-in: Day 2,Amount paid (NZD),Discount code,Diet,Shirt,Mobile",
        'registration-1,Ada Lovelace,ada@example.com,2026-01-02 16:04,TRUE,FALSE,22.50,EARLY,Vegan,FALSE,"\'+64211234567"',
        'registration-2,Grace Hopper,grace@example.com,2026-01-02 16:04,FALSE,FALSE,22.50,EARLY,Vegan,FALSE,"\'+64211234567"',
      ].join("\r\n"),
    );
  });
});

describe("participantsCsvFilename", () => {
  it("names the file after the slug", () => {
    expect(participantsCsvFilename("Spring Meetup")).toBe("spring-meetup-participants.csv");
  });
});
