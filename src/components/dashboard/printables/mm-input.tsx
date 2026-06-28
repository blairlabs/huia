import { useEffect, useState } from "react";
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
  ariaDescribedBy,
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
  ariaDescribedBy?: string;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  function commitDraft(nextDraft: string) {
    if (nextDraft.trim() === "") {
      setDraft(String(value));
      return;
    }
    const parsed = Number(nextDraft);
    if (Number.isFinite(parsed)) {
      onChange(parsed);
      setDraft(String(parsed));
      return;
    }
    setDraft(String(value));
  }

  return (
    <InputGroup>
      <InputGroupInput
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={draft}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid}
        aria-describedby={ariaDescribedBy}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => commitDraft(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.currentTarget.blur();
          }
        }}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupText>mm</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  );
}
