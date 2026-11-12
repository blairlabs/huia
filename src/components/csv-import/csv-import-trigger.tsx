import { UploadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogTrigger } from "@/components/ui/dialog";

export function CsvImportTrigger() {
  return (
    <DialogTrigger
      render={
        <Button variant="outline" size="sm">
          <UploadIcon size={16} />
          Import
        </Button>
      }
    />
  );
}
