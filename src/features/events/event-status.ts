import type { BadgeProps } from "@/components/ui/badge";
import { eventLastDaySort, type EventSchedule } from "@/shared/event-schedule";
import { nextEventStatuses, type EventStatus, type PublishTarget } from "@/shared/event-status";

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
  }
}

export function eventStatusBadgeVariant(status: EventStatus): BadgeProps["variant"] {
  switch (status) {
    case "open":
      return "success";
    case "waitlist":
      return "warning";
    case "closed":
    case "draft":
      return "outline";
  }
}

export type PublishDate = "upcoming" | "past" | "unset";

export function publishDate(schedule: EventSchedule, today: number): PublishDate {
  if (schedule.startDate === undefined) return "unset";

  return eventLastDaySort(schedule) < today ? "past" : "upcoming";
}

export function suggestedPublishTarget(date: PublishDate): PublishTarget {
  return date === "upcoming" ? "open" : "waitlist";
}

export type EventStatusEditorState = {
  readonly savedStatus: EventStatus;
  readonly selectedStatus: EventStatus;
  readonly saving: boolean;
};

export type EventStatusEditorEvent =
  | { readonly type: "option-picked"; readonly status: EventStatus }
  | { readonly type: "save-started" }
  | { readonly type: "save-finished" };

export function initialEventStatusEditorState(savedStatus: EventStatus): EventStatusEditorState {
  return { savedStatus, selectedStatus: savedStatus, saving: false };
}

export function eventStatusEditorOptions(state: EventStatusEditorState): readonly EventStatus[] {
  return [state.savedStatus, ...nextEventStatuses(state.savedStatus)];
}

export function eventStatusEditorCanSave(state: EventStatusEditorState): boolean {
  return (
    !state.saving &&
    state.selectedStatus !== state.savedStatus &&
    nextEventStatuses(state.savedStatus).includes(state.selectedStatus)
  );
}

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
  }
}
