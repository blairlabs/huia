import type { Doc } from "@/convex/_generated/dataModel";

export type NotificationDeliverySource = Pick<
  Doc<"notifications">,
  "lastAttemptAt" | "lastSuccessAt" | "lastError"
>;

export type NotificationDeliveryHealth =
  | { kind: "never-attempted" }
  | { kind: "delivered"; deliveredAt: number }
  | { kind: "failing"; error: string; attemptedAt: number | null; deliveredAt: number | null };

export type NotificationDeliveryEvent =
  | { type: "delivered"; at: number }
  | { type: "failed"; at: number; error: string }
  | { type: "connection-changed" };

export type NotificationDeliveryFields = {
  lastAttemptAt: number | undefined;
  lastSuccessAt: number | undefined;
  lastError: string | undefined;
};

export function notificationDeliveryHealth(
  source: NotificationDeliverySource,
): NotificationDeliveryHealth {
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

export function transitionNotificationDelivery(
  health: NotificationDeliveryHealth,
  event: NotificationDeliveryEvent,
): NotificationDeliveryHealth {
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
  }
}

export function notificationDeliveryFields(
  health: NotificationDeliveryHealth,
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
  }
}

function deliveredAtOrNull(health: NotificationDeliveryHealth): number | null {
  return health.kind === "never-attempted" ? null : health.deliveredAt;
}
