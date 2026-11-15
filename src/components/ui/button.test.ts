import { expect, test } from "vite-plus/test";
import type { ButtonProps } from "@/components/ui/button";

test("an icon button without an accessible name does not typecheck", () => {
  // @ts-expect-error -- an icon-only button needs aria-label or aria-labelledby
  const unlabelled: ButtonProps = { size: "icon-sm" };

  expect(unlabelled.size).toBe("icon-sm");
});

test("an icon button named by aria-label or aria-labelledby typechecks", () => {
  const labelled: ButtonProps[] = [
    { size: "icon", "aria-label": "Close" },
    { size: "icon-lg", "aria-labelledby": "sponsor-logos-heading" },
  ];

  expect(labelled).toHaveLength(2);
});

test("a text button needs no aria-label", () => {
  const text: ButtonProps = { size: "sm", children: "Save" };

  expect(text.size).toBe("sm");
});
