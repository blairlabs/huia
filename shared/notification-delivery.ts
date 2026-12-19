import type { Doc } from "@/convex/_generated/dataModel";
import { casesHandled } from "@/shared/defects";

/** Stored health fields for one Notification, with absent values left unset. */
export type NotificationDeliverySource = Pick<
  Doc<"notifications">,
  "lastAttemptAt" | "lastSuccessAt" | "lastError"
>;

/** Health of one Notification connection, retaining the last success even while failing. */
export type NotificationDeliveryState =
  | { kind: "never-attempted" }
  | { kind: "delivered"; deliveredAt: number }
  | { kind: "failing"; error: string; attemptedAt: number | null; deliveredAt: number | null };

/** Health updates for the current Notification connection, with attempt times in Unix milliseconds. */
export type NotificationDeliveryEvent =
  | { type: "delivered"; at: number }
  | { type: "failed"; at: number; error: string }
  | { type: "connection-changed" };

/** Convex patch shape that includes every health field so stale values can be explicitly cleared. */
export type NotificationDeliveryFields = {
  [Field in keyof Required<NotificationDeliverySource>]: NotificationDeliverySource[Field];
};

/** Derives health from stored fields, giving a recorded error precedence over an earlier success. */
export function deriveNotificationDeliveryState(
  source: NotificationDeliverySource,
): NotificationDeliveryState {
  if (source.lastError !== undefined) {
    return {
      kind: "failing",
      error: source.lastError,
      attemptedAt: source.lastAttemptAt ?? null,
      deliveredAt: source.lastSuccessAt ?? null,
    };
  }

  if (source.lastSuccessAt !== undefined) {
    return { kind: "delivered", deliveredAt: source.lastSuccessAt };
  }

  return { kind: "never-attempted" };
}

/** Clears the error on success, keeps the last success on failure, and resets history when the connection changes. */
export function transitionNotificationDelivery(
  health: NotificationDeliveryState,
  event: NotificationDeliveryEvent,
): NotificationDeliveryState {
  switch (event.type) {
    case "connection-changed":
      return { kind: "never-attempted" };
    case "delivered":
      return { kind: "delivered", deliveredAt: event.at };
    case "failed":
      return {
        kind: "failing",
        error: event.error,
        attemptedAt: event.at,
        deliveredAt: deliveredAtOrNull(health),
      };
    default:
      return casesHandled(event);
  }
}

/** Sets both timestamps to the success time on delivery and clears stale fields with `undefined`. */
export function notificationDeliveryFields(
  health: NotificationDeliveryState,
): NotificationDeliveryFields {
  switch (health.kind) {
    case "never-attempted":
      return { lastAttemptAt: undefined, lastSuccessAt: undefined, lastError: undefined };
    case "delivered":
      return {
        lastAttemptAt: health.deliveredAt,
        lastSuccessAt: health.deliveredAt,
        lastError: undefined,
      };
    case "failing":
      return {
        lastAttemptAt: health.attemptedAt ?? undefined,
        lastSuccessAt: health.deliveredAt ?? undefined,
        lastError: health.error,
      };
    default:
      return casesHandled(health);
  }
}

function deliveredAtOrNull(health: NotificationDeliveryState): number | null {
  return health.kind === "never-attempted" ? null : health.deliveredAt;
}
