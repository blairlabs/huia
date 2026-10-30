import { Combobox } from "@base-ui/react/combobox";
import { HugeiconsIcon } from "@hugeicons/react";
import { Tick02Icon, UnfoldMoreIcon } from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { COUNTRIES, countryByCode, flagUrl, type Country } from "@/shared/country";

const COUNTRY_ITEMS = [...COUNTRIES];

export function CountryFlag({ code, className }: { code: string; className?: string }) {
  return (
    <img
      src={flagUrl(code)}
      alt=""
      loading="lazy"
      className={cn("h-3.5 w-5 shrink-0 rounded-[2px] object-contain", className)}
    />
  );
}

export function CountrySelect({
  id,
  value,
  onChange,
  onBlur,
  disabled,
  invalid,
  placeholder = "Select a country",
}: {
  id?: string;
  value: string;
  onChange: (code: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
  invalid?: boolean;
  placeholder?: string;
}) {
  const selected = countryByCode(value) ?? null;

  return (
    <Combobox.Root<Country>
      items={COUNTRY_ITEMS}
      value={selected}
      disabled={disabled}
      autoHighlight
      itemToStringLabel={(country) => country.name}
      itemToStringValue={(country) => country.code}
      isItemEqualToValue={(item, current) => item.code === current.code}
      onValueChange={(country) => onChange(country?.code ?? "")}
    >
      <Combobox.InputGroup className="relative flex h-8 w-full items-center rounded-lg border border-input bg-transparent text-sm transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-aria-invalid:border-destructive has-aria-invalid:ring-3 has-aria-invalid:ring-destructive/20 has-disabled:cursor-not-allowed has-disabled:opacity-50 dark:bg-input/30">
        {selected ? <CountryFlag code={selected.code} className="ml-2.5" /> : null}
        <Combobox.Input
          id={id}
          placeholder={placeholder}
          aria-invalid={invalid}
          onBlur={onBlur}
          className={cn(
            "h-full min-w-0 flex-1 bg-transparent pr-8 text-base outline-none placeholder:text-muted-foreground md:text-sm",
            selected ? "pl-2" : "pl-2.5",
          )}
        />
        <Combobox.Trigger
          aria-label="Show countries"
          className="absolute right-2 flex size-4 items-center justify-center text-muted-foreground"
        >
          <HugeiconsIcon icon={UnfoldMoreIcon} strokeWidth={2} className="size-4" />
        </Combobox.Trigger>
      </Combobox.InputGroup>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} align="start" className="isolate z-50">
          <Combobox.Popup className="max-h-[min(20rem,var(--available-height))] w-(--anchor-width) min-w-36 origin-(--transform-origin) overflow-y-auto overscroll-contain rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
            <Combobox.Empty className="px-1.5 py-1 text-sm text-muted-foreground empty:hidden">
              No countries found
            </Combobox.Empty>
            <Combobox.List>
              {(country: Country) => (
                <Combobox.Item
                  key={country.code}
                  value={country}
                  className="relative flex w-full cursor-default items-center gap-2 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                >
                  <CountryFlag code={country.code} />
                  <span className="truncate">{country.name}</span>
                  <Combobox.ItemIndicator className="absolute right-2 flex size-4 items-center justify-center">
                    <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} className="size-4" />
                  </Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
