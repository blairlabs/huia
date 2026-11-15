import { DownloadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

function exportLabel(exporting: boolean, count: number | undefined): string {
  if (!exporting) return "Export";

  return count === undefined ? "Exporting…" : `Exporting ${count}…`;
}

export function CsvExportButton({
  onClick,
  exporting,
  disabled = false,
  count,
}: {
  onClick: () => void;
  exporting: boolean;
  disabled?: boolean;
  count?: number;
}) {
  const label = exportLabel(exporting, count);

  return (
    <Button variant="outline" size="sm" onClick={onClick} disabled={exporting || disabled}>
      <DownloadIcon size={16} />
      {label}
    </Button>
  );
}
