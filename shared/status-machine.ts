export type StatusTransitionTable<TStatus extends string, TEvent extends string> = Record<
  TStatus,
  Partial<Record<TEvent, TStatus>>
>;

export type StatusMachine<TStatus extends string, TEvent extends string> = {
  next: (state: TStatus, event: TEvent) => TStatus | null;
  isTerminal: (state: TStatus) => boolean;
};

export function defineStatusMachine<TStatus extends string, TEvent extends string>(
  table: StatusTransitionTable<TStatus, TEvent>,
): StatusMachine<TStatus, TEvent> {
  return {
    next: (state, event) => table[state][event] ?? null,
    isTerminal: (state) => Object.keys(table[state]).length === 0,
  };
}
