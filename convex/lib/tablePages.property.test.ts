import { it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import { expect } from "vite-plus/test";
import { personSearchText, searchableTerm } from "@/convex/lib/tablePages";
import { personSchema } from "@/shared/person";
import {
  oneOf,
  propertyOptions,
  storedName,
  typedEmail,
  typedText,
} from "@/shared/typed-text-test-helper";

const MAX_QUERY_WORDS = 16;
const MAX_WORD_BYTES = 31;

/**
 * Splits text into words as Convex search does.
 *
 * Checked against its source and a local backend: it
 * splits on anything but a letter or digit, ignores case and skips words over 31 UTF-8 bytes, which
 * is 15 Cyrillic letters or 10 Chinese characters.
 */
function convexSearchWords(text: string): string[] {
  return (text.match(/[\p{Alphabetic}\p{N}]+/gu) ?? [])
    .filter((word) => new TextEncoder().encode(word).length <= MAX_WORD_BYTES)
    .map((word) => Array.from(word, (letter) => letter.toLowerCase()).join(""));
}

/** Whether Convex returns a document for a query: any whole word matches, or the last as a prefix. */
function convexSearchFinds(searchText: string, term: string): boolean {
  const indexed = convexSearchWords(searchText);
  const query = convexSearchWords(term).slice(0, MAX_QUERY_WORDS);
  const last = query.at(-1);

  return (
    query.some((word) => indexed.includes(word)) ||
    (last !== undefined && indexed.some((word) => word.startsWith(last)))
  );
}

function hasSearchableWord(text: string): boolean {
  return convexSearchWords(text.normalize("NFC")).length > 0;
}

const searchablePerson = Arbitrary.all({
  name: storedName(typedText).pipe(Arbitrary.filter(hasSearchableWord)),
  email: typedEmail.pipe(Arbitrary.filter(hasSearchableWord)),
}).pipe(Arbitrary.map((person) => personSchema.parse(person)));

it.prop(
  "a stored person is found by their own name or email, however their accents are encoded",
  {
    person: searchablePerson,
    searchBy: oneOf(["name", "email"]),
    storedForm: oneOf(["NFC", "NFD"]),
    typedForm: oneOf(["NFC", "NFD"]),
  },
  ({ person, searchBy, storedForm, typedForm }) => {
    const searchText = personSearchText(person.name.normalize(storedForm), person.email);
    const term = searchableTerm(` ${person[searchBy].normalize(typedForm)} `);

    expect(term).not.toBeNull();
    expect(convexSearchFinds(searchText, term ?? "")).toBe(true);
  },
  propertyOptions(300),
);
