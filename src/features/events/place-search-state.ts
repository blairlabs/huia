export type PlaceSearchState<TPlace> = { request: number; open: boolean } & (
  | { kind: "idle" }
  | { kind: "searching" }
  | { kind: "showing-results"; places: readonly TPlace[] }
);

export type PlaceSearchEvent<TPlace> =
  | { type: "search-cancelled"; request: number }
  | { type: "search-started"; request: number }
  | { type: "results-received"; request: number; places: readonly TPlace[] }
  | { type: "search-failed"; request: number }
  | { type: "popup-toggled"; open: boolean }
  | { type: "input-focused" };

export function initialPlaceSearchState<TPlace>(): PlaceSearchState<TPlace> {
  return { kind: "idle", request: 0, open: false };
}

export function placesOf<TPlace>(state: PlaceSearchState<TPlace>): readonly TPlace[] {
  return state.kind === "showing-results" ? state.places : [];
}

function hasSomethingToShow<TPlace>(state: PlaceSearchState<TPlace>): boolean {
  return state.kind === "searching" || placesOf(state).length > 0;
}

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
  }
}
