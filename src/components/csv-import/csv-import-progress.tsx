import {
  Progress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
  ProgressValue,
} from "@/components/ui/progress";
import type { CsvImportProgress } from "@/components/csv-import/csv-import-state";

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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ProgressLabel>Import progress</ProgressLabel>
        <ProgressValue className="text-muted-foreground">
          {() =>
            `${progress.processed} / ${progress.total} processed · ${progress.imported} imported · ${failedCount} failed`
          }
        </ProgressValue>
      </div>
      <ProgressTrack>
        <ProgressIndicator />
      </ProgressTrack>
    </Progress>
  );
}
