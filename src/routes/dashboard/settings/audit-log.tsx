import { createFileRoute } from "@tanstack/react-router";
import { RouteErrorScreen } from "@/components/route-error";
import { SettingsPage } from "@/components/settings/settings-layout";
import { AuditLogTable } from "@/features/audit-log/audit-log-table";
import {
  auditLogListQuery,
  DEFAULT_AUDIT_LOG_FILTERS,
  FIRST_TABLE_PAGE,
} from "@/features/events/event-table-queries";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { organisationQuery } from "@/lib/convex-queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";

export const Route = createFileRoute("/dashboard/settings/audit-log")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        await Promise.all([
          query(organisationQuery()),
          query(auditLogListQuery(DEFAULT_AUDIT_LOG_FILTERS, FIRST_TABLE_PAGE)),
        ]);
      }),
  },
  errorComponent: RouteErrorScreen,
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
