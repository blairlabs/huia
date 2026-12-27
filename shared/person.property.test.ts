import { it } from "@effect/vitest";
import * as Arbitrary from "effect/Arbitrary";
import { expect } from "vite-plus/test";
import { personEmailSchema, personSchema } from "@/shared/person";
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
  "cleaning a name and email a second time changes nothing",
  { name: storedName(typedText), email: typedEmail, before: outerSpace, after: outerSpace },
  ({ name, email, before, after }) => {
    const cleaned = personSchema.parse({
      name: before + name + after,
      email: before + email + after,
    });

    expect(cleaned.name).toBe(name);
    expect(personSchema.parse(cleaned)).toEqual(cleaned);
  },
  propertyOptions(200),
);

it.prop(
  "an email typed with other capitals or outer spaces is still one person's",
  { email: typedEmail, before: outerSpace, after: outerSpace },
  ({ email, before, after }) => {
    const variants = [email.toUpperCase(), email.toLowerCase(), before + email + after];

    expect(new Set(variants.map((variant) => personEmailSchema.parse(variant))).size).toBe(1);
  },
  propertyOptions(200),
);
