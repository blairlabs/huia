import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import type { CsvImportProgress } from "@/components/csv-import/use-csv-import";

export function CsvImportProgressBar({
  progress,
  failedCount,
}: {
  progress: CsvImportProgress;
  failedCount: number;
}) {
  const percent =
    progress.total === 0 ? 0 : Math.round((progress.processed / progress.total) * 100);

  return (
    <Progress value={percent}>
      <ProgressLabel>Import progress</ProgressLabel>
      <ProgressValue>
        {progress.processed} / {progress.total} processed · {progress.imported} imported ·{" "}
        {failedCount} failed
      </ProgressValue>
    </Progress>
  );
}
