import { eventLocationSchema } from "@/shared/events";
import { schemaValidator } from "@/lib/schema-validator";
import { useId, useReducer, useRef } from "react";
import { useDebouncer } from "@tanstack/react-pacer/debouncer";
import { useAction } from "convex/react";
import { MapPinIcon } from "lucide-react";
import {
  initialPlaceSearchState,
  placesOf,
  transitionPlaceSearch,
} from "@/features/events/place-search-state";
import type { FunctionReturnType } from "convex/server";
import { EventMap } from "@/components/map/event-map";
import type { SaveCompletion } from "@/components/settings/auto-save-state";
import { useCommitOnBlur } from "@/components/settings/auto-save-hooks";
import {
  Autocomplete,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
  AutocompletePopup,
  AutocompleteStatus,
} from "@/components/ui/autocomplete";
import { InlineFieldError } from "@/components/forms/field-errors";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import { PLACE_QUERY_MIN_CHARS } from "@/shared/limits";
import { toastError } from "@/lib/toast";

const SEARCH_DEBOUNCE_MS = 350;

type PlaceResult = Awaited<FunctionReturnType<typeof api.geocoding.search>>[number];

/** Editable Event Location value, with null coordinates when no place is pinned. */
export type EventLocation = {
  location: string;
  latitude: number | null;
  longitude: number | null;
};

const validateEventLocation = schemaValidator(eventLocationSchema);

function sameLocation(a: EventLocation, b: EventLocation) {
  return a.location === b.location && a.latitude === b.latitude && a.longitude === b.longitude;
}

/** Autosaving Location input that searches places after enough characters and saves on blur or Enter; typing a custom name clears pinned coordinates, while selecting a result fills them. */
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

  const [search, dispatchSearch] = useReducer(
    transitionPlaceSearch<PlaceResult>,
    initialPlaceSearchState<PlaceResult>(),
  );

  const nextRequestRef = useRef(0);
  const places = placesOf(search);
  const searching = search.kind === "searching";
  const open = search.open;
  const highlightedRef = useRef<PlaceResult | undefined>(undefined);

  const { draft, error, change, commit } = useCommitOnBlur(value, {
    onSave,
    errorLabel: "Could not save the location",
    equals: sameLocation,
    normalize: (next) => ({ ...next, location: next.location.trim() }),
    validate: (next) => validateEventLocation(next.location),
  });

  async function runSearch(query: string, request: number) {
    dispatchSearch({ type: "search-started", request });

    try {
      const results = await searchPlaces({ query });

      dispatchSearch({ type: "results-received", request, places: results });
    } catch (cause) {
      if (nextRequestRef.current !== request) return;

      dispatchSearch({ type: "search-failed", request });
      toastError(cause, "Could not search for places");
    }
  }

  const searchDebouncer = useDebouncer(
    (query: string, request: number) => void runSearch(query, request),
    { wait: SEARCH_DEBOUNCE_MS },
  );

  function cancelSearch(): number {
    nextRequestRef.current += 1;
    searchDebouncer.cancel();
    dispatchSearch({ type: "search-cancelled", request: nextRequestRef.current });

    return nextRequestRef.current;
  }

  function scheduleSearch(query: string) {
    const request = cancelSearch();

    if (query.trim().length < PLACE_QUERY_MIN_CHARS) return;

    searchDebouncer.maybeExecute(query, request);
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
          onOpenChange={(next) => dispatchSearch({ type: "popup-toggled", open: next })}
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
            onFocus={() => dispatchSearch({ type: "input-focused" })}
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
        <InlineFieldError id={errorId} message={error} />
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
