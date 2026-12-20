import type { Doc } from "@/convex/_generated/dataModel";
import { casesHandled } from "@/shared/defects";
import type { NotificationFailure } from "@/shared/notification-failure";

/** Stored health fields for one Notification, with absent values left unset. */
export type NotificationDeliverySource = Pick<
  Doc<"notifications">,
  "lastAttemptAt" | "lastSuccessAt" | "lastFailure" | "lastError"
>;

/** Failure recorded before failures were stored as data, kept as its text so it round-trips to `lastError`. */
export type LegacyNotificationFailure = { legacyError: string };

/** Health of one Notification connection, retaining the last success even while failing. */
export type NotificationDeliveryState =
  | { kind: "never-attempted" }
  | { kind: "delivered"; deliveredAt: number }
  | {
      kind: "failing";
      failure: NotificationFailure | LegacyNotificationFailure;
      attemptedAt: number | null;
      deliveredAt: number | null;
    };

/** Health updates for the current Notification connection, with attempt times in Unix milliseconds. */
export type NotificationDeliveryEvent =
  | { type: "delivered"; at: number }
  | { type: "failed"; at: number; failure: NotificationFailure }
  | { type: "connection-changed" };

/** Convex patch shape that includes every health field so stale values can be explicitly cleared. */
export type NotificationDeliveryFields = {
  [Field in keyof Required<NotificationDeliverySource>]: NotificationDeliverySource[Field];
};

/** Derives health from stored fields, giving a recorded failure precedence over an earlier success. */
export function deriveNotificationDeliveryState(
  source: NotificationDeliverySource,
): NotificationDeliveryState {
  const failure =
    source.lastFailure ??
    (source.lastError === undefined ? undefined : { legacyError: source.lastError });

  if (failure !== undefined) {
    return {
      kind: "failing",
      failure,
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
        failure: event.failure,
        attemptedAt: event.at,
        deliveredAt: deliveredAtOrNull(health),
      };
    default:
      return casesHandled(event);
  }
}

/** Sets both timestamps to the success time on delivery, writes a legacy failure back to `lastError`, and clears stale fields with `undefined`. */
export function notificationDeliveryFields(
  health: NotificationDeliveryState,
): NotificationDeliveryFields {
  switch (health.kind) {
    case "never-attempted":
      return {
        lastAttemptAt: undefined,
        lastSuccessAt: undefined,
        lastFailure: undefined,
        lastError: undefined,
      };
    case "delivered":
      return {
        lastAttemptAt: health.deliveredAt,
        lastSuccessAt: health.deliveredAt,
        lastFailure: undefined,
        lastError: undefined,
      };
    case "failing":
      return {
        lastAttemptAt: health.attemptedAt ?? undefined,
        lastSuccessAt: health.deliveredAt ?? undefined,
        ...("legacyError" in health.failure
          ? { lastFailure: undefined, lastError: health.failure.legacyError }
          : { lastFailure: health.failure, lastError: undefined }),
      };
    default:
      return casesHandled(health);
  }
}

function deliveredAtOrNull(health: NotificationDeliveryState): number | null {
  return health.kind === "never-attempted" ? null : health.deliveredAt;
}
