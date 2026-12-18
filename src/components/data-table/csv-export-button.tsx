import { DownloadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MenuItem } from "@/components/ui/menu";

/** Shared props for CSV export triggers, controlling click handling, disabled state, and exporting progress label. */
export type CsvExportProps = {
  onClick: () => void;
  exporting: boolean;
  disabled?: boolean;
  count?: number;
};

function exportLabel(exporting: boolean, count: number | undefined): string {
  if (!exporting) return "Export";

  return count === undefined ? "Exporting…" : `Exporting ${count}…`;
}

/** Small button for triggering a CSV export, disabled while `exporting` or `disabled` and showing optional row `count` progress. */
export function CsvExportButton({
  onClick,
  exporting,
  disabled = false,
  count,
  variant = "outline",
  className,
}: CsvExportProps & { variant?: "outline" | "ghost"; className?: string }) {
  return (
    <Button
      variant={variant}
      size="sm"
      onClick={onClick}
      disabled={exporting || disabled}
      className={className}
    >
      <DownloadIcon />
      {exportLabel(exporting, count)}
    </Button>
  );
}

/** Menu item variant of `CsvExportButton`, disabled while `exporting` or `disabled` and showing optional row `count` progress. */
export function CsvExportMenuItem({ onClick, exporting, disabled, count }: CsvExportProps) {
  return (
    <MenuItem onClick={onClick} disabled={exporting || disabled}>
      <DownloadIcon />
      {exportLabel(exporting, count)}
    </MenuItem>
  );
}
