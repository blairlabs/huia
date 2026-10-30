import { describe, expect, it } from "vitest";
import {
  buildCheckInListEntries,
  checkInListRows,
  checkInListVariantLabel,
  isCheckedIn,
  type CheckInListRegistration,
} from "./check-in-list";

function registration(
  attendeeName: string,
  options: { checkedIn?: boolean; fieldValues?: CheckInListRegistration["fieldValues"] } = {},
): CheckInListRegistration {
  return {
    _id: attendeeName,
    attendeeName,
    attendeeEmail: `${attendeeName.toLowerCase().replaceAll(" ", ".")}@example.com`,
    fieldValues: options.fieldValues ?? {},
    ticket: options.checkedIn ? { checkedInAt: 1 } : null,
  };
}

describe("isCheckedIn", () => {
  it("treats a ticket with a check-in time as arrived", () => {
    expect(isCheckedIn(registration("Ada Lovelace", { checkedIn: true }))).toBe(true);
    expect(isCheckedIn(registration("Ada Lovelace"))).toBe(false);
    expect(isCheckedIn({ ticket: null })).toBe(false);
  });

  it("uses the flag carried by the paginated export rows", () => {
    expect(isCheckedIn({ checkedIn: true })).toBe(true);
    expect(isCheckedIn({ checkedIn: false, ticket: { checkedInAt: 1 } })).toBe(false);
  });
});

describe("checkInListRows", () => {
  const participants = [
    registration("Ada Lovelace", { checkedIn: true }),
    registration("Grace Hopper"),
    registration("Alan Turing", { checkedIn: true }),
  ];

  it("includes everyone and sorts the check-in list by surname", () => {
    expect(checkInListRows(participants, "all").map((row) => row.attendeeName)).toEqual([
      "Grace Hopper",
      "Ada Lovelace",
      "Alan Turing",
    ]);
  });

  it("leaves out people who have already arrived for a not-yet-arrived reprint", () => {
    expect(checkInListRows(participants, "not-arrived").map((row) => row.attendeeName)).toEqual([
      "Grace Hopper",
    ]);
  });

  it("leaves out people who have not arrived for a checked-in reprint", () => {
    expect(checkInListRows(participants, "checked-in").map((row) => row.attendeeName)).toEqual([
      "Ada Lovelace",
      "Alan Turing",
    ]);
  });

  it("filters export rows that carry checkedIn instead of a ticket", () => {
    const exported = [
      { ...registration("Ada Lovelace"), checkedIn: true },
      { ...registration("Grace Hopper"), checkedIn: false },
    ];

    expect(checkInListRows(exported, "checked-in").map((row) => row.attendeeName)).toEqual([
      "Ada Lovelace",
    ]);
  });
});

describe("checkInListVariantLabel", () => {
  it("names the variant printed on the sheet", () => {
    expect(checkInListVariantLabel("all")).toBe("All participants");
    expect(checkInListVariantLabel("not-arrived")).toBe("Not yet arrived");
    expect(checkInListVariantLabel("checked-in")).toBe("Checked in only");
  });
});

describe("buildCheckInListEntries", () => {
  it("carries the name, email, check-in state and formatted Participant Field answers", () => {
    const entries = buildCheckInListEntries(
      [
        registration("Ada Lovelace", {
          checkedIn: true,
          fieldValues: {
            diet: { value: "Vegan" },
            shirt: { value: true },
            notes: { value: false },
          },
        }),
      ],
      [
        { _id: "diet", label: "Diet" },
        { _id: "shirt", label: "Shirt" },
        { _id: "notes", label: "Notes" },
      ],
    );

    expect(entries).toEqual([
      {
        id: "Ada Lovelace",
        name: "Ada Lovelace",
        email: "ada.lovelace@example.com",
        checkedIn: true,
        answers: ["Vegan", "Yes", "No"],
      },
    ]);
  });
});
