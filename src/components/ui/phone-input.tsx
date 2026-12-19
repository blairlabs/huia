"use client";

import { useRef } from "react";
import { cn } from "@/lib/utils";
import { ChevronsUpDownIcon } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxTrigger,
} from "@/components/ui/combobox";
import { useOrgCountry } from "@/hooks/use-org-country";
import { phoneCountries, replacePhoneCountry, replacePhoneInput } from "@/shared/phone";
import type { PhoneAnswerInput, PhoneCountry } from "@/shared/phone";

function countryLabel(country: PhoneCountry) {
  return `${country.name} ${country.dialCode} ${country.code}`;
}

function caretAfterDigits(text: string, digits: number) {
  let seen = 0;

  for (let index = 0; index < text.length; index += 1) {
    if (/\d/u.test(text[index] ?? "")) seen += 1;

    if (seen === digits) return index + 1;
  }

  return text.length;
}

function digitCount(text: string) {
  return text.replaceAll(/\D/gu, "").length;
}

/** Searchable country combobox displaying the selected country's flag and dialling code, or `null` if `value` is unsupported. */
export function PhoneCountryPicker({
  value,
  onChange,
  disabled,
  invalid,
  className,
}: {
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
}) {
  const countries = phoneCountries();
  const selected = countries.find((country) => country.code === value);

  if (!selected) return null;

  return (
    <Combobox
      items={countries}
      value={selected}
      onValueChange={(next) => {
        if (next) onChange(next.code);
      }}
      itemToStringLabel={countryLabel}
      isItemEqualToValue={(item, candidate) => item.code === candidate.code}
    >
      <ComboboxTrigger
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-label={`Country code: ${selected.name} ${selected.dialCode}`}
        className={cn(
          "flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/24 disabled:pointer-events-none aria-invalid:text-destructive",
          className,
        )}
      >
        <span aria-hidden="true">{selected.flag}</span>
        <span className="tabular-nums">{selected.dialCode}</span>
        <ChevronsUpDownIcon className="size-3.5 opacity-60" />
      </ComboboxTrigger>
      <ComboboxPopup>
        <ComboboxInput showTrigger={false} placeholder="Search countries…" autoFocus />
        <ComboboxEmpty>No countries match.</ComboboxEmpty>
        <ComboboxList>
          {(country: PhoneCountry) => (
            <ComboboxItem key={country.code} value={country}>
              <span className="flex min-w-0 items-center gap-2">
                <span aria-hidden="true">{country.flag}</span>
                <span className="truncate">{country.name}</span>
                <span className="ms-auto ps-2 tabular-nums text-muted-foreground">
                  {country.dialCode}
                </span>
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}

/** Telephone input with a country picker that defaults to `value.country` or the Organisation's Country and preserves digit-relative caret position during formatting. */
export function PhoneInput({
  id,
  value,
  onChange,
  onBlur,
  invalid,
  disabled,
}: {
  id: string;
  value: PhoneAnswerInput | null;
  onChange: (value: PhoneAnswerInput) => void;
  onBlur?: () => void;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const countries = phoneCountries();
  const orgCountry = useOrgCountry();
  const inputRef = useRef<HTMLInputElement>(null);
  const text = value?.text ?? "";

  const selected =
    countries.find((country) => country.code === (value?.country ?? "")) ??
    countries.find((country) => country.code === orgCountry) ??
    countries[0];

  function handleTextChange(next: string) {
    if (!selected) return;

    const digits = digitCount(next.slice(0, inputRef.current?.selectionStart ?? next.length));

    const formatted = replacePhoneInput({ country: selected.code, text }, next);

    onChange(formatted);

    if (formatted.text === next) return;

    requestAnimationFrame(() => {
      const input = inputRef.current;

      if (!input) return;

      const caret = caretAfterDigits(input.value, digits);

      input.setSelectionRange(caret, caret);
    });
  }

  function handleCountryChange(country: PhoneCountry) {
    onChange(replacePhoneCountry({ country: selected?.code ?? country.code, text }, country.code));
  }

  if (!selected) return null;

  return (
    <InputGroup>
      <InputGroupAddon align="inline-start">
        <PhoneCountryPicker
          value={selected.code}
          disabled={disabled}
          invalid={invalid}
          onChange={(code) => {
            const country = countries.find((entry) => entry.code === code);

            if (country) handleCountryChange(country);
          }}
        />
      </InputGroupAddon>
      <InputGroupInput
        ref={inputRef}
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        className="tabular-nums"
        value={text}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        onChange={(event) => handleTextChange(event.target.value)}
        onBlur={onBlur}
      />
    </InputGroup>
  );
}
