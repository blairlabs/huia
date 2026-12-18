import type { ReactNode } from "react";
import { Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Row } from "@/components/layout";
import { Text } from "@/components/text";
import { CsvExportButton } from "@/components/data-table/csv-export-button";

/**
 * Toolbar rendered when `selectedCount > 0` showing the selection count, custom `children`,
 * and optional CSV export and delete actions; returns `null` when nothing is selected.
 */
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
    <Row gap={2} className="flex-wrap items-center rounded-md border bg-muted/40 px-3 py-2">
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
