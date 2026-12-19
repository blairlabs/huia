import { describe, expect, it } from "vite-plus/test";
import {
  initialPlaceSearchState,
  placesOf,
  transitionPlaceSearch,
} from "@/features/events/place-search-state";
import type { PlaceSearchEvent, PlaceSearchState } from "@/features/events/place-search-state";

type Place = { label: string };

const WELLINGTON: Place = { label: "Wellington" };

function run(events: PlaceSearchEvent<Place>[]): PlaceSearchState<Place> {
  return events.reduce(transitionPlaceSearch<Place>, initialPlaceSearchState<Place>());
}

describe("place search machine", () => {
  it("shows results for the current search and opens the popup", () => {
    const state = run([
      { type: "search-cancelled", request: 1 },
      { type: "search-started", request: 1 },
      { type: "results-received", request: 1, places: [WELLINGTON] },
    ]);

    expect(state).toEqual({
      kind: "showing-results",
      request: 1,
      open: true,
      places: [WELLINGTON],
    });
  });

  it("drops results and failures from a superseded search", () => {
    const superseded = run([
      { type: "search-cancelled", request: 1 },
      { type: "search-started", request: 1 },
      { type: "search-cancelled", request: 2 },
      { type: "results-received", request: 1, places: [WELLINGTON] },
      { type: "search-failed", request: 1 },
    ]);

    expect(superseded).toEqual({ kind: "idle", request: 2, open: false });
  });

  it("clears results and closes the popup when a search is cancelled", () => {
    const state = run([
      { type: "search-cancelled", request: 1 },
      { type: "results-received", request: 1, places: [WELLINGTON] },
      { type: "search-cancelled", request: 2 },
    ]);

    expect(placesOf(state)).toEqual([]);
    expect(state.open).toBe(false);
  });

  it("goes idle when the current search fails", () => {
    expect(
      run([
        { type: "search-cancelled", request: 1 },
        { type: "search-started", request: 1 },
        { type: "search-failed", request: 1 },
      ]),
    ).toEqual({ kind: "idle", request: 1, open: false });
  });

  it("opens the popup only when there is something to show", () => {
    expect(run([{ type: "popup-toggled", open: true }]).open).toBe(false);
    expect(run([{ type: "input-focused" }]).open).toBe(false);

    const searching = run([
      { type: "search-cancelled", request: 1 },
      { type: "search-started", request: 1 },
      { type: "popup-toggled", open: true },
    ]);

    expect(searching.open).toBe(true);

    const closed = run([
      { type: "search-cancelled", request: 1 },
      { type: "results-received", request: 1, places: [WELLINGTON] },
      { type: "popup-toggled", open: false },
    ]);

    expect(closed.open).toBe(false);
    expect(transitionPlaceSearch(closed, { type: "input-focused" }).open).toBe(true);
  });
});
