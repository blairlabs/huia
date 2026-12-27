import { it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { beforeAll, expect, vi } from "vite-plus/test";
import { buildWaitlistCsv, parseWaitlistCsv } from "@/features/waitlist/waitlist-csv";
import { TestFileReader } from "@/lib/csv-test-helper";
import { csvBlob } from "@/lib/csv";
import { personSchema } from "@/shared/person";
import {
  propertyOptions,
  storedName,
  typedEmail,
  typedText,
} from "@/shared/typed-text-test-helper";

const people = Arbitrary.array(
  Arbitrary.all({ name: storedName(typedText), email: typedEmail }).pipe(
    Arbitrary.map((person) => personSchema.parse(person)),
  ),
  { minLength: 1 },
);

beforeAll(() => {
  vi.stubGlobal("FileReader", TestFileReader);
});

it.effect.prop(
  "importing an exported waitlist gives the same names and emails",
  [people],
  ([entries]) =>
    Effect.promise(async () => {
      const csv = buildWaitlistCsv(
        entries.map((person) => ({ ...person, _creationTime: Date.UTC(2026, 0, 2) })),
        "Pacific/Auckland",
      );

      const parsed = await parseWaitlistCsv(new File([csvBlob(csv)], "waitlist.csv"));

      const imported = Result.map(parsed, ({ rows }) =>
        rows.map(({ name, email }) => personSchema.parse({ name, email })),
      );

      expect(imported).toEqual(Result.succeed(entries));
    }),
  propertyOptions(200),
);
