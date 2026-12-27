import { describe, expect, it } from "vite-plus/test";
import { PROFILES, planPeople } from "./cast.ts";

const PAYMENT_PLANS = 8;
const HABITS = 7;

describe("planPeople", () => {
  it("plans the same people and choices for the same seed", () => {
    expect(planPeople("a-seed", PROFILES.small)).toEqual(planPeople("a-seed", PROFILES.small));
  });

  it("plans different people for another seed", () => {
    expect(planPeople("a-seed", PROFILES.small)).not.toEqual(planPeople("another", PROFILES.small));
  });

  it.each(["one", "two", "three"])(
    "includes every habit and payment outcome with seed %s",
    (seed) => {
      const people = planPeople(seed, PROFILES.small);
      const diners = people.filter(({ event }) => event === "dinner");

      expect(new Set(people.map(({ habit }) => habit)).size).toBe(HABITS);
      expect(new Set(diners.map(({ payment }) => payment)).size).toBe(PAYMENT_PLANS);
    },
  );

  it("gives everyone their own email address", () => {
    const people = planPeople("a-seed", PROFILES.large);

    expect(new Set(people.map(({ email }) => email)).size).toBe(people.length);
  });
});
