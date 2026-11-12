import { useState } from "react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";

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
  ariaLabel?: string;
  ariaDescribedBy?: string;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  const [isEditing, setIsEditing] = useState(false);
  const shownValue = isEditing ? draft : String(value);

  function parseDraft(nextDraft: string): number | null {
    const parsed = Number(nextDraft.trim() || Number.NaN);

    if (!Number.isFinite(parsed)) return null;

    return Math.min(max, Math.max(min, parsed)) === parsed ? parsed : null;
  }

  function updateDraft(nextDraft: string) {
    setDraft(nextDraft);
    const parsed = parseDraft(nextDraft);

    if (parsed !== null) onChange(parsed);
  }

  function commitDraft(nextDraft: string) {
    const parsed = parseDraft(nextDraft);

    if (parsed === null) {
      setDraft(String(value));

      return;
    }

    onChange(parsed);
    setDraft(String(parsed));
  }

  return (
    <InputGroup>
      <InputGroupInput
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={shownValue}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-describedby={ariaDescribedBy}
        onFocus={() => {
          setDraft(String(value));
          setIsEditing(true);
        }}
        onChange={(e) => updateDraft(e.target.value)}
        onBlur={() => {
          setIsEditing(false);
          commitDraft(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.currentTarget.blur();
          }
        }}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupText>{unit}</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  );
}
