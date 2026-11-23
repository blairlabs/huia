import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/components/settings/settings-layout";
import { AuditLogTable } from "@/features/audit-log/audit-log-table";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";

export const Route = createFileRoute("/dashboard/settings/audit-log")({
  component: AuditLogSettings,
});

function AuditLogSettings() {
  const timeZone = useOrgTimeZone();

  return (
    <SettingsPage
      title="Audit log"
      description="Review what admins and helpers changed, and when."
      autoSave={false}
      className="max-w-6xl gap-6"
    >
      <AuditLogTable timeZone={timeZone} />
    </SettingsPage>
  );
}
