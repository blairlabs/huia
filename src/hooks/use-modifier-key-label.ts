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

export function useModifierKeyLabel(): string {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
