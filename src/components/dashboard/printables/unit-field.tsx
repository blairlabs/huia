import { Label } from "@/components/ui/label";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { UnitInput, type UnitInputUnit } from "@/components/dashboard/printables/unit-input";
import type {
  FieldIssueFn,
  HasIssueFn,
} from "@/components/dashboard/printables/printables-form-props";

export function FieldError({ id, message }: { id?: string; message: string | undefined }) {
  if (!message) return null;

  return (
    <Text id={id} role="alert" variant="muted" className="text-xs text-destructive">
      {message}
    </Text>
  );
}

export function UnitField({
  label,
  path,
  value,
  min,
  max,
  step = 1,
  unit,
  id,
  className,
  hideError,
  ariaLabel,
  onChange,
  fieldIssue,
  hasIssue,
}: {
  label: string;
  path: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: UnitInputUnit;
  id?: string;
  className?: string;
  hideError?: boolean;
  ariaLabel?: string;
  onChange: (value: number) => void;
  fieldIssue: FieldIssueFn;
  hasIssue: HasIssueFn;
}) {
  const inputId = id ?? path;
  const errorId = `${inputId}-error`;
  const message = fieldIssue(path);

  return (
    <Stack gap={2} className={className}>
      <Label htmlFor={inputId}>{label}</Label>
      <UnitInput
        id={inputId}
        min={min}
        max={max}
        step={step}
        unit={unit}
        value={value}
        invalid={hasIssue(path)}
        ariaLabel={ariaLabel}
        ariaDescribedBy={message && !hideError ? errorId : undefined}
        onChange={onChange}
      />
      {hideError ? null : <FieldError id={errorId} message={message} />}
    </Stack>
  );
}
