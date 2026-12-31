import { Fragment } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { asOptionalId, useRouteParams } from "@/lib/ids";
import { eventByIdQuery, organizationQuery } from "@/lib/convex-queries";
import { useOrg } from "@/lib/use-org";
import { useDashboardPathname } from "@/components/shell/use-dashboard-pathname";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { LineSkeleton } from "@/components/line-skeleton";
import {
  DASHBOARD_PATH,
  EVENT_SECTIONS,
  EVENTS_PATH,
  ORG_SECTIONS,
  SETTINGS_PATH,
  labelForSegment,
  sectionForPath,
  settingsPageLabel,
} from "@/components/shell/dashboard-sections";

type Crumb = {
  label: string;
  to?: string;
  loading?: boolean;
  skeletonClassName?: string;
};

/** Route-driven breadcrumb trail for dashboard, settings, Event, and Campaign pages, displaying skeletons while Organisation, Event, or Campaign queries load. */
export function DashboardBreadcrumbs() {
  const pathname = useDashboardPathname();
  const { event, campaignId } = useRouteParams();
  const eventId = asOptionalId<"events">(event);
  const emailCampaignId = asOptionalId<"emailCampaigns">(campaignId);
  const { can } = useOrg();
  const { data: org } = useQuery(organizationQuery());

  const { data: eventDoc } = useQuery(eventByIdQuery(eventId));

  const canReadCampaigns = can("campaigns:manage");

  const { data: campaign } = useQuery(
    convexQuery(
      api.communications.campaigns.getCampaignBreadcrumb,
      canReadCampaigns && eventId && emailCampaignId
        ? { eventId, campaignId: emailCampaignId }
        : "skip",
    ),
  );

  const crumbs = buildCrumbs({
    pathname: pathname.replace(/\/$/, ""),
    orgLabel: org?.name ?? "Organisation",
    orgLoading: org === undefined,
    canViewOverview: can("analytics:read"),
    canManageOrg: can("org:manage"),
    eventId,
    eventLabel: eventDoc?.name ?? "Event",
    eventLoading: eventId !== undefined && eventDoc === undefined,
    campaignLabel: campaign?.subject ?? "Email",
    campaignLoading: canReadCampaigns && campaignId !== undefined && campaign === undefined,
  });

  if (crumbs.length === 0) return null;

  return (
    <Breadcrumb className="min-w-0 overflow-hidden">
      <BreadcrumbList className="min-w-0 flex-nowrap overflow-hidden text-xs">
        {crumbs.map((crumb, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- a crumb is its place in the trail: labels change as they load, and links change with permissions and can repeat
          <Fragment key={index}>
            <BreadcrumbItem className="min-w-0">
              <BreadcrumbEntry crumb={crumb} isLast={index === crumbs.length - 1} />
            </BreadcrumbItem>
            {index === crumbs.length - 1 ? null : <BreadcrumbSeparator className="shrink-0" />}
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

function BreadcrumbEntry({ crumb, isLast }: { crumb: Crumb; isLast: boolean }) {
  if (crumb.loading) {
    return (
      <BreadcrumbPage className="delayed-reveal flex min-w-0 items-center">
        <LineSkeleton className={crumb.skeletonClassName ?? "w-20"} />
      </BreadcrumbPage>
    );
  }

  if (isLast || !crumb.to) {
    return <BreadcrumbPage className="truncate">{crumb.label}</BreadcrumbPage>;
  }

  return (
    <BreadcrumbLink render={<Link to={crumb.to} />} className="truncate">
      {crumb.label}
    </BreadcrumbLink>
  );
}

function buildCrumbs({
  pathname,
  orgLabel,
  orgLoading,
  canViewOverview,
  canManageOrg,
  eventId,
  eventLabel,
  eventLoading,
  campaignLabel,
  campaignLoading,
}: {
  pathname: string;
  orgLabel: string;
  orgLoading: boolean;
  canViewOverview: boolean;
  canManageOrg: boolean;
  eventId?: Id<"events">;
  eventLabel: string;
  eventLoading: boolean;
  campaignLabel: string;
  campaignLoading: boolean;
}): Crumb[] {
  const org: Crumb = {
    label: orgLabel,
    loading: orgLoading,
    skeletonClassName: "w-24",
    to: canViewOverview ? DASHBOARD_PATH : EVENTS_PATH,
  };

  if (pathname === DASHBOARD_PATH) return [{ ...org, to: undefined }];

  const orgPath = pathname.slice(DASHBOARD_PATH.length + 1);
  const orgSection = sectionForPath(ORG_SECTIONS, orgPath);

  if (orgSection && orgSection.segment !== "" && orgPath === orgSection.segment) {
    return [org, { label: orgSection.label }];
  }

  if (orgSection?.segment === "settings") {
    const settingsPage = settingsPageLabel(orgPath.slice("settings/".length));

    if (!canManageOrg && settingsPage) return [org, { label: settingsPage }];

    const settings = { label: orgSection.label, to: SETTINGS_PATH };

    if (pathname.startsWith(`${SETTINGS_PATH}/notifications/`)) {
      return [
        org,
        settings,
        { label: "Notifications", to: `${SETTINGS_PATH}/notifications` },
        { label: pathname.endsWith("/new") ? "Add notification" : "Edit notification" },
      ];
    }

    return settingsPage ? [org, settings, { label: settingsPage }] : [org, settings];
  }

  if (!eventId) return [org];

  const eventBase = `${EVENTS_PATH}/${eventId}`;

  const eventCrumb: Crumb = {
    label: eventLabel,
    loading: eventLoading,
    skeletonClassName: "w-28",
    to: canViewOverview ? eventBase : undefined,
  };

  const base = [org, { label: "Events", to: EVENTS_PATH }];

  if (pathname === eventBase) return [...base, { ...eventCrumb, to: undefined }];

  const section = pathname.slice(eventBase.length + 1);

  if (section.startsWith("communications")) {
    const communications = { label: "Communications", to: `${eventBase}/communications` };

    if (section === "communications") return [...base, eventCrumb, { label: "Communications" }];

    if (section === "communications/new") {
      return [...base, eventCrumb, communications, { label: "New email" }];
    }

    return [
      ...base,
      eventCrumb,
      communications,
      {
        label: campaignLabel,
        loading: campaignLoading,
        skeletonClassName: "w-32",
      },
    ];
  }

  const eventSection = sectionForPath(EVENT_SECTIONS, section);

  if (eventSection?.pages && section.includes("/")) {
    const page = labelForSegment(
      eventSection.pages,
      section.slice(eventSection.segment.length + 1),
    );

    const parent = { label: eventSection.label, to: `${eventBase}/${eventSection.segment}` };

    return page ? [...base, eventCrumb, parent, { label: page }] : [...base, eventCrumb, parent];
  }

  const sectionLabel = eventSection?.label;

  return sectionLabel ? [...base, eventCrumb, { label: sectionLabel }] : [...base, eventCrumb];
}
