import { useConvexAuth, useConvexConnectionState } from "convex/react";
import { Text } from "@/components/text";
import { Spinner } from "@/components/ui/spinner";

/** Note in the dashboard header while the live connection is down or stopped for a new token, shown after 2 seconds so a blip does not flash it. Changes made meanwhile are sent once it is back. */
export function ReconnectingNote() {
  const { isWebSocketConnected } = useConvexConnectionState();
  const { isRefreshing } = useConvexAuth();

  if (isWebSocketConnected && !isRefreshing) return null;

  return (
    <output className="delayed-reveal ml-auto flex shrink-0 [animation-delay:2s]">
      <Text variant="caption" as="span" className="flex items-center gap-1.5 px-1">
        <Spinner aria-hidden className="size-3.5 motion-reduce:animate-none" />
        Reconnecting
      </Text>
    </output>
  );
}
