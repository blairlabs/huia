"use client";

import * as React from "react";

type OpenChangeDetails = {
  event: { detail?: unknown; type: string };
  reason: string;
};

const PointerOpenRevealContext = React.createContext(false);

export function PointerOpenRevealProvider({
  children,
  pointerOpened,
}: {
  children: React.ReactNode;
  pointerOpened: boolean;
}): React.ReactElement {
  return (
    <PointerOpenRevealContext.Provider value={pointerOpened}>
      {children}
    </PointerOpenRevealContext.Provider>
  );
}

export function usePointerOpenReveal() {
  const [pointerOpened, setPointerOpened] = React.useState(false);

  function handleOpenChange(open: boolean, details: OpenChangeDetails) {
    setPointerOpened(open && openedByPointer(details));
  }

  return { handleOpenChange, pointerOpened };
}

export function usePointerOpened(): boolean {
  return React.useContext(PointerOpenRevealContext);
}

export function openedByPointer({ event, reason }: OpenChangeDetails): boolean {
  if (reason !== "input-press" && reason !== "trigger-press") return false;

  if (event.type.startsWith("key")) return false;

  return !("detail" in event && event.detail === 0);
}
