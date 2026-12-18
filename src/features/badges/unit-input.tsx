import { Text } from "@/components/text";
import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
} from "@/components/ui/number-field";

/** Unit suffix shown beside the numeric value. */
export type UnitInputUnit = "mm" | "pt";

/**
 * Numeric input with a unit suffix and optional steppers; changes are reported
 * only when the value stays within `min` and `max`, with `step` defaulting to 1.
 */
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
        <Text as="span" className="flex shrink-0 items-center pe-2" aria-hidden="true">
          {unit}
        </Text>
        {steppers ? <NumberFieldIncrement /> : null}
      </NumberFieldGroup>
    </NumberField>
  );
}
