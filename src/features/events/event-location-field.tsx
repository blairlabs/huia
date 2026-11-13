import { eventLocationSchema } from "@/shared/events";
import { schemaValidator } from "@/lib/schema-validator";
import { useEffect, useId, useRef, useState } from "react";
import { useAction } from "convex/react";
import { MapPinIcon } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import { EventMap } from "@/components/map/event-map";
import { useCommitOnBlur, type SaveCompletion } from "@/components/settings/auto-save-controls";
import {
  Autocomplete,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
  AutocompletePopup,
  AutocompleteStatus,
} from "@/components/ui/autocomplete";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import { PLACE_QUERY_MIN_CHARS } from "@/shared/limits";
import { toastError } from "@/lib/toast";

const SEARCH_DEBOUNCE_MS = 350;

type PlaceResult = Awaited<FunctionReturnType<typeof api.geocoding.search>>[number];

export type EventLocation = {
  location: string;
  latitude: number | null;
  longitude: number | null;
};

const validateEventLocation = schemaValidator(eventLocationSchema);

function sameLocation(a: EventLocation, b: EventLocation) {
  return a.location === b.location && a.latitude === b.latitude && a.longitude === b.longitude;
}

export function EventLocationField({
  id,
  value,
  onSave,
  disabled,
}: {
  id: string;
  value: EventLocation;
  onSave: (next: EventLocation) => SaveCompletion;
  disabled?: boolean;
}) {
  const searchPlaces = useAction(api.geocoding.search);
  const errorId = useId();
  const [places, setPlaces] = useState<PlaceResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const searchTokenRef = useRef(0);
  const searchTimerRef = useRef<number | undefined>(undefined);
  const highlightedRef = useRef<PlaceResult | undefined>(undefined);

  const { draft, error, change, commit } = useCommitOnBlur(value, {
    onSave,
    errorLabel: "Could not save the location",
    equals: sameLocation,
    normalize: (next) => ({ ...next, location: next.location.trim() }),
    validate: (next) => validateEventLocation(next.location),
  });

  useEffect(
    () => () => {
      window.clearTimeout(searchTimerRef.current);
    },
    [],
  );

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

    const next = { location: place.label, latitude: place.latitude, longitude: place.longitude };
    change(next);
    void commit(next);
  }

  function handleInput(next: string, reason: string) {
    if (reason === "item-press") {
      const place =
        highlightedRef.current?.label === next
          ? highlightedRef.current
          : places.find((candidate) => candidate.label === next);

      if (place) selectPlace(place);

      return;
    }

    change({ location: next, latitude: null, longitude: null });
    scheduleSearch(next);
  }

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Autocomplete<PlaceResult>
          items={places}
          filter={null}
          value={draft.location}
          itemToStringValue={(place) => place.label}
          onValueChange={(next, details) => handleInput(next, details.reason)}
          onItemHighlighted={(place) => {
            highlightedRef.current = place;
          }}
          onOpenChange={(next) => setOpen(next && (searching || places.length > 0))}
          open={open}
          disabled={disabled}
        >
          <AutocompleteInput
            id={id}
            size="sm"
            placeholder="Search for a place and city"
            showClear={Boolean(draft.location)}
            clearProps={{ "aria-label": "Clear location" }}
            startAddon={searching ? <Spinner /> : <MapPinIcon />}
            onBlur={() => void commit()}
            onFocus={() => {
              if (places.length > 0) setOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (!open || places.length === 0)) {
                event.preventDefault();
                void commit();
              }
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          />
          <AutocompletePopup sideOffset={6}>
            {searching ? <AutocompleteStatus>Searching for places…</AutocompleteStatus> : null}
            <AutocompleteEmpty>No places found</AutocompleteEmpty>
            <AutocompleteList>
              {(place: PlaceResult) => (
                <AutocompleteItem
                  key={`${place.label}-${place.latitude}-${place.longitude}`}
                  value={place}
                >
                  {place.label}
                </AutocompleteItem>
              )}
            </AutocompleteList>
          </AutocompletePopup>
        </Autocomplete>
        {error ? (
          <p id={errorId} className="text-xs text-destructive-foreground">
            {error}
          </p>
        ) : null}
      </div>

      {draft.latitude !== null && draft.longitude !== null ? (
        <EventMap
          latitude={draft.latitude}
          longitude={draft.longitude}
          label={draft.location || "the event"}
        />
      ) : null}
    </div>
  );
}
