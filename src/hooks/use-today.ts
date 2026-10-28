import { useEffect, useState } from "react";
import { todayInTimeZone } from "@/convex/lib/timeZone";

/**
 * Today's date in the Organisation's time zone as UTC midnight, the form Event
 * dates are stored in. All-day Event dates have no time, so "today" comes from
 * the zone the Organisation chose rather than the visitor's clock.
 *
 * Convex queries do not re-run as time passes, so a query that depends on the
 * date takes this as an argument. A per-minute check catches the zone's
 * midnight, including across daylight saving changes.
 */
export function useToday(timeZone: string) {
  const [state, setState] = useState(() => ({
    timeZone,
    today: todayInTimeZone(timeZone),
  }));

  // A changed zone applies immediately rather than at the next minute.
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
