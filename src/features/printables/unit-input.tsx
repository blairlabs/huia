import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
} from "@/components/ui/number-field";

export type UnitInputUnit = "mm" | "pt";

export function UnitInput({
  id,
  value,
  min,
  max,
  step = 1,
  unit,
  disabled,
  invalid,
  steppers = true,
  ariaLabel,
  ariaDescribedBy,
  onChange,
}: {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit: UnitInputUnit;
  disabled?: boolean;
  invalid?: boolean;
  steppers?: boolean;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  onChange: (value: number) => void;
}) {
  return (
    <NumberField
      id={id}
      value={value}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null && next >= min && next <= max) onChange(next);
      }}
    >
      <NumberFieldGroup>
        {steppers ? <NumberFieldDecrement /> : null}
        <NumberFieldInput
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          aria-describedby={ariaDescribedBy}
          className={steppers ? undefined : "text-start"}
        />
        <span
          className="flex shrink-0 items-center pe-2 text-muted-foreground text-sm"
          aria-hidden="true"
        >
          {unit}
        </span>
        {steppers ? <NumberFieldIncrement /> : null}
      </NumberFieldGroup>
    </NumberField>
  );
}
