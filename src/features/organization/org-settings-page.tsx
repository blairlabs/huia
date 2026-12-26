import type { ReactNode } from "react";
import { Text } from "@/components/text";
import { SettingsPage } from "@/components/settings/settings-layout";

/** Settings page frame shared by the Organisation settings pages: auto-save is on only for Admins, and everyone else sees a notice that only Admins can edit. */
export function OrgSettingsPage({
  title,
  description,
  isAdmin,
  children,
}: {
  title: string;
  description: string;
  isAdmin: boolean;
  children: ReactNode;
}) {
  return (
    <SettingsPage
      title={title}
      description={description}
      autoSave={isAdmin}
      notice={
        isAdmin ? null : <Text variant="caption">Only admins can edit organisation settings.</Text>
      }
    >
      {children}
    </SettingsPage>
  );
}
