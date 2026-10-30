import { describe, expect, it } from "vitest";
import { participantSurname, sortBySurname } from "./participant-surname";

describe("participantSurname", () => {
  it("uses the final word so the check-in list reads by surname", () => {
    expect(participantSurname("Ada Lovelace")).toBe("Lovelace");
    expect(participantSurname("Grace Brewster Murray Hopper")).toBe("Hopper");
  });

  it("uses the name before a comma when it is written surname first", () => {
    expect(participantSurname("Lovelace, Ada")).toBe("Lovelace");
  });

  it("handles a single name and surrounding whitespace", () => {
    expect(participantSurname("Prince")).toBe("Prince");
    expect(participantSurname("  Ada Lovelace  ")).toBe("Lovelace");
  });
});

describe("sortBySurname", () => {
  it("orders the list by surname rather than first name", () => {
    const participants = [
      { attendeeName: "Ada Lovelace" },
      { attendeeName: "Grace Hopper" },
      { attendeeName: "Alan Turing" },
    ];

    expect(sortBySurname(participants).map((participant) => participant.attendeeName)).toEqual([
      "Grace Hopper",
      "Ada Lovelace",
      "Alan Turing",
    ]);
  });

  it("breaks a shared surname by the full name so the order is stable", () => {
    const participants = [{ attendeeName: "Zoe Smith" }, { attendeeName: "Adam Smith" }];

    expect(sortBySurname(participants).map((participant) => participant.attendeeName)).toEqual([
      "Adam Smith",
      "Zoe Smith",
    ]);
  });

  it("does not mutate the source list", () => {
    const participants = [{ attendeeName: "Ada Lovelace" }, { attendeeName: "Grace Hopper" }];

    sortBySurname(participants);

    expect(participants.map((participant) => participant.attendeeName)).toEqual([
      "Ada Lovelace",
      "Grace Hopper",
    ]);
  });
});
