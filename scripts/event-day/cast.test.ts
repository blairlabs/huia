import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { PROFILES, UNUSUAL_NAMES, planPeople } from "./cast.ts";
import { isValidEmail } from "@/shared/email";
import { showText } from "./typedText.ts";

const PAYMENT_PLANS = 8;
const HABITS = 7;

describe("planPeople", () => {
  it.effect("plans the same people and choices for the same seed", () =>
    Effect.gen(function* () {
      const people = yield* planPeople("a-seed", PROFILES.small);

      expect(yield* planPeople("a-seed", PROFILES.small)).toEqual(people);
      expect(yield* planPeople("another", PROFILES.small)).not.toEqual(people);
    }),
  );

  it.effect.each(["one", "two", "three"])(
    "includes every habit, payment outcome and awkward name with seed %s",
    (seed) =>
      Effect.gen(function* () {
        const people = yield* planPeople(seed, PROFILES.small);
        const diners = people.filter(({ event }) => event === "dinner");

        const named = people.filter(
          ({ event, habit }) => event === "conference" && habit !== "abandons",
        );

        expect(new Set(people.map(({ habit }) => habit)).size).toBe(HABITS);
        expect(new Set(diners.map(({ payment }) => payment)).size).toBe(PAYMENT_PLANS);
        expect(named.map(({ name }) => name)).toEqual(expect.arrayContaining(UNUSUAL_NAMES));
      }),
  );

  it.effect("gives everyone their own email address, which the form would accept", () =>
    Effect.gen(function* () {
      const people = yield* planPeople("a-seed", PROFILES.large);

      expect(new Set(people.map(({ email }) => email)).size).toBe(people.length);
      expect(people.every(({ email }) => isValidEmail(email))).toBe(true);
    }),
  );
});

describe("showText", () => {
  it("shows characters that nobody can see", () => {
    expect(showText('a\u200B"b c\n')).toBe(String.raw`"a\u{200b}\"b c\u{a}"`);
  });
});
