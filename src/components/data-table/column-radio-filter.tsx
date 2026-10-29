import { HugeiconsIcon } from "@hugeicons/react";
import { FilterIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type FilterOption<T extends string> = { value: T; label: string };

export function ColumnRadioFilter<T extends string>({
  menuLabel,
  value,
  options,
  labels,
  onChange,
}: {
  menuLabel: string;
  value: T;
  options: readonly FilterOption<T>[];
  labels: Record<T, string>;
  onChange: (value: T) => void;
}) {
  const isOptionValue = (candidate: string): candidate is T =>
    options.some((option) => option.value === candidate);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" size="sm">
            <HugeiconsIcon icon={FilterIcon} size={14} />
            {labels[value]}
          </Button>
        }
      />
      <DropdownMenuContent align="start" className="w-max min-w-44">
        <DropdownMenuLabel>{menuLabel}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(nextValue) => {
            if (isOptionValue(nextValue)) onChange(nextValue);
          }}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              className="whitespace-nowrap"
            >
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
