import { expect, test } from "vite-plus/test";
import { isDependencyBumpAuthor, prBodyProblems } from "./prBody.ts";

const template = `<!-- intro -->

## Problem

<!-- Explain the problem. -->

## Change

<!-- Explain the fix. -->
`;

test("a body that fills every template section in order passes", () => {
  expect(prBodyProblems(template, "## Problem\n\nIt broke.\n\n## Change\n\nFixed it.\n")).toEqual(
    [],
  );
});

test("a body written without the template names each missing section", () => {
  expect(prBodyProblems(template, "Fixed the thing.\n\nCloses #1")).toEqual([
    'Missing the "## Problem" section.',
    'Missing the "## Change" section.',
  ]);
});

test("a section left with only the template's comment counts as empty", () => {
  expect(
    prBodyProblems(template, "## Problem\n\nIt broke.\n\n## Change\n\n<!-- Explain the fix. -->\n"),
  ).toEqual(['The "## Change" section is empty.']);
});

test("sections out of order fail", () => {
  expect(prBodyProblems(template, "## Change\n\nFixed it.\n\n## Problem\n\nIt broke.\n")).toEqual([
    'Put the sections in this order: "## Problem", "## Change".',
  ]);
});

test("both logins dependabot has used author dependency bumps", () => {
  expect(isDependencyBumpAuthor("app/dependabot")).toBe(true);
  expect(isDependencyBumpAuthor("dependabot[bot]")).toBe(true);
});

test("a dependency bump author is recognised in any case, as GitHub matches logins", () => {
  expect(isDependencyBumpAuthor("App/Dependabot")).toBe(true);
  expect(isDependencyBumpAuthor("Dependabot[bot]")).toBe(true);
});

test("a person and a bot that is not dependabot are still checked", () => {
  expect(isDependencyBumpAuthor("refrains")).toBe(false);
  expect(isDependencyBumpAuthor("github-actions[bot]")).toBe(false);
  expect(isDependencyBumpAuthor("")).toBe(false);
});
