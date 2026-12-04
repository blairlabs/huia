import type { ReactNode } from "react";
import { Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Row } from "@/components/layout";
import { Text } from "@/components/text";
import { CsvExportButton } from "@/components/data-table/csv-export-button";

export function BulkActionsBar({
  selectedCount,
  onExportSelected,
  exportingSelected = false,
  exportDisabled = false,
  onDelete,
  deleteDisabled = false,
  children,
}: {
  selectedCount: number;
  onExportSelected?: () => void;
  exportingSelected?: boolean;
  exportDisabled?: boolean;
  onDelete?: () => void;
  deleteDisabled?: boolean;
  children?: ReactNode;
}) {
  if (selectedCount === 0) return null;

  return (
    <Row
      gap={2}
      data-single-selection={selectedCount === 1 ? "" : undefined}
      className="relative isolate flex-wrap items-center rounded-md border px-3 py-2 before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:rounded-[calc(var(--radius-md)-1px)] before:bg-muted/40 before:transition-opacity before:duration-120 before:ease-out motion-reduce:before:duration-80 data-single-selection:starting:before:opacity-0"
    >
      <Text variant="muted" className="text-sm tabular-nums">
        {selectedCount} selected
      </Text>
      {children}
      {onExportSelected ? (
        <CsvExportButton
          onClick={onExportSelected}
          exporting={exportingSelected}
          disabled={exportDisabled}
        />
      ) : null}
      {onDelete ? (
        <Button
          variant="destructive-outline"
          size="sm"
          disabled={deleteDisabled}
          onClick={onDelete}
        >
          <Trash2Icon />
          Delete
        </Button>
      ) : null}
    </Row>
  );
}
