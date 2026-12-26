function hideWhenStored(event: PageTransitionEvent) {
  if (event.persisted) document.documentElement.hidden = true;
}

function reloadWhenRestored(event: PageTransitionEvent) {
  if (event.persisted) window.location.reload();
}

/**
 * Makes this page load again when Back or Forward brings it back from the browser's memory. Call it
 * once somebody has signed in, as the page may show their data and another person may have signed in
 * since. The page hides as the browser stores it, so it stays blank until it has loaded again, though
 * the browser may show its last picture of the page before any code runs. This lasts as long as the
 * page, also after signing out, and calling it again changes nothing.
 */
export function reloadPageWhenRestored(): void {
  window.addEventListener("pagehide", hideWhenStored);
  window.addEventListener("pageshow", reloadWhenRestored);
}
