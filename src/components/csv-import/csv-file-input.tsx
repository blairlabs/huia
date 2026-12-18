import { Input } from "@/components/ui/input";

/** CSV file input (`accept=".csv,text/csv"`) that resets its input value after each change so selecting the same file again still fires `onFile`. */
export function CsvFileInput({
  id,
  disabled,
  onFile,
}: {
  id?: string;
  disabled?: boolean;
  onFile: (file: File | undefined) => void;
}) {
  return (
    <Input
      id={id}
      type="file"
      accept=".csv,text/csv"
      disabled={disabled}
      onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        onFile(file);
      }}
    />
  );
}
