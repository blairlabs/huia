import { describe, expect, it } from "vitest";
import {
  buildCheckInListEntries,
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

  it("only includes the Participant Fields chosen for the sheet", () => {
    const entries = buildCheckInListEntries(
      [
        registration("Ada Lovelace", {
          fieldValues: {
            diet: { value: "Vegan" },
            shirt: { value: true },
          },
        }),
      ],
      [{ _id: "diet", label: "Diet" }],
    );

    expect(entries[0]?.answers).toEqual(["Vegan"]);
  });
});
