import { useEffect, useRef, useState } from "react";
import { useAction } from "convex/react";
import { useSelector } from "@tanstack/react-form";
import { Combobox } from "@base-ui/react/combobox";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import type { FunctionReturnType } from "convex/server";
import { useFieldContext } from "@/components/forms/form-context";
import { EventMap } from "@/components/map/event-map";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import { toastError } from "@/lib/toast";

// Mirrors PLACE_QUERY_MIN_CHARS in convex/lib/geo.ts so the lookup only runs for
// queries the server would accept.
const MIN_SEARCH_CHARS = 2;

// Photon is a shared service, so wait for a pause in typing rather than
// searching on every keystroke.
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
  // Tokens, not state: they only decide whether a late response still applies.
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
  }

  function scheduleSearch(query: string) {
    window.clearTimeout(searchTimerRef.current);

    if (query.trim().length < MIN_SEARCH_CHARS) {
      cancelSearch();
      setOpen(false);

      return;
    }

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
    // Selecting an item already sets the label and coordinates.
    if (reason === "item-press") return;

    field.handleChange(next);
    // Typed text is not a place, so a pin from the previous selection no
    // longer describes it.
    clearPin();

    if (next.trim() === "") {
      cancelSearch();
      setOpen(false);

      return;
    }

    scheduleSearch(next);
  }

  return (
    <Field data-invalid={isInvalid}>
      <FieldLabel htmlFor={fieldId}>Location</FieldLabel>
      <Combobox.Root<PlaceResult>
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
        <div ref={anchorRef}>
          <InputGroup>
            <Combobox.Input
              id={fieldId}
              name={field.name}
              placeholder="Search for a place and city"
              onBlur={field.handleBlur}
              onFocus={() => {
                if (places.length > 0) setOpen(true);
              }}
              onKeyDown={(event) => {
                // Enter picks a result; with none to pick, it must not submit the
                // settings form.
                if (event.key === "Enter" && (!open || places.length === 0)) event.preventDefault();
              }}
              aria-invalid={isInvalid}
              render={<InputGroupInput />}
            />
            <InputGroupAddon align="inline-end">
              {searching ? <Spinner /> : null}
              {value ? (
                <Combobox.Clear
                  aria-label="Clear location"
                  render={<InputGroupButton variant="ghost" size="icon-xs" />}
                >
                  <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
                </Combobox.Clear>
              ) : null}
            </InputGroupAddon>
          </InputGroup>
        </div>
        <Combobox.Portal>
          <Combobox.Positioner anchor={anchorRef} sideOffset={6} className="isolate z-50">
            <Combobox.Popup
              data-slot="combobox-content"
              className="w-(--anchor-width) max-w-(--available-width) overflow-hidden rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10"
            >
              {searching ? (
                <Combobox.Status className="px-2 py-1.5 text-sm text-muted-foreground">
                  Searching for places…
                </Combobox.Status>
              ) : null}
              <Combobox.Empty>
                <div className="px-2 py-1.5 text-sm text-muted-foreground">No places found</div>
              </Combobox.Empty>
              <Combobox.List
                data-slot="combobox-list"
                className="max-h-72 overflow-y-auto overscroll-contain"
              >
                {(place) => (
                  <Combobox.Item
                    key={`${place.label}-${place.latitude}-${place.longitude}`}
                    value={place}
                    data-slot="combobox-item"
                    className="flex w-full cursor-default items-center rounded-md px-2 py-1.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                  >
                    {place.label}
                  </Combobox.Item>
                )}
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
      {isInvalid ? <FieldError errors={field.state.meta.errors} /> : null}

      {hasPin ? (
        <EventMap latitude={latitude} longitude={longitude} label={value || "the event"} />
      ) : null}
    </Field>
  );
}
