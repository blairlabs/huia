import { useCallback, useReducer, useRef } from "react";
import { casesHandled } from "@/shared/defects";

/** Base constraint for discriminated task values tracked by `useExclusiveTask`. */
export type ExclusiveTask = { kind: string };

/** State of an exclusive async task runner: either `{ kind: "idle" }` or the active `TTask`. */
export type ExclusiveTaskState<TTask extends ExclusiveTask> = { kind: "idle" } | TTask;

/** Reducer events signalling when an exclusive task starts or settles. */
export type ExclusiveTaskEvent<TTask extends ExclusiveTask> =
  | { type: "task-started"; task: TTask }
  | { type: "task-settled" };

/** Returns the initial `{ kind: "idle" }` state for `exclusiveTaskReducer`. */
export function initialExclusiveTaskState<
  TTask extends ExclusiveTask,
>(): ExclusiveTaskState<TTask> {
  return { kind: "idle" };
}

/** Transitions between `"idle"` and an active task, ignoring `"task-started"` if a task is already running. */
export function exclusiveTaskReducer<TTask extends ExclusiveTask>(
  state: ExclusiveTaskState<TTask>,
  event: ExclusiveTaskEvent<TTask>,
): ExclusiveTaskState<TTask> {
  switch (event.type) {
    case "task-started":
      return state.kind === "idle" ? event.task : state;
    case "task-settled":
      return { kind: "idle" };
    default:
      return casesHandled(event);
  }
}

/** Guards async work with a ref lock so overlapping `run` calls are dropped synchronously while exposing the current `state`. */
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
