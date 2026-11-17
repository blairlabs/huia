import { COLOR_PICKER_FALLBACK } from "@/shared/design-colors";
import { useId, useState } from "react";

import { Row } from "@/components/layout";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { HEX_COLOR } from "@/shared/color";

const swatchClassName =
  "size-9 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-input bg-background p-0 shadow-xs/5 outline-none ring-ring/24 focus-visible:border-ring focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-64 sm:size-8 dark:bg-input/32 [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none";

export function colorPickerSwatchValue(value: string, fallback: string): string {
  return HEX_COLOR.test(value) ? value : fallback;
}

export type ColorPickerProps = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
  fallbackColor?: string;
  swatchAriaLabel?: string;
  hexAriaLabel?: string;
  hexInputClassName?: string;
  className?: string;
};

export function ColorPicker({
  id,
  value,
  onChange,
  onBlur,
  disabled,
  fallbackColor = COLOR_PICKER_FALLBACK,
  swatchAriaLabel = "Colour",
  hexAriaLabel = "Colour hex code",
  hexInputClassName,
  className,
}: ColorPickerProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const [draft, setDraft] = useState(value);
  const [syncedValue, setSyncedValue] = useState(value);

  if (value !== syncedValue) {
    setSyncedValue(value);
    setDraft(value);
  }

  function commitColor(next: string) {
    setDraft(next);
    onChange(next);
  }

  return (
    <Row gap={2} className={className}>
      <input
        id={fieldId}
        type="color"
        value={colorPickerSwatchValue(value, fallbackColor)}
        disabled={disabled}
        aria-label={swatchAriaLabel}
        className={swatchClassName}
        onBlur={onBlur}
        onChange={(e) => commitColor(e.target.value)}
      />
      <Input
        value={draft}
        disabled={disabled}
        aria-label={hexAriaLabel}
        className={cn("w-32", hexInputClassName)}
        onBlur={onBlur}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);

          if (HEX_COLOR.test(next)) {
            onChange(next);
          }
        }}
      />
    </Row>
  );
}
