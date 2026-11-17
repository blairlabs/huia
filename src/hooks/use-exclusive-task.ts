import { useCallback, useReducer, useRef } from "react";

export type ExclusiveTask = { kind: string };

export type ExclusiveTaskState<TTask extends ExclusiveTask> = { kind: "idle" } | TTask;

export type ExclusiveTaskEvent<TTask extends ExclusiveTask> =
  | { type: "task-started"; task: TTask }
  | { type: "task-settled" };

export function initialExclusiveTaskState<
  TTask extends ExclusiveTask,
>(): ExclusiveTaskState<TTask> {
  return { kind: "idle" };
}

export function exclusiveTaskReducer<TTask extends ExclusiveTask>(
  state: ExclusiveTaskState<TTask>,
  event: ExclusiveTaskEvent<TTask>,
): ExclusiveTaskState<TTask> {
  switch (event.type) {
    case "task-started":
      return state.kind === "idle" ? event.task : state;
    case "task-settled":
      return { kind: "idle" };
  }
}

export function useExclusiveTask<TTask extends ExclusiveTask>() {
  const [state, dispatch] = useReducer(
    exclusiveTaskReducer<TTask>,
    initialExclusiveTaskState<TTask>(),
  );

  const running = useRef(false);

  const run = useCallback(async (task: TTask, work: () => Promise<void>): Promise<void> => {
    if (running.current) return;
    running.current = true;
    dispatch({ type: "task-started", task });

    try {
      await work();
    } finally {
      running.current = false;
      dispatch({ type: "task-settled" });
    }
  }, []);

  return { state, run };
}
