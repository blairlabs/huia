import { casesHandled } from "@/shared/defects";

/** State of the Location place-search autocomplete, pairing the current request token and popup openness with its result status. */
export type PlaceSearchState<TPlace> = { request: number; open: boolean } & (
  | { kind: "idle" }
  | { kind: "searching" }
  | { kind: "showing-results"; places: readonly TPlace[] }
);

/** Events that drive the Location place-search state machine. */
export type PlaceSearchEvent<TPlace> =
  | { type: "search-cancelled"; request: number }
  | { type: "search-started"; request: number }
  | { type: "results-received"; request: number; places: readonly TPlace[] }
  | { type: "search-failed"; request: number }
  | { type: "popup-toggled"; open: boolean }
  | { type: "input-focused" };

/** Starts place search idle with no open popup and the initial request token. */
export function initialPlaceSearchState<TPlace>(): PlaceSearchState<TPlace> {
  return { kind: "idle", request: 0, open: false };
}

/** Returns places from the current result state, or an empty list while idle or searching. */
export function placesOf<TPlace>(state: PlaceSearchState<TPlace>): readonly TPlace[] {
  return state.kind === "showing-results" ? state.places : [];
}

function hasSomethingToShow<TPlace>(state: PlaceSearchState<TPlace>): boolean {
  return state.kind === "searching" || placesOf(state).length > 0;
}

/** Applies a place-search event while ignoring start, result, and failure events from superseded request tokens; opens the popup on matching results (including empty lists), on focus when results exist, and on toggle only while searching or holding results. */
export function transitionPlaceSearch<TPlace>(
  state: PlaceSearchState<TPlace>,
  event: PlaceSearchEvent<TPlace>,
): PlaceSearchState<TPlace> {
  switch (event.type) {
    case "search-cancelled":
      return { kind: "idle", request: event.request, open: false };
    case "search-started":
      return event.request === state.request
        ? { kind: "searching", request: state.request, open: state.open }
        : state;
    case "results-received":
      return event.request === state.request
        ? { kind: "showing-results", request: state.request, open: true, places: event.places }
        : state;
    case "search-failed":
      return event.request === state.request
        ? { kind: "idle", request: state.request, open: state.open }
        : state;
    case "popup-toggled":
      return { ...state, open: event.open && hasSomethingToShow(state) };
    case "input-focused":
      return placesOf(state).length > 0 ? { ...state, open: true } : state;
    default:
      return casesHandled(event);
  }
}
