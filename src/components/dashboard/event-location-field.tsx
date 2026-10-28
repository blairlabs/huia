import { useState } from "react";
import { useAction } from "convex/react";
import { useSelector } from "@tanstack/react-form";
import type { FunctionReturnType } from "convex/server";
import { useFieldContext } from "@/components/forms/form-context";
import { EventMap } from "@/components/map/event-map";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import { toastError } from "@/lib/toast";

// Mirrors PLACE_QUERY_MIN_CHARS in convex/lib/geo.ts so Search stays disabled for
// queries the server would reject.
const MIN_SEARCH_CHARS = 2;

type PlaceResult = Awaited<FunctionReturnType<typeof api.geocoding.search>>[number];

type PickedPoint = {
  latitude: number;
  longitude: number;
};

export function EventLocationField({ id }: { id?: string }) {
  const field = useFieldContext<string>();
  const form = field.form;
  const latitude = useSelector(form.store, (state) => state.values.latitude);
  const longitude = useSelector(form.store, (state) => state.values.longitude);
  const searchPlaces = useAction(api.geocoding.search);
  const reverseGeocode = useAction(api.geocoding.reverse);
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);

  const fieldId = id ?? field.name;
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
  const value = field.state.value ?? "";
  const hasPin = latitude != null && longitude != null;
  const canSearch = value.trim().length >= MIN_SEARCH_CHARS;

  async function runSearch() {
    if (!canSearch) return;

    setSearching(true);
    setSearched(false);

    try {
      const places = await searchPlaces({
        query: field.state.value,
        bias: hasPin ? { latitude, longitude } : undefined,
      });

      setResults(places);
      setSearched(true);
    } catch (err) {
      setResults([]);
      toastError(err, "Could not search for places");
    } finally {
      setSearching(false);
    }
  }

  function selectPlace(place: PlaceResult) {
    form.setFieldValue("location", place.label);
    form.setFieldValue("latitude", place.latitude);
    form.setFieldValue("longitude", place.longitude);
    setResults([]);
    setSearched(false);
  }

  function clearPin() {
    form.setFieldValue("latitude", null);
    form.setFieldValue("longitude", null);
  }

  function handleLocationChange(next: string) {
    field.handleChange(next);
    // The pin and the label must never describe different places.
    clearPin();
  }

  function handlePick(point: PickedPoint) {
    form.setFieldValue("latitude", point.latitude);
    form.setFieldValue("longitude", point.longitude);
    setResults([]);
    setSearched(false);
    void namePickedPoint(point);
  }

  async function namePickedPoint(point: PickedPoint) {
    try {
      const place = await reverseGeocode(point);

      // Keep the typed label when the provider has no name for the point.
      if (place) form.setFieldValue("location", place.label);
    } catch {
      // The pin still locates the event when reverse geocoding fails.
    }
  }

  return (
    <Field data-invalid={isInvalid}>
      <FieldLabel htmlFor={fieldId}>Location</FieldLabel>
      <Row gap={2}>
        <Input
          id={fieldId}
          name={field.name}
          value={value}
          placeholder="Search for a place"
          onBlur={field.handleBlur}
          onChange={(event) => handleLocationChange(event.target.value)}
          onKeyDown={(event) => {
            // Enter searches instead of submitting the settings form.
            if (event.key === "Enter") {
              event.preventDefault();
              void runSearch();
            }
          }}
          aria-invalid={isInvalid}
        />
        <Button
          type="button"
          variant="outline"
          disabled={searching || !canSearch}
          onClick={() => void runSearch()}
        >
          {searching ? (
            <>
              <Spinner />
              Searching…
            </>
          ) : (
            "Search"
          )}
        </Button>
      </Row>
      <FieldDescription>
        Search for a place to show it on a map. Editing the text clears the map pin.
      </FieldDescription>
      {isInvalid ? <FieldError errors={field.state.meta.errors} /> : null}

      {searched && results.length === 0 ? <Text variant="muted">No places found</Text> : null}

      {results.length > 0 ? (
        <Stack gap={1} className="rounded-xl border p-1">
          {results.map((place) => (
            <Button
              key={`${place.label}-${place.latitude}-${place.longitude}`}
              type="button"
              variant="ghost"
              className="h-auto justify-start py-2 text-left whitespace-normal"
              onClick={() => selectPlace(place)}
            >
              {place.label}
            </Button>
          ))}
        </Stack>
      ) : null}

      {hasPin ? (
        <Stack gap={2}>
          <EventMap
            latitude={latitude}
            longitude={longitude}
            label={value || "the event"}
            onPick={handlePick}
          />
          <Row gap={2}>
            <Button type="button" variant="outline" size="sm" onClick={clearPin}>
              Remove from map
            </Button>
          </Row>
        </Stack>
      ) : null}
    </Field>
  );
}
