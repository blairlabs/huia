import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { checkInSearchQuery } from "@/features/check-in/check-in-search-query";
import { asId } from "@/shared/ids";

const EVENT_ID = asId<"events">("event");
const RETYPED_WITHIN_MS = 20_000;
const LONG_AFTER_MS = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Shows one search at a time, as the check-in screen does. Each loaded search is one Convex subscription. */
async function openSearch(term: string) {
  const queryFn = vi.fn<(context: { queryKey: readonly unknown[] }) => Promise<unknown[]>>(
    ({ queryKey }) => Promise.resolve([queryKey[2]]),
  );

  const queryClient = new QueryClient({ defaultOptions: { queries: { queryFn } } });
  const observer = new QueryObserver(queryClient, checkInSearchQuery(EVENT_ID, term));

  const close = observer.subscribe(() => {});

  await vi.advanceTimersByTimeAsync(0);

  return {
    queryFn,
    close,
    results: () => observer.getCurrentResult().data,
    showSearch: async (next: string) => {
      observer.setOptions(checkInSearchQuery(EVENT_ID, next));
      await vi.advanceTimersByTimeAsync(0);
    },
    loadedTerms: () =>
      queryClient
        .getQueryCache()
        .getAll()
        .filter((query) => query.state.data !== undefined)
        .map((query) => query.queryKey[2]),
  };
}

test("drops finished searches while the one on screen stays loaded", async () => {
  const search = await openSearch("aroha");

  await search.showSearch("ben");
  await search.showSearch("chandra");
  expect(search.loadedTerms()).toHaveLength(3);

  await vi.advanceTimersByTimeAsync(LONG_AFTER_MS);

  expect(search.loadedTerms()).toEqual([{ eventId: EVENT_ID, term: "chandra" }]);
  expect(search.results()).toEqual([{ eventId: EVENT_ID, term: "chandra" }]);
  search.close();
});

test("shows a search repeated soon after without loading it again", async () => {
  const search = await openSearch("aroha");

  await search.showSearch("");
  expect(search.results()).toBeUndefined();
  await vi.advanceTimersByTimeAsync(RETYPED_WITHIN_MS);

  const repeated = search.showSearch("aroha");

  expect(search.results()).toEqual([{ eventId: EVENT_ID, term: "aroha" }]);
  await repeated;
  expect(search.queryFn).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(LONG_AFTER_MS);
  expect(search.results()).toEqual([{ eventId: EVENT_ID, term: "aroha" }]);
  search.close();
});
