import { DownloadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CsvExportButton({
  onClick,
  exporting,
  count,
}: {
  onClick: () => void;
  exporting: boolean;
  count?: number;
}) {
  const label = exporting ? (count === undefined ? "Exporting…" : `Exporting ${count}…`) : "Export";

  return (
    <Button variant="outline" size="sm" onClick={onClick} disabled={exporting}>
      <DownloadIcon size={16} />
      {label}
    </Button>
  );
}
