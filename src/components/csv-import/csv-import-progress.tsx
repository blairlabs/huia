import { Row } from "@/components/layout";
import {
  Progress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
  ProgressValue,
} from "@/components/ui/progress";
import type { CsvImportProgress } from "@/components/csv-import/csv-import-state";

/** Progress bar showing percentage completion and processed, imported, and failed row counts for a CSV import. */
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
      <Row className="flex-wrap justify-between">
        <ProgressLabel>Import progress</ProgressLabel>
        <ProgressValue className="text-muted-foreground">
          {() =>
            `${progress.processed} / ${progress.total} processed · ${progress.imported} imported · ${failedCount} failed`
          }
        </ProgressValue>
      </Row>
      <ProgressTrack>
        <ProgressIndicator />
      </ProgressTrack>
    </Progress>
  );
}
