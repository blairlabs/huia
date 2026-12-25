import { FunnelIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Menu,
  MenuPopup,
  MenuGroupLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from "@/components/ui/menu";

type FilterOption<T extends string> = { value: T; label: string };

/** Single-select radio filter menu for a data table column, invoking `onChange` only when the selected value matches `options`. */
export function ColumnRadioFilter<T extends string>({
  menuLabel,
  value,
  options,
  disabled = false,
  onChange,
}: {
  menuLabel: string;
  value: T;
  options: readonly FilterOption<T>[];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  const isOptionValue = (candidate: string): candidate is T =>
    options.some((option) => option.value === candidate);

  const selectedLabel = options.find((option) => option.value === value)?.label;

  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-label={`${menuLabel}: ${selectedLabel}`}
          >
            <FunnelIcon />
            {selectedLabel}
          </Button>
        }
      />
      <MenuPopup align="start" className="w-max min-w-44">
        <MenuRadioGroup
          value={value}
          onValueChange={(nextValue: string) => {
            if (isOptionValue(nextValue)) onChange(nextValue);
          }}
        >
          <MenuGroupLabel>{menuLabel}</MenuGroupLabel>
          {options.map((option) => (
            <MenuRadioItem key={option.value} value={option.value} className="whitespace-nowrap">
              {option.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}
