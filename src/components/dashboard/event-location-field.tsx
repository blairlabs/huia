import { useEffect, useRef, useState } from "react";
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

function droppedPinLabel(point: PickedPoint): string {
  return `Dropped pin (${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)})`;
}

export function EventLocationField({ id }: { id?: string }) {
  const field = useFieldContext<string>();
  const form = field.form;
  const latitude = useSelector(form.store, (state) => state.values.latitude);
  const longitude = useSelector(form.store, (state) => state.values.longitude);
  const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);
  const searchPlaces = useAction(api.geocoding.search);
  const reverseGeocode = useAction(api.geocoding.reverse);
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  // Tokens, not state: they only decide whether a late response still applies.
  const namingTokenRef = useRef(0);
  const searchTokenRef = useRef(0);

  const fieldId = id ?? field.name;
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
  const value = field.state.value ?? "";
  const hasPin = latitude != null && longitude != null;
  const canSearch = value.trim().length >= MIN_SEARCH_CHARS;

  // A save settles any pending reverse lookup, so a late answer cannot rename a
  // pin that has already been stored.
  useEffect(() => {
    if (isSubmitting) namingTokenRef.current += 1;
  }, [isSubmitting]);

  async function runSearch() {
    if (!canSearch) return;

    const token = ++searchTokenRef.current;

    setSearching(true);
    setSearched(false);

    try {
      const places = await searchPlaces({
        query: field.state.value,
        bias: hasPin ? { latitude, longitude } : undefined,
      });

      if (searchTokenRef.current !== token) return;

      setResults(places);
      setSearched(true);
    } catch (err) {
      if (searchTokenRef.current !== token) return;

      setResults([]);
      toastError(err, "Could not search for places");
    } finally {
      if (searchTokenRef.current === token) setSearching(false);
    }
  }

  function selectPlace(place: PlaceResult) {
    namingTokenRef.current += 1;
    searchTokenRef.current += 1;

    form.setFieldValue("location", place.label);
    form.setFieldValue("latitude", place.latitude);
    form.setFieldValue("longitude", place.longitude);
    setResults([]);
    setSearched(false);
    setSearching(false);
  }

  function clearPin() {
    namingTokenRef.current += 1;

    form.setFieldValue("latitude", null);
    form.setFieldValue("longitude", null);
  }

  function handleLocationChange(next: string) {
    namingTokenRef.current += 1;
    searchTokenRef.current += 1;

    field.handleChange(next);
    // Naming a pin keeps it: the coordinates still point where the admin chose.
    setResults([]);
    setSearched(false);
    setSearching(false);
  }

  function handlePick(point: PickedPoint) {
    const token = ++namingTokenRef.current;

    form.setFieldValue("latitude", point.latitude);
    form.setFieldValue("longitude", point.longitude);
    // A coordinate label makes the pin saveable before the lookup returns and
    // when the provider has no name for the point.
    form.setFieldValue("location", droppedPinLabel(point));
    setResults([]);
    setSearched(false);
    void namePickedPoint(point, token);
  }

  async function namePickedPoint(point: PickedPoint, token: number) {
    try {
      const place = await reverseGeocode(point);

      // Keep the typed label when the provider has no name for the point, and
      // ignore a name that arrives after the pin moved or the text changed.
      if (!place || namingTokenRef.current !== token) return;

      const current = form.state.values;

      if (current.latitude !== point.latitude || current.longitude !== point.longitude) return;

      form.setFieldValue("location", place.label);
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
          placeholder="Search for a place and city"
          onBlur={field.handleBlur}
          onChange={(event) => handleLocationChange(event.target.value)}
          onKeyDown={(event) => {
            // Enter searches instead of submitting the settings form.
            if (event.key === "Enter") {
              event.preventDefault();

              if (!searching) void runSearch();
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
        Search for a place and city, or click the map to drop a pin. Editing the name keeps the pin.
      </FieldDescription>
      {isInvalid ? <FieldError errors={field.state.meta.errors} /> : null}

      <div aria-live="polite" aria-atomic="true">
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
      </div>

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
