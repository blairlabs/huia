import { StrictMode, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";
import { StartClient } from "@tanstack/react-start/client";
import { reportReactError, startErrorTracking } from "@/lib/error-tracking";

void startErrorTracking();

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <StartClient />
    </StrictMode>,
    { onCaughtError: reportReactError, onUncaughtError: reportReactError },
  );
});
