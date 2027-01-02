import { createFileRoute } from "@tanstack/react-router";
import { RouteErrorScreen } from "@/components/route-error";
import { ContentPage } from "@/components/content-page";
import { Text } from "@/components/text";
import { AuditLogTable } from "@/features/audit-log/audit-log-table";
import {
  auditLogListQuery,
  DEFAULT_AUDIT_LOG_FILTERS,
  FIRST_TABLE_PAGE,
} from "@/features/events/event-table-queries";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { organizationQuery } from "@/lib/convex-queries";
import { orgPageQuery } from "@/features/organization/queries";
import { loadDashboardRoute } from "@/lib/dashboard-load";

/** Settings route displaying the Organisation's audit log of Admin and Helper actions. */
export const Route = createFileRoute("/dashboard/settings/audit-log")({
  codeSplitGroupings: [["component"]],
  loader: {
    staleReloadMode: "blocking",
    handler: (args) =>
      loadDashboardRoute(args, async ({ query }) => {
        await Promise.all([
          query(orgPageQuery),
          query(organizationQuery()),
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
    <ContentPage
      title="Audit log"
      description={<Text variant="muted">Review what admins and helpers changed, and when.</Text>}
    >
      <AuditLogTable timeZone={timeZone} />
    </ContentPage>
  );
}
