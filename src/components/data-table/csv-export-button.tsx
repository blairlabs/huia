import { DownloadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MenuItem } from "@/components/ui/menu";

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

export function CsvExportMenuItem({ onClick, exporting, disabled, count }: CsvExportProps) {
  return (
    <MenuItem onClick={onClick} disabled={exporting || disabled}>
      <DownloadIcon />
      {exportLabel(exporting, count)}
    </MenuItem>
  );
}
