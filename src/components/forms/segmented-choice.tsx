import type { ReactNode } from "react";
import { RadioGroupPrimitive, RadioPrimitive } from "@/components/ui/radio-group";
import {
  SegmentedControl,
  SegmentedControlItem,
  type SegmentedControlSize,
} from "@/components/ui/segmented-control";

export type SegmentedChoiceOption<TValue extends string | number> = {
  value: TValue;
  label: string;
  content?: ReactNode;
};

export function SegmentedChoice<TValue extends string | number>({
  options,
  value,
  onValueChange,
  size,
  ...labelProps
}: {
  options: ReadonlyArray<SegmentedChoiceOption<TValue>>;
  value: TValue;
  onValueChange: (value: TValue) => void;
  size?: SegmentedControlSize;
} & ({ "aria-label": string } | { "aria-labelledby": string })) {
  return (
    <SegmentedControl
      size={size}
      render={
        <RadioGroupPrimitive
          {...labelProps}
          value={value}
          onValueChange={(next) => {
            const option = options.find((candidate) => candidate.value === next);

            if (option) onValueChange(option.value);
          }}
        />
      }
    >
      {options.map((option) => (
        <SegmentedControlItem
          key={option.value}
          aria-label={option.content ? option.label : undefined}
          render={<RadioPrimitive.Root value={option.value} />}
        >
          {option.content ?? option.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}
