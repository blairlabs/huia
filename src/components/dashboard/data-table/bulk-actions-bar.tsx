import type { ReactNode } from "react";
import { Row } from "@/components/layout";
import { Text } from "@/components/text";

export function BulkActionsBar({
  selectedCount,
  children,
}: {
  selectedCount: number;
  children: ReactNode;
}) {
  if (selectedCount === 0) return null;

  return (
    <Row gap={2} className="flex-wrap items-center rounded-md border bg-muted/40 px-3 py-2">
      <Text variant="muted" className="text-sm tabular-nums">
        {selectedCount} selected
      </Text>
      {children}
    </Row>
  );
}
