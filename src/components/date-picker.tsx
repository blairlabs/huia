import { useState } from "react";
import { CalendarIcon, ClockIcon } from "lucide-react";
import {
  Autocomplete,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
  AutocompletePopup,
} from "@/components/ui/autocomplete";
import { IconText } from "@/components/icon-text";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverPopup, PopoverTrigger } from "@/components/ui/popover";
import { SelectButton } from "@/components/ui/select";
import { dateInputToLocalDate, formatPickerDate, localDateToDateInput } from "@/lib/format";

type DatePickerProps = {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  onBlur?: () => void;
  min?: string;
  disabled?: boolean;
  invalid?: boolean;
  placeholder?: string;
  size?: "sm" | "default";
};

/** Popover calendar date picker operating on `YYYY-MM-DD` strings, enforcing an optional `min` date and starting weeks on Monday. */
export function DatePicker({
  id,
  value,
  onValueChange,
  onBlur,
  min,
  disabled,
  invalid,
  placeholder = "Pick a date",
  size = "default",
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const selected = dateInputToLocalDate(value);
  const minDate = min ? dateInputToLocalDate(min) : undefined;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);

        if (!next) onBlur?.();
      }}
    >
      <PopoverTrigger
        id={id}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        render={<SelectButton size={size} data-placeholder={selected ? undefined : ""} />}
      >
        <IconText icon={<CalendarIcon className="opacity-80" />}>
          {selected ? formatPickerDate(selected) : placeholder}
        </IconText>
      </PopoverTrigger>
      <PopoverPopup align="start" className="w-auto">
        <Calendar
          mode="single"
          weekStartsOn={1}
          selected={selected}
          defaultMonth={selected ?? minDate}
          disabled={minDate ? { before: minDate } : undefined}
          onSelect={(date) => {
            onValueChange(date ? localDateToDateInput(date) : "");
            setOpen(false);
          }}
        />
      </PopoverPopup>
    </Popover>
  );
}

const TIME_OPTIONS = Array.from({ length: 96 }, (_, index) => {
  const hours = String(Math.floor(index / 4)).padStart(2, "0");
  const minutes = String((index % 4) * 15).padStart(2, "0");

  return `${hours}:${minutes}`;
});

function formatTime(hours: number, minutes: number): string | null {
  if (hours > 23 || minutes > 59) return null;

  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function parseTime(value: string): string | null {
  const colon = /^(\d{1,2}):(\d{1,2})$/u.exec(value.trim());

  if (colon) return formatTime(Number(colon[1]), Number(colon[2]));
  const digits = value.replaceAll(/\D/gu, "");

  if (digits.length === 0 || digits.length > 4) return null;

  if (digits.length <= 2) return formatTime(Number(digits), 0);

  return formatTime(Number(digits.slice(0, -2)), Number(digits.slice(-2)));
}

function matchesTime(option: string, query: string): boolean {
  const digits = query.replaceAll(/\D/gu, "");

  if (!digits) return true;
  const optionDigits = option.replace(":", "");

  return optionDigits.startsWith(digits) || optionDigits.replace(/^0/u, "").startsWith(digits);
}

function TimeInput({
  value,
  onValueChange,
  onBlur,
  disabled,
  invalid,
  label,
}: {
  value: string;
  onValueChange: (value: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
  invalid?: boolean;
  label: string;
}) {
  const [draft, setDraft] = useState(value);
  const [syncedValue, setSyncedValue] = useState(value);

  if (value !== syncedValue) {
    setSyncedValue(value);
    setDraft(value);
  }

  function commit(text: string) {
    const time = parseTime(text);

    setDraft(time ?? value);

    if (time && time !== value) onValueChange(time);
  }

  return (
    <Autocomplete
      items={TIME_OPTIONS}
      value={draft}
      filter={matchesTime}
      onValueChange={(next, details) => {
        setDraft(next);

        if (details.reason === "item-press") commit(next);
      }}
    >
      <AutocompleteInput
        aria-label={label}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        placeholder="HH:MM"
        showTrigger={false}
        startAddon={<ClockIcon />}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={() => {
          commit(draft);
          onBlur?.();
        }}
      />
      <AutocompletePopup>
        <AutocompleteList>
          {(option: string) => (
            <AutocompleteItem key={option} value={option}>
              {option}
            </AutocompleteItem>
          )}
        </AutocompleteList>
      </AutocompletePopup>
    </Autocomplete>
  );
}

type DateTimeParts = { date: string; time: string };

function splitDateTime(value: string): DateTimeParts {
  const [date = "", time = ""] = value.split("T");

  return { date, time: time.slice(0, 5) };
}

/** Combined date and `HH:MM` time picker operating on `YYYY-MM-DDTHH:MM` strings, disabling time input until a date is chosen and defaulting new dates to `09:00`. */
export function DateTimePicker({
  id,
  value,
  onValueChange,
  onBlur,
  min,
  disabled,
  invalid,
}: Omit<DatePickerProps, "placeholder">) {
  const { date, time } = splitDateTime(value);
  const minDate = min ? splitDateTime(min).date : undefined;

  function update(nextDate: string, nextTime: string) {
    onValueChange(nextDate ? `${nextDate}T${nextTime || "09:00"}` : "");
  }

  return (
    <div className="grid w-full grid-cols-[minmax(0,1fr)_8rem] gap-2">
      <DatePicker
        id={id}
        value={date}
        min={minDate}
        disabled={disabled}
        invalid={invalid}
        onBlur={onBlur}
        onValueChange={(nextDate) => update(nextDate, time)}
      />
      <TimeInput
        label="Time"
        value={time}
        disabled={disabled || !date}
        invalid={invalid}
        onBlur={onBlur}
        onValueChange={(nextTime) => update(date, nextTime)}
      />
    </div>
  );
}
