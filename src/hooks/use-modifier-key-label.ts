import { useSyncExternalStore } from "react";

function subscribe(): () => void {
  return () => {};
}

function getSnapshot(): string {
  return /Mac|iPhone|iPad/u.test(navigator.userAgent) ? "⌘" : "Ctrl";
}

function getServerSnapshot(): string {
  return "Ctrl";
}

/** Returns the primary shortcut modifier key label (`"⌘"` on Apple platforms, `"Ctrl"` otherwise and during SSR). */
export function useModifierKeyLabel(): string {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
