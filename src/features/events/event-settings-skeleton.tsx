import type { SettingsRowKind } from "@/components/settings/settings-skeleton";
import { SettingsPageSkeleton } from "@/components/settings/settings-skeleton";

const EVENT_SETTINGS_SECTIONS = {
  general: [
    ["field", "field", "field"],
    ["field", "field", "block"],
    ["captioned", "editor"],
    ["compact"],
  ],
  pricing: [["compact", "field"]],
  lifecycle: [["field", "block"]],
  registration: [["compact", "field"], ["compact"], ["captioned"]],
  waitlist: [["textarea"]],
  "check-in": [["field"], ["field"]],
  discounts: [],
} as const satisfies Record<string, readonly (readonly SettingsRowKind[])[]>;

export type EventSettingsPage = keyof typeof EVENT_SETTINGS_SECTIONS;

export function EventSettingsSkeleton({ page = "general" }: { page?: EventSettingsPage }) {
  return <SettingsPageSkeleton sections={EVENT_SETTINGS_SECTIONS[page]} />;
}
