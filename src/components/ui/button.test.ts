import { expect, test } from "vite-plus/test";
import type { ButtonProps } from "@/components/ui/button";

test("an icon button without an accessible name does not typecheck", () => {
  // @ts-expect-error -- an icon-only button needs aria-label or aria-labelledby
  const unlabelled: ButtonProps = { size: "icon-sm" };

  expect(unlabelled.size).toBe("icon-sm");
});
