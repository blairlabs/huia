import { zid } from "convex-helpers/server/zod4";
import { isValidElement } from "react";
import type { ReactNode } from "react";
import { expect, test } from "vite-plus/test";
import { Button } from "@/components/ui/button";
import type { BadgePrintOutput } from "@/features/badges/badge-print-output";
import type { BadgePrintOutcome } from "@/features/badges/use-badge-print";
import { PrintBadgesDialog } from "@/features/participants/print-badges-dialog";

type ClickableProps = { onClick?: () => void; children?: ReactNode };

function findButtonAction(node: ReactNode, label: string): (() => void) | undefined {
  if (Array.isArray(node)) {
    const siblings: readonly ReactNode[] = node;

    for (const child of siblings) {
      const action = findButtonAction(child, label);

      if (action) return action;
    }

    return undefined;
  }

  if (!isValidElement<ClickableProps>(node)) return undefined;
  const { children, onClick } = node.props;

  if (node.type === Button && Array.isArray(children) && children.includes(label)) {
    return onClick;
  }

  return findButtonAction(children, label);
}

test.each([
  { label: "Print", output: "print" },
  { label: "Download PDF", output: "download" },
])(
  "$label keeps the badge dialog open on failure and closes it after a successful retry",
  async ({ label, output }) => {
    const outputs: BadgePrintOutput[] = [];
    let open = true;
    let attempt = Promise.withResolvers<BadgePrintOutcome>();

    const tree = PrintBadgesDialog({
      eventId: zid("events").parse("event"),
      registrationIds: [zid("registrations").parse("registration")],
      open,
      onOpenChange: (next) => {
        open = next;
      },
      printBadges: (_batch, requestedOutput) => {
        outputs.push(requestedOutput);

        return attempt.promise;
      },
      batchOutput: null,
      busy: false,
    });

    const click = findButtonAction(tree, label);

    if (!click) throw new Error(`Badge dialog button not found: ${label}`);

    click();
    expect(open).toBe(true);
    attempt.resolve({ ok: false });
    await attempt.promise;
    expect(open).toBe(true);

    attempt = Promise.withResolvers<BadgePrintOutcome>();
    click();
    expect(open).toBe(true);
    attempt.resolve({ ok: true });
    await attempt.promise;
    expect(open).toBe(false);
    expect(outputs).toEqual([output, output]);
  },
);
