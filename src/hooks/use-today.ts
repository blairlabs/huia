import { useEffect, useState } from "react";
import { todayInTimeZone } from "@/convex/lib/timeZone";

export function useToday(timeZone: string) {
  const [state, setState] = useState(() => ({
    timeZone,
    today: todayInTimeZone(timeZone),
  }));

  const today = state.timeZone === timeZone ? state.today : todayInTimeZone(timeZone);

  useEffect(() => {
    const timer = setInterval(() => {
      setState((previous) => {
        const next = todayInTimeZone(timeZone);

        return previous.today === next && previous.timeZone === timeZone
          ? previous
          : { timeZone, today: next };
      });
    }, 60_000);

    return () => clearInterval(timer);
  }, [timeZone]);

  return today;
}
