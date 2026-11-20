import { expect, test } from "vite-plus/test";
import type { ButtonProps } from "@/components/ui/button";

type AssertNotAssignable<Left, Right> = [Left] extends [Right] ? never : true;

test("an icon button without an accessible name does not typecheck", () => {
  const unlabelled = { size: "icon-sm" } as const;
  const notButtonProps: AssertNotAssignable<typeof unlabelled, ButtonProps> = true;

  expect(unlabelled.size).toBe("icon-sm");
  expect(notButtonProps).toBe(true);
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
