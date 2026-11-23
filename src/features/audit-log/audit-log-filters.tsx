import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { CalendarIcon, FunnelIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { DatePicker } from "@/components/date-picker";
import { Row, Stack } from "@/components/layout";
import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { Label } from "@/components/ui/label";
import { Popover, PopoverClose, PopoverPopup, PopoverTrigger } from "@/components/ui/popover";
import { useSearchTermInput } from "@/hooks/use-search-term-input";
import { dateInputToLocalDate, formatPickerDate } from "@/lib/format";
import {
  EMPTY_AUDIT_DATE_RANGE,
  type AuditDateRange,
  type AuditFilterKind,
  type AuditFilterOption,
  type useAuditLogFilters,
} from "@/features/audit-log/use-audit-log-filters";

function FilterPicker({
  kind,
  label,
  value,
  onChange,
}: {
  kind: AuditFilterKind;
  label: string;
  value?: AuditFilterOption;
  onChange: (option: AuditFilterOption | null) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            className="max-w-40"
            aria-label={value ? `${label}, ${value.label}` : label}
          />
        }
      >
        <FunnelIcon />
        <span className="truncate">{value?.label ?? label}</span>
      </PopoverTrigger>
      <PopoverPopup align="start" className="w-64">
        {open ? (
          <FilterPickerOptions
            kind={kind}
            label={label}
            value={value}
            onChange={(next) => {
              onChange(next);
              setOpen(false);
            }}
          />
        ) : null}
      </PopoverPopup>
    </Popover>
  );
}

function FilterPickerOptions({
  kind,
  label,
  value,
  onChange,
}: {
  kind: AuditFilterKind;
  label: string;
  value?: AuditFilterOption;
  onChange: (option: AuditFilterOption | null) => void;
}) {
  const inputId = useId();
  const [term, setTerm] = useState<string>();
  const { typedTerm, onInputChange } = useSearchTermInput(term, setTerm);

  const { data, isFetching } = useQuery(
    convexQuery(api.auditLog.filterOptions, { kind, term: term ?? "" }),
  );

  const options = data ?? [];

  return (
    <Stack gap={2}>
      <Label htmlFor={inputId}>{label}</Label>
      <Combobox
        items={options}
        inline
        open
        filter={null}
        value={value ?? null}
        inputValue={typedTerm}
        onValueChange={(next) => {
          onChange(next);
        }}
        onInputValueChange={(next, details) => {
          if (details.reason === "input-change") onInputChange(next);
        }}
        itemToStringLabel={(option) => option.label}
        isItemEqualToValue={(option, active) =>
          option.value === active.value && option.label === active.label
        }
      >
        <ComboboxInput
          id={inputId}
          aria-label={`Search ${label.toLowerCase()}`}
          size="sm"
          showTrigger={false}
          placeholder="Search options…"
        />
        <ComboboxEmpty>
          {isFetching || typedTerm.trim() !== (term ?? "") ? "Searching…" : "No matches"}
        </ComboboxEmpty>
        <ComboboxList className="max-h-48">
          {(option: AuditFilterOption) => (
            <ComboboxItem key={`${option.value}:${option.label}`} value={option}>
              {option.label}
            </ComboboxItem>
          )}
        </ComboboxList>
      </Combobox>
      {value ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            onChange(null);
          }}
        >
          Clear {label.toLowerCase()}
        </Button>
      ) : null}
    </Stack>
  );
}

function dateRangeLabel({ from, through }: AuditDateRange) {
  const start = dateInputToLocalDate(from);
  const end = dateInputToLocalDate(through);

  if (start && from === through) return formatPickerDate(start);

  if (start && end) return `${formatPickerDate(start)} – ${formatPickerDate(end)}`;

  if (start) return `From ${formatPickerDate(start)}`;

  if (end) return `Through ${formatPickerDate(end)}`;

  return "Date range";
}

function DateRangeFilter({
  range,
  onChange,
}: {
  range: AuditDateRange;
  onChange: (range: AuditDateRange) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            aria-label={
              range.from || range.through ? `Date range, ${dateRangeLabel(range)}` : "Date range"
            }
          />
        }
      >
        <CalendarIcon />
        {dateRangeLabel(range)}
      </PopoverTrigger>
      <PopoverPopup align="start">
        <Stack gap={4}>
          <div className="grid grid-cols-2 gap-3">
            <Stack gap={2}>
              <Label htmlFor="audit-date-from">From</Label>
              <DatePicker
                id="audit-date-from"
                value={range.from}
                onValueChange={(from) =>
                  onChange({ from, through: range.through >= from ? range.through : "" })
                }
                size="sm"
              />
            </Stack>
            <Stack gap={2}>
              <Label htmlFor="audit-date-through">Through</Label>
              <DatePicker
                id="audit-date-through"
                value={range.through}
                min={range.from}
                onValueChange={(through) => onChange({ ...range, through })}
                size="sm"
              />
            </Stack>
          </div>
          <Row className="justify-between">
            <Button variant="ghost" size="sm" onClick={() => onChange(EMPTY_AUDIT_DATE_RANGE)}>
              Clear dates
            </Button>
            <PopoverClose render={<Button size="sm" />}>Done</PopoverClose>
          </Row>
        </Stack>
      </PopoverPopup>
    </Popover>
  );
}

export function AuditLogFilters({ state }: { state: ReturnType<typeof useAuditLogFilters> }) {
  return (
    <>
      <FilterPicker
        kind="actor"
        label="Person"
        value={state.selected.actor}
        onChange={(option) => state.select("actor", option)}
      />
      <FilterPicker
        kind="action"
        label="Action"
        value={state.selected.action}
        onChange={(option) => state.select("action", option)}
      />
      <FilterPicker
        kind="event"
        label="Event"
        value={state.selected.event}
        onChange={(option) => state.select("event", option)}
      />
      <DateRangeFilter range={state.range} onChange={state.setRange} />
      {state.hasFilters ? (
        <Button size="sm" variant="ghost" aria-label="Clear filters" onClick={state.clear}>
          Clear
        </Button>
      ) : null}
    </>
  );
}
