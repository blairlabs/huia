import { HugeiconsIcon } from "@hugeicons/react";
import { FileImportIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { DialogTrigger } from "@/components/ui/dialog";

export function CsvImportTrigger() {
  return (
    <DialogTrigger
      render={
        <Button variant="outline" size="sm">
          <HugeiconsIcon icon={FileImportIcon} size={16} />
          Import
        </Button>
      }
    />
  );
}
