import { it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import { expect } from "vite-plus/test";
import { personSchema } from "@/shared/person";
import {
  oneOf,
  propertyOptions,
  storedName,
  typedEmail,
  typedText,
} from "@/shared/typed-text-test-helper";

const outerSpace = Arbitrary.array(oneOf([" ", "\t", "\n", "\u00A0", "\u3000", "\uFEFF"])).pipe(
  Arbitrary.map((spaces) => spaces.join("")),
);

it.prop(
  "a person is stored the same whatever outer spaces or email capitals they type, and cleaning again changes nothing",
  { name: storedName(typedText), email: typedEmail, before: outerSpace, after: outerSpace },
  ({ name, email, before, after }) => {
    const cleaned = personSchema.parse({ name, email });

    const variants = [email.toUpperCase(), email.toLowerCase()].map((variant) =>
      personSchema.parse({ name: before + name + after, email: before + variant + after }),
    );

    expect(variants).toEqual([cleaned, cleaned]);
    expect(personSchema.parse(cleaned)).toEqual(cleaned);
    expect(cleaned.name).toBe(name);
  },
  propertyOptions(200),
);
