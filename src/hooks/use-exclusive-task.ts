import { useCallback, useRef, useState } from "react";

const IDLE = { kind: "idle" } as const;

/** Guards async work with a ref lock so overlapping `run` calls are dropped synchronously while exposing the current `state`. */
export function useExclusiveTask<TTask extends { kind: string }>() {
  const [state, setState] = useState<{ kind: "idle" } | TTask>(IDLE);
  const running = useRef(false);

  const run = useCallback(async (task: TTask, work: () => Promise<void>): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setState(task);

    try {
      await work();
    } finally {
      running.current = false;
      setState(IDLE);
    }
  }, []);

  return { state, run };
}
