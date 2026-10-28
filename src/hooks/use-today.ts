import { useEffect, useState } from "react";

/** The local calendar date as UTC midnight, the form Event dates are stored in. */
export function todayAsUtcMidnight(now = new Date()) {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

/**
 * Today's date as UTC midnight, updated when the local day changes. Convex
 * queries do not re-run as time passes, so a query that depends on the date
 * takes this as an argument instead of reading the clock.
 */
export function useToday(initialToday = todayAsUtcMidnight()) {
  const [today, setToday] = useState(initialToday);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    const scheduleNextDay = () => {
      const now = new Date();
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(() => {
        setToday(todayAsUtcMidnight());
        scheduleNextDay();
      }, nextMidnight.getTime() - now.getTime());
    };

    scheduleNextDay();

    return () => clearTimeout(timer);
  }, []);

  return today;
}
