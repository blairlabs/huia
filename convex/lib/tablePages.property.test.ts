import { it } from "@effect/vitest";
import { expect } from "vite-plus/test";
import { personSearchText, searchableTerm } from "@/convex/lib/tablePages";
import { propertyOptions, storedName, typedText } from "@/shared/typed-text-test-helper";

it.prop(
  "both ways to encode an accented name are indexed and searched for as the same text",
  { name: storedName(typedText) },
  ({ name }) => {
    const [composed, decomposed] = [name.normalize("NFC"), name.normalize("NFD")];
    const term = searchableTerm(decomposed);

    expect(personSearchText(decomposed, "a@example.com")).toBe(
      personSearchText(composed, "a@example.com"),
    );
    expect(term).toBe(searchableTerm(composed));
    expect(personSearchText(name, "a@example.com")).toContain(term ?? "");
  },
  propertyOptions(200),
);
