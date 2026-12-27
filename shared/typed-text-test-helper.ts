import * as Arbitrary from "effect/Arbitrary";
import * as Schema from "effect/Schema";
import { isValidEmail } from "@/shared/email";
import { EMAIL_MAX_CHARS, PERSON_NAME_MAX_CHARS } from "@/shared/limits";

const FIXED_SEED = 20_261_227;

/** The options `it.prop` and `it.effect.prop` take last. */
export type PropertyOptions = { arbitrary: Arbitrary.CheckOptions };

/**
 * Makes a property test try the same `runs` inputs every time.
 *
 * To try 5,000 new inputs per property, with a random seed:
 *
 * `PROPERTY_RUNS=5000 VITEST_MAX_WORKERS=1 NODE_OPTIONS=--max-old-space-size=512 pnpm exec vp test run property.test --testTimeout=0`
 *
 * That takes about two minutes and 1 GB of memory. A failure prints the shortest failing input and a
 * `Replay` token that starts with the seed; pass the token as `PROPERTY_REPLAY`, with `-t` and the
 * test's name, to run that input again.
 */
export function propertyOptions(runs: number): PropertyOptions {
  const { PROPERTY_RUNS, PROPERTY_REPLAY } = process.env;

  if (PROPERTY_REPLAY) return { arbitrary: { replay: PROPERTY_REPLAY } };

  if (PROPERTY_RUNS) return { arbitrary: { runs: Number(PROPERTY_RUNS) } };

  return { arbitrary: { runs, seed: FIXED_SEED } };
}

/**
 * Lets the memory of a case's parsed documents be freed before the next case.
 *
 * happy-dom holds documents through weak references, which JavaScript keeps alive until the current
 * task ends, and a property test otherwise runs every case in one task.
 */
export async function endTask(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve);
  });
}

/** Generates one of `values`. */
export function oneOf<const Value extends string | number | boolean>(
  values: readonly [Value, ...Value[]],
): Arbitrary.Arbitrary<Value> {
  return Arbitrary.schema(Schema.Literals(values));
}

/** Generates from one of `choices`, picked evenly. */
export function anyOf<Value>(
  choices: readonly [Arbitrary.Arbitrary<Value>, ...Arbitrary.Arbitrary<Value>[]],
): Arbitrary.Arbitrary<Value> {
  const lastIndex = choices.length - 1;
  const index = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: lastIndex }));

  return Arbitrary.flatMap(Arbitrary.schema(index), (position) => choices[position] ?? choices[0]);
}

const WORDS = [
  "a",
  "Ada",
  "O'Brien",
  "Māori",
  "Jose\u0301",
  "José",
  "İpek",
  "Straße",
  "ΟΔΥΣΣΕΥΣ",
  "Наталья",
  "山田太郎",
  "สมชาย",
  "محمد",
  "דוד",
  "नमस्ते",
  "\u{20BB7}野",
  "👩‍👩‍👧",
  "👍🏽",
  "🇳🇿",
  "0",
  "007",
  "1e5",
  "2026-01-02",
  "1/2",
  "TRUE",
] as const;

const PUNCTUATION = [
  " ",
  "'",
  '"',
  ",",
  ";",
  "|",
  "=",
  "+",
  "-",
  "@",
  "&",
  "<b>",
  "</p>",
  "<!--",
  "&amp;",
  "=1+1",
  "'=1+1",
  "\\",
  "{{name}}",
  "\u00A0",
  "\u200B",
  "\u200D",
  "\u202E",
  "\u2028",
  "\uFEFF",
] as const;

const LINE_BREAKS = ["\t", "\n", "\r\n", "\r"] as const;

const plainText = Arbitrary.schema(Schema.String).pipe(
  Arbitrary.filter(
    (text) => text.isWellFormed() && !/[\p{Cc}\p{Noncharacter_Code_Point}\uFFFD]/u.test(text),
  ),
);

function joined(pieces: Parameters<typeof anyOf<string>>[0]): Arbitrary.Arbitrary<string> {
  return Arbitrary.array(anyOf(pieces)).pipe(Arbitrary.map((parts) => parts.join("")));
}

/** Generates what fits in a single-line input, where a browser drops line breaks. */
export const typedLine = joined([oneOf(WORDS), oneOf(PUNCTUATION), plainText]);

/** Generates what a textarea, a multi-line spreadsheet cell or an MCP client can send. */
export const typedText = joined([oneOf(WORDS), oneOf(PUNCTUATION), oneOf(LINE_BREAKS), plainText]);

/** Repeats `text` to just under, exactly and just over `limit` UTF-16 code units. */
export function aroundLimit(limit: number): Arbitrary.Arbitrary<string> {
  return Arbitrary.all([oneOf(["x", "é", "👍", " x"]), oneOf([0, -1, 1])]).pipe(
    Arbitrary.map(([unit, offset]) => {
      const length = limit + offset;
      const rest = length % unit.length;

      return "a".repeat(rest) + unit.repeat((length - rest) / unit.length);
    }),
  );
}

/** Generates names the app accepts, already trimmed as it stores them. `text` is what can be typed. */
export function storedName(text: Arbitrary.Arbitrary<string>): Arbitrary.Arbitrary<string> {
  return anyOf([text, text, text, aroundLimit(PERSON_NAME_MAX_CHARS)]).pipe(
    Arbitrary.map((name) => name.trim() || "Ada"),
    Arbitrary.filter((name) => Array.from(name).length <= PERSON_NAME_MAX_CHARS),
  );
}

const emailLocalPart = Arbitrary.array(
  oneOf(["a", "Z", "0", ".", "+", "-", "_", "'", "=", "/", "?", "#", "&", "{", "é", "日", "Ω"]),
  { minLength: 1 },
).pipe(Arbitrary.map((parts) => parts.join("")));

/** Generates email addresses the app accepts, as a person types them, up to the longest allowed. */
export const typedEmail = Arbitrary.all([
  emailLocalPart,
  oneOf(["example.com", "Mail.Example.CO.NZ", "bücher.example", "x-1.example"]),
  oneOf([false, false, false, true]),
]).pipe(
  Arbitrary.map(([local, domain, longest]) => {
    const address = `${local}@${domain}`;

    return longest ? "a".repeat(EMAIL_MAX_CHARS - address.length) + address : address;
  }),
  Arbitrary.filter(isValidEmail),
);
