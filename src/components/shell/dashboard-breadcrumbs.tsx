import { Fragment } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { asOptionalId, useRouteParams } from "@/lib/ids";
import { eventByIdQuery, organisationQuery } from "@/lib/convex-queries";
import { useOrg } from "@/lib/use-org";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { LineSkeleton } from "@/components/line-skeleton";

type Crumb = {
  label: string;
  to?: string;
  loading?: boolean;
  skeletonClassName?: string;
};

const eventSectionLabels = new Map<string, string>([
  ["check-in", "Check-in"],
  ["communications", "Communications"],
  ["discounts", "Discount codes"],
  ["participants", "Participants"],
  ["payments", "Payments"],
  ["printables", "Printables"],
  ["settings", "Settings"],
]);

const eventSettingsLabels = new Map<string, string>([
  ["lifecycle", "Lifecycle"],
  ["pricing", "Pricing"],
  ["waitlist", "Waitlist"],
  ["registration", "Registration"],
]);

const orgSettingsLabels = new Map<string, string>([
  ["branding", "Branding"],
  ["links", "Links"],
  ["notifications", "Notifications"],
  ["account", "Account"],
]);

export function DashboardBreadcrumbs() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { event, campaignId } = useRouteParams();
  const eventId = asOptionalId<"events">(event);
  const emailCampaignId = asOptionalId<"emailCampaigns">(campaignId);
  const { can } = useOrg();
  const { data: org } = useQuery(organisationQuery());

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
          <Fragment key={crumb.to ?? crumb.label}>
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
      <BreadcrumbPage className="flex min-w-0 items-center">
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
    to: canViewOverview ? "/dashboard" : "/dashboard/events",
  };

  if (pathname === "/dashboard") return [{ ...org, to: undefined }];

  if (pathname === "/dashboard/events") return [org, { label: "Events" }];

  if (pathname === "/dashboard/access") return [org, { label: "Access" }];

  if (pathname.startsWith("/dashboard/settings")) {
    if (pathname === "/dashboard/settings") return [org, { label: "Settings" }];

    const settingsPage = orgSettingsLabels.get(pathname.slice("/dashboard/settings/".length));

    if (!canManageOrg && settingsPage) return [org, { label: settingsPage }];

    const settings = { label: "Settings", to: "/dashboard/settings" };

    if (pathname.startsWith("/dashboard/settings/notifications/")) {
      return [
        org,
        settings,
        { label: "Notifications", to: "/dashboard/settings/notifications" },
        { label: pathname.endsWith("/new") ? "Add notification" : "Edit notification" },
      ];
    }

    return settingsPage ? [org, settings, { label: settingsPage }] : [org, settings];
  }

  if (!eventId) return [org];

  const eventBase = `/dashboard/events/${eventId}`;

  const eventCrumb: Crumb = {
    label: eventLabel,
    loading: eventLoading,
    skeletonClassName: "w-28",
    to: canViewOverview ? eventBase : undefined,
  };

  const base = [org, { label: "Events", to: "/dashboard/events" }];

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

  if (section.startsWith("settings/")) {
    const settingsPage = eventSettingsLabels.get(section.slice("settings/".length));
    const settings = { label: "Settings", to: `${eventBase}/settings` };

    return settingsPage
      ? [...base, eventCrumb, settings, { label: settingsPage }]
      : [...base, eventCrumb, settings];
  }

  const sectionLabel = eventSectionLabels.get(section);

  return sectionLabel ? [...base, eventCrumb, { label: sectionLabel }] : [...base, eventCrumb];
}
