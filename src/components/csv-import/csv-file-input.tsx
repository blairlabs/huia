import { Input } from "@/components/ui/input";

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
