import { useEffect, useRef, useState } from "react";
import { useAction } from "convex/react";
import { useSelector } from "@tanstack/react-form";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import type { FunctionReturnType } from "convex/server";
import { useFieldContext } from "@/components/forms/form-context";
import { EventMap } from "@/components/map/event-map";
import { Field, FieldLabel } from "@/components/ui/field";
import { FieldErrors } from "@/components/forms/field-errors";
import {
  Combobox,
  ComboboxClear,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxPrimitive,
  ComboboxStatus,
} from "@/components/ui/combobox";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import { PLACE_QUERY_MIN_CHARS } from "@/shared/limits";
import { toastError } from "@/lib/toast";

const SEARCH_DEBOUNCE_MS = 350;

type PlaceResult = Awaited<FunctionReturnType<typeof api.geocoding.search>>[number];

export function EventLocationField({ id }: { id?: string }) {
  const field = useFieldContext<string>();
  const form = field.form;
  const latitude = useSelector(form.store, (state) => state.values.latitude);
  const longitude = useSelector(form.store, (state) => state.values.longitude);
  const searchPlaces = useAction(api.geocoding.search);
  const [places, setPlaces] = useState<PlaceResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const searchTokenRef = useRef(0);
  const searchTimerRef = useRef<number | undefined>(undefined);
  const anchorRef = useRef<HTMLDivElement>(null);

  const fieldId = id ?? field.name;
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
  const value = field.state.value ?? "";
  const hasPin = latitude != null && longitude != null;

  useEffect(
    () => () => {
      window.clearTimeout(searchTimerRef.current);
    },
    [],
  );

  function clearPin() {
    form.setFieldValue("latitude", null);
    form.setFieldValue("longitude", null);
  }

  async function runSearch(query: string) {
    const token = ++searchTokenRef.current;

    setSearching(true);

    try {
      const results = await searchPlaces({ query });

      if (searchTokenRef.current !== token) return;

      setPlaces(results);
      setSearching(false);
      setOpen(true);
    } catch (err) {
      if (searchTokenRef.current !== token) return;

      setPlaces([]);
      setSearching(false);
      toastError(err, "Could not search for places");
    }
  }

  function cancelSearch() {
    searchTokenRef.current += 1;
    window.clearTimeout(searchTimerRef.current);
    setSearching(false);
    setPlaces([]);
    setOpen(false);
  }

  function scheduleSearch(query: string) {
    cancelSearch();

    if (query.trim().length < PLACE_QUERY_MIN_CHARS) return;

    searchTimerRef.current = window.setTimeout(() => void runSearch(query), SEARCH_DEBOUNCE_MS);
  }

  function selectPlace(place: PlaceResult) {
    cancelSearch();

    form.setFieldValue("location", place.label);
    form.setFieldValue("latitude", place.latitude);
    form.setFieldValue("longitude", place.longitude);
    setOpen(false);
  }

  function handleInput(next: string, reason: string) {
    if (reason === "item-press") return;

    field.handleChange(next);
    clearPin();
    scheduleSearch(next);
  }

  return (
    <Field invalid={isInvalid}>
      <FieldLabel htmlFor={fieldId}>Location</FieldLabel>
      <Combobox<PlaceResult>
        items={places}
        filter={null}
        inputValue={value}
        onInputValueChange={(next, details) => handleInput(next, details.reason)}
        onValueChange={(place) => {
          if (place) selectPlace(place);
        }}
        onOpenChange={(next) => setOpen(next && (searching || places.length > 0))}
        open={open}
        itemToStringLabel={(place) => place.label}
        isItemEqualToValue={(a, b) =>
          a.label === b.label && a.latitude === b.latitude && a.longitude === b.longitude
        }
      >
        <div ref={anchorRef} className="w-full">
          <InputGroup>
            <ComboboxPrimitive.Input
              id={fieldId}
              name={field.name}
              placeholder="Search for a place and city"
              onBlur={field.handleBlur}
              onFocus={() => {
                if (places.length > 0) setOpen(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (!open || places.length === 0)) event.preventDefault();
              }}
              aria-invalid={isInvalid || undefined}
              render={<InputGroupInput />}
            />
            <InputGroupAddon align="inline-end">
              {searching ? <Spinner /> : null}
              {value ? (
                <ComboboxClear
                  aria-label="Clear location"
                  render={<Button variant="ghost" size="icon-xs" />}
                >
                  <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
                </ComboboxClear>
              ) : null}
            </InputGroupAddon>
          </InputGroup>
        </div>
        <ComboboxPopup anchor={anchorRef} sideOffset={6}>
          {searching ? <ComboboxStatus>Searching for places…</ComboboxStatus> : null}
          <ComboboxEmpty>No places found</ComboboxEmpty>
          <ComboboxList>
            {(place: PlaceResult) => (
              <ComboboxItem
                key={`${place.label}-${place.latitude}-${place.longitude}`}
                value={place}
              >
                {place.label}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxPopup>
      </Combobox>
      {isInvalid ? <FieldErrors errors={field.state.meta.errors} /> : null}

      {hasPin ? (
        <EventMap latitude={latitude} longitude={longitude} label={value || "the event"} />
      ) : null}
    </Field>
  );
}
