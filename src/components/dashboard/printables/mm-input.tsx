import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";

export function MmInput({
  id,
  value,
  min,
  max,
  step = 1,
  disabled,
  invalid,
  ariaLabel,
  onChange,
}: {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  invalid?: boolean;
  ariaLabel?: string;
  onChange: (value: number) => void;
}) {
  return (
    <InputGroup>
      <InputGroupInput
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupText>mm</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  );
}
