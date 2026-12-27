import { Effect, Schema } from "effect";
import * as Arbitrary from "effect/Arbitrary";

/** Things people paste or type without noticing, which plain generated text rarely has. */
const AWKWARD = [
  "\u200B",
  "\u200D",
  "\u00A0",
  "\u202E",
  "\uFEFF",
  "e\u0301",
  "Ā",
  "ß",
  "İ",
  "ﬁ",
  "עברית",
  "ไทย",
  "👩‍👩‍👧",
  "&amp;",
  "{{name}}",
  "%20",
  "</p>",
  "''",
  String.raw`\n`,
] as const;

const piece = Schema.Union([
  Schema.String.check(Schema.isMaxLength(12)),
  Schema.Literals(AWKWARD),
  Schema.Literals([" ", "Aroha", "Smith"]),
]);

/** What a keyboard can put in a form, as the form keeps it: whole characters, no surrounding space. */
const text = (dropped: RegExp) =>
  Arbitrary.array(Arbitrary.schema(piece), { minLength: 1, maxLength: 6 }).pipe(
    Arbitrary.map((pieces) => pieces.join("").toWellFormed().replaceAll(dropped, "").trim()),
    Arbitrary.filter((typed) => typed !== ""),
  );

/** The characters the form takes before the @ of an email address, apart from letters. */
const mailbox = Arbitrary.schema(
  Schema.String.check(Schema.isPattern(/^[a-z0-9!#$%&'*+/=?^_`{|}~-]{1,12}$/)),
);

const samples = Arbitrary.all({
  /** A one-line box takes no control characters. */
  name: text(/\p{Cc}/gu),
  answer: text(/(?!\n)\p{Cc}/gu),
  mailbox,
});

/** Makes up what `count` people type. The same seed always gives the same text. */
export const planTypedText = (seed: string, count: number) =>
  Arbitrary.sampleEffect(samples, { count, seed, size: 12 }).pipe(Effect.orDie);

/** Writes text so that every character shows, with `\\u{…}` for the ones nobody can see. */
export const showText = (typed: string) =>
  `"${typed
    .replaceAll(/[\\"]/g, String.raw`\$&`)
    .replaceAll(/[\p{C}\p{Z}\p{M}]/gu, (character) =>
      character === " " ? character : `\\u{${(character.codePointAt(0) ?? 0).toString(16)}}`,
    )}"`;
