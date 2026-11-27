import type { SettingsRowKind } from "@/components/settings/settings-skeleton";
import { SettingsPageSkeleton } from "@/components/settings/settings-skeleton";

const EVENT_GENERAL_SECTIONS: readonly (readonly SettingsRowKind[])[] = [
  ["field", "field", "field"],
  ["field", "field", "block"],
  ["captioned", "editor"],
  ["compact"],
];

export function EventSettingsSkeleton() {
  return <SettingsPageSkeleton sections={EVENT_GENERAL_SECTIONS} />;
}
