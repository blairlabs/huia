import { Fragment } from "react";
import { Link, useParams, useRouterState } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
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

type DashboardBreadcrumbParams = {
  orgSlug?: string;
  eventId?: Id<"events">;
  campaignId?: Id<"emailCampaigns">;
};

type BuildCrumbsArgs = DashboardBreadcrumbParams & {
  pathname: string;
  orgLabel: string;
  orgLoading: boolean;
  eventLabel: string;
  eventLoading: boolean;
  campaignLabel: string;
  campaignLoading: boolean;
};

const eventSectionLabels: Record<string, string> = {
  "check-in": "Check-in",
  communications: "Communications",
  discounts: "Discount codes",
  participants: "Participants",
  printables: "Printables",
  settings: "Settings",
};

export function DashboardBreadcrumbs() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { orgSlug, eventId, campaignId } = useDashboardBreadcrumbParams();
  const org = useQuery(api.organizations.getBySlug, getOrgQueryArgs(orgSlug));
  const event = useQuery(api.events.getById, getEventQueryArgs(eventId));
  const campaign = useQuery(
    api.communications.getCampaignBreadcrumb,
    getCampaignQueryArgs(eventId, campaignId),
  );

  const crumbs = buildCrumbs({
    pathname: normalizePathname(pathname),
    orgSlug,
    orgLabel: getLabel(org?.name, "Organisation"),
    orgLoading: isLoadingDynamicLabel(orgSlug, org),
    eventId,
    eventLabel: getLabel(event?.name, "Event"),
    eventLoading: isLoadingDynamicLabel(eventId, event),
    campaignId,
    campaignLabel: getLabel(campaign?.subject, "Email"),
    campaignLoading: isLoadingDynamicLabel(campaignId, campaign),
  });

  return <DashboardBreadcrumbNav crumbs={crumbs} />;
}

function DashboardBreadcrumbNav({ crumbs }: { crumbs: Crumb[] }) {
  if (crumbs.length === 0) return null;

  return (
    <Breadcrumb className="min-w-0 overflow-hidden">
      <BreadcrumbList className="min-w-0 flex-nowrap overflow-hidden">
        {crumbs.map((crumb, index) => (
          <DashboardBreadcrumbEntry
            key={crumb.to ?? crumb.label}
            crumb={crumb}
            isLast={index === crumbs.length - 1}
          />
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

function DashboardBreadcrumbEntry({ crumb, isLast }: { crumb: Crumb; isLast: boolean }) {
  return (
    <Fragment>
      <BreadcrumbItem className="min-w-0">
        <DashboardBreadcrumbContent crumb={crumb} isLast={isLast} />
      </BreadcrumbItem>
      <DashboardBreadcrumbSeparator isLast={isLast} />
    </Fragment>
  );
}

function DashboardBreadcrumbContent({ crumb, isLast }: { crumb: Crumb; isLast: boolean }) {
  if (crumb.loading) return <DashboardBreadcrumbSkeleton crumb={crumb} />;
  if (isLast) return <BreadcrumbPage className="truncate">{crumb.label}</BreadcrumbPage>;
  if (!crumb.to) return <BreadcrumbPage className="truncate">{crumb.label}</BreadcrumbPage>;

  return (
    <BreadcrumbLink render={<Link to={crumb.to} />} className="truncate">
      {crumb.label}
    </BreadcrumbLink>
  );
}

function DashboardBreadcrumbSkeleton({ crumb }: { crumb: Crumb }) {
  return (
    <BreadcrumbPage className="flex min-w-0 items-center">
      <LineSkeleton className={crumb.skeletonClassName ?? "w-20"} />
    </BreadcrumbPage>
  );
}

function DashboardBreadcrumbSeparator({ isLast }: { isLast: boolean }) {
  if (isLast) return null;

  return <BreadcrumbSeparator className="shrink-0" />;
}

function useDashboardBreadcrumbParams(): DashboardBreadcrumbParams {
  const {
    org: orgSlug,
    event: eventParam,
    campaignId: campaignParam,
  } = useParams({
    strict: false,
  }) as {
    org?: string;
    event?: string;
    campaignId?: string;
  };

  return {
    orgSlug,
    eventId: eventParam as Id<"events"> | undefined,
    campaignId: campaignParam as Id<"emailCampaigns"> | undefined,
  };
}

function normalizePathname(pathname: string) {
  return pathname.replace(/\/$/, "");
}

function getLabel(label: string | undefined, fallback: string) {
  return label ?? fallback;
}

function isLoadingDynamicLabel(input: unknown, value: unknown) {
  return Boolean(input) && value === undefined;
}

function getOrgQueryArgs(orgSlug?: string) {
  return orgSlug ? { slug: orgSlug } : "skip";
}

function getEventQueryArgs(eventId?: Id<"events">) {
  return eventId ? { eventId } : "skip";
}

function getCampaignQueryArgs(eventId?: Id<"events">, campaignId?: Id<"emailCampaigns">) {
  return eventId && campaignId ? { eventId, campaignId } : "skip";
}

function buildCrumbs(args: BuildCrumbsArgs): Crumb[] {
  const settingsCrumbs = buildSettingsCrumbs(args.pathname);

  if (settingsCrumbs) return settingsCrumbs;
  if (!args.orgSlug) return [];

  return buildOrgCrumbs({ ...args, orgSlug: args.orgSlug });
}

function buildSettingsCrumbs(pathname: string): Crumb[] | undefined {
  if (pathname === "/dashboard/settings") {
    return [{ label: "Settings" }];
  }

  if (pathname === "/dashboard/settings/account") {
    return [{ label: "Settings", to: "/dashboard/settings" }, { label: "Account" }];
  }
}

function buildOrgCrumbs({
  pathname,
  orgSlug,
  orgLabel,
  orgLoading,
  eventId,
  eventLabel,
  eventLoading,
  campaignId,
  campaignLabel,
  campaignLoading,
}: BuildCrumbsArgs & { orgSlug: string }): Crumb[] {
  const orgPath = `/dashboard/${orgSlug}`;
  const eventListPath = `${orgPath}/events`;
  const orgCrumb = buildOrgCrumb({ orgPath, orgLabel, orgLoading });
  const orgSectionCrumbs = buildOrgSectionCrumbs({ pathname, orgPath, eventListPath, orgCrumb });

  if (orgSectionCrumbs) return orgSectionCrumbs;

  if (!eventId) return [];

  return buildEventCrumbs({
    pathname,
    eventListPath,
    eventId,
    orgCrumb,
    eventLabel,
    eventLoading,
    campaignId,
    campaignLabel,
    campaignLoading,
  });
}

function buildOrgCrumb({
  orgPath,
  orgLabel,
  orgLoading,
}: {
  orgPath: string;
  orgLabel: string;
  orgLoading: boolean;
}): Crumb {
  return {
    label: orgLabel,
    loading: orgLoading,
    skeletonClassName: "w-24",
    to: orgPath,
  };
}

function buildOrgSectionCrumbs({
  pathname,
  orgPath,
  eventListPath,
  orgCrumb,
}: {
  pathname: string;
  orgPath: string;
  eventListPath: string;
  orgCrumb: Crumb;
}): Crumb[] | undefined {
  const orgSectionLabels: Record<string, string> = {
    [eventListPath]: "Events",
    [`${orgPath}/members`]: "Members",
    [`${orgPath}/settings`]: "Settings",
  };
  const orgSectionLabel = orgSectionLabels[pathname];

  if (pathname === orgPath) return [removeCrumbLink(orgCrumb)];
  if (!orgSectionLabel) return undefined;

  return [orgCrumb, { label: orgSectionLabel }];
}

function buildEventCrumbs({
  pathname,
  eventListPath,
  eventId,
  orgCrumb,
  eventLabel,
  eventLoading,
  campaignId,
  campaignLabel,
  campaignLoading,
}: {
  pathname: string;
  eventListPath: string;
  eventId: Id<"events">;
  orgCrumb: Crumb;
  eventLabel: string;
  eventLoading: boolean;
  campaignId?: Id<"emailCampaigns">;
  campaignLabel: string;
  campaignLoading: boolean;
}): Crumb[] {
  const eventPath = `${eventListPath}/${eventId}`;
  const eventSection = pathname.slice(eventPath.length + 1);
  const eventCrumb = buildEventCrumb({ eventPath, eventLabel, eventLoading });
  const eventCrumbs: Crumb[] = [
    orgCrumb,
    { label: "Events", to: eventListPath },
    removeCrumbLink(eventCrumb),
  ];

  if (pathname === eventPath) return eventCrumbs;
  if (eventSection.startsWith("communications")) {
    return buildCommunicationsCrumbs({
      eventSectionCrumbs: [orgCrumb, { label: "Events", to: eventListPath }, eventCrumb],
      eventPath,
      eventSection,
      campaignId,
      campaignLabel,
      campaignLoading,
    });
  }

  const eventSectionLabel = eventSectionLabels[eventSection];
  if (!eventSectionLabel) return eventCrumbs;

  return [
    orgCrumb,
    { label: "Events", to: eventListPath },
    eventCrumb,
    { label: eventSectionLabel },
  ];
}

function buildCommunicationsCrumbs({
  eventSectionCrumbs,
  eventPath,
  eventSection,
  campaignId,
  campaignLabel,
  campaignLoading,
}: {
  eventSectionCrumbs: Crumb[];
  eventPath: string;
  eventSection: string;
  campaignId?: Id<"emailCampaigns">;
  campaignLabel: string;
  campaignLoading: boolean;
}): Crumb[] {
  const communicationsPath = `${eventPath}/communications`;
  const communicationsCrumb = { label: "Communications", to: communicationsPath };

  if (eventSection === "communications") {
    return [...eventSectionCrumbs, { label: "Communications" }];
  }

  if (eventSection === "communications/new") {
    return [...eventSectionCrumbs, communicationsCrumb, { label: "New email" }];
  }

  if (campaignId) {
    return [
      ...eventSectionCrumbs,
      communicationsCrumb,
      {
        label: campaignLabel,
        loading: campaignLoading,
        skeletonClassName: "w-32",
      },
    ];
  }

  return [...eventSectionCrumbs, { label: "Communications" }];
}

function buildEventCrumb({
  eventPath,
  eventLabel,
  eventLoading,
}: {
  eventPath: string;
  eventLabel: string;
  eventLoading: boolean;
}): Crumb {
  return {
    label: eventLabel,
    loading: eventLoading,
    skeletonClassName: "w-28",
    to: eventPath,
  };
}

function removeCrumbLink(crumb: Crumb): Crumb {
  return { ...crumb, to: undefined };
}
