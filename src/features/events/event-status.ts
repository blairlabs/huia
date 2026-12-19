import type { BadgeProps } from "@/components/ui/badge";
import { eventLastDaySort } from "@/shared/event-schedule";
import type { EventSchedule } from "@/shared/event-schedule";
import { nextEventStatuses } from "@/shared/event-status";
import type { EventStatus, PublishTarget } from "@/shared/event-status";
import { casesHandled } from "@/shared/defects";

/** Returns the human-readable label for a stored Event status. */
export function eventStatusLabel(status: EventStatus): string {
  switch (status) {
    case "draft":
      return "Draft";
    case "waitlist":
      return "Waitlist";
    case "open":
      return "Open";
    case "closed":
      return "Closed";
    default:
      return casesHandled(status);
  }
}

/** Maps each Event status to its badge variant: success for Open, warning for Waitlist, and outline for Draft and Closed. */
export function eventStatusBadgeVariant(status: EventStatus): BadgeProps["variant"] {
  switch (status) {
    case "open":
      return "success";
    case "waitlist":
      return "warning";
    case "closed":
    case "draft":
      return "outline";
    default:
      return casesHandled(status);
  }
}

/** Classification of an Event's schedule relative to today for choosing a publish target. */
export type PublishDate = "upcoming" | "past" | "unset";

/** Classifies a schedule as past once its last day falls before `today`, upcoming when its last day is today or later, or unset without a start date; dates are UTC-midnight calendar days. */
export function publishDate(schedule: EventSchedule, today: number): PublishDate {
  if (schedule.startDate === undefined) return "unset";

  return eventLastDaySort(schedule) < today ? "past" : "upcoming";
}

/** Preferred status when first publishing an Event: Open for upcoming Events, otherwise Waitlist. */
export function suggestedPublishTarget(date: PublishDate): PublishTarget {
  return date === "upcoming" ? "open" : "waitlist";
}

/** State of the Event status picker, tracking the saved status, selected option, and in-flight save. */
export type EventStatusEditorState = {
  readonly savedStatus: EventStatus;
  readonly selectedStatus: EventStatus;
  readonly saving: boolean;
};

/** Actions accepted by the Event status editor reducer. */
export type EventStatusEditorEvent =
  | { readonly type: "option-picked"; readonly status: EventStatus }
  | { readonly type: "save-started" }
  | { readonly type: "save-finished" };

/** Starts the status editor with `savedStatus` selected and no save in progress. */
export function initialEventStatusEditorState(savedStatus: EventStatus): EventStatusEditorState {
  return { savedStatus, selectedStatus: savedStatus, saving: false };
}

/** Selectable statuses for the editor: the saved status followed by legal next statuses. */
export function eventStatusEditorOptions(state: EventStatusEditorState): readonly EventStatus[] {
  return [state.savedStatus, ...nextEventStatuses(state.savedStatus)];
}

/** Reports whether the selected status is a different, legal next status and no save is in progress. */
export function eventStatusEditorCanSave(state: EventStatusEditorState): boolean {
  return (
    !state.saving &&
    state.selectedStatus !== state.savedStatus &&
    nextEventStatuses(state.savedStatus).includes(state.selectedStatus)
  );
}

/** Applies an editor action, ignoring illegal status picks and save actions that are not currently allowed. */
export function eventStatusEditorReducer(
  state: EventStatusEditorState,
  event: EventStatusEditorEvent,
): EventStatusEditorState {
  switch (event.type) {
    case "option-picked":
      return eventStatusEditorOptions(state).includes(event.status)
        ? { ...state, selectedStatus: event.status }
        : state;
    case "save-started":
      return eventStatusEditorCanSave(state) ? { ...state, saving: true } : state;
    case "save-finished":
      return state.saving ? { ...state, saving: false } : state;
    default:
      return casesHandled(event);
  }
}
