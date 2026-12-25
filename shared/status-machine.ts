/** Give every status a row, with an empty row for a terminal status and omitted events for unavailable transitions. */
export type StatusTransitionTable<TStatus extends string, TEvent extends string> = Record<
  TStatus,
  Partial<Record<TEvent, TStatus>>
>;

/** A status lookup where an unavailable event returns null. */
export type StatusMachine<TStatus extends string, TEvent extends string> = {
  next: (state: TStatus, event: TEvent) => TStatus | null;
};

/** Build a lookup over the supplied table without inferring transitions or changing state. */
export function defineStatusMachine<TStatus extends string, TEvent extends string>(
  table: StatusTransitionTable<TStatus, TEvent>,
): StatusMachine<TStatus, TEvent> {
  return {
    next: (state, event) => table[state][event] ?? null,
  };
}
