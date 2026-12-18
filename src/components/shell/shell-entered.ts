let entered = false;

/** Returns whether the dashboard shell entrance animation has already played in the current page session. */
export function hasShellEntered() {
  return entered;
}

/** Records that the dashboard shell entrance has played so subsequent navigations skip re-animating it. */
export function markShellEntered() {
  entered = true;
}

/** Resets the shell entrance flag so the next shell mount replays the entrance animation. */
export function replayShellEntrance() {
  entered = false;
}
