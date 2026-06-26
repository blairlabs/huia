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

type Crumb = {
  label: string;
  to?: string;
};

type DashboardBreadcrumbParams = {
  orgSlug?: string;
  eventId?: Id<"events">;
};

type BuildCrumbsArgs = DashboardBreadcrumbParams & {
  pathname: string;
  orgLabel: string;
  eventLabel: string;
};

const eventSectionLabels: Record<string, string> = {
  "check-in": "Check-in",
  discounts: "Discount codes",
  participants: "Participants",
  settings: "Settings",
};

export function DashboardBreadcrumbs() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { orgSlug, eventId } = useDashboardBreadcrumbParams();
  const org = useQuery(api.organizations.getBySlug, getOrgQueryArgs(orgSlug));
  const event = useQuery(api.events.getById, getEventQueryArgs(eventId));

  const crumbs = buildCrumbs({
    pathname: normalizePathname(pathname),
    orgSlug,
    orgLabel: getLabel(org?.name, "Organisation"),
    eventId,
    eventLabel: getLabel(event?.name, "Event"),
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
  if (isLast) return <BreadcrumbPage className="truncate">{crumb.label}</BreadcrumbPage>;
  if (!crumb.to) return <BreadcrumbPage className="truncate">{crumb.label}</BreadcrumbPage>;

  return (
    <BreadcrumbLink render={<Link to={crumb.to} />} className="truncate">
      {crumb.label}
    </BreadcrumbLink>
  );
}

function DashboardBreadcrumbSeparator({ isLast }: { isLast: boolean }) {
  if (isLast) return null;

  return <BreadcrumbSeparator className="shrink-0" />;
}

function useDashboardBreadcrumbParams(): DashboardBreadcrumbParams {
  const { org: orgSlug, event: eventParam } = useParams({ strict: false }) as {
    org?: string;
    event?: string;
  };

  return {
    orgSlug,
    eventId: eventParam as Id<"events"> | undefined,
  };
}

function normalizePathname(pathname: string) {
  return pathname.replace(/\/$/, "");
}

function getLabel(label: string | undefined, fallback: string) {
  return label ?? fallback;
}

function getOrgQueryArgs(orgSlug?: string) {
  return orgSlug ? { slug: orgSlug } : "skip";
}

function getEventQueryArgs(eventId?: Id<"events">) {
  return eventId ? { eventId } : "skip";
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
  eventId,
  eventLabel,
}: BuildCrumbsArgs & { orgSlug: string }): Crumb[] {
  const orgPath = `/dashboard/${orgSlug}`;
  const eventListPath = `${orgPath}/events`;
  const orgSectionCrumbs = buildOrgSectionCrumbs({ pathname, orgPath, eventListPath, orgLabel });

  if (orgSectionCrumbs) return orgSectionCrumbs;

  if (!eventId) return [];

  return buildEventCrumbs({ pathname, eventListPath, eventId, orgPath, orgLabel, eventLabel });
}

function buildOrgSectionCrumbs({
  pathname,
  orgPath,
  eventListPath,
  orgLabel,
}: {
  pathname: string;
  orgPath: string;
  eventListPath: string;
  orgLabel: string;
}): Crumb[] | undefined {
  const orgSectionLabels: Record<string, string> = {
    [eventListPath]: "Events",
    [`${orgPath}/members`]: "Members",
    [`${orgPath}/settings`]: "Settings",
  };
  const orgSectionLabel = orgSectionLabels[pathname];

  if (pathname === orgPath) return [{ label: orgLabel }];
  if (!orgSectionLabel) return undefined;

  return [{ label: orgLabel, to: orgPath }, { label: orgSectionLabel }];
}

function buildEventCrumbs({
  pathname,
  eventListPath,
  eventId,
  orgPath,
  orgLabel,
  eventLabel,
}: {
  pathname: string;
  eventListPath: string;
  eventId: Id<"events">;
  orgPath: string;
  orgLabel: string;
  eventLabel: string;
}): Crumb[] {
  const eventPath = `${eventListPath}/${eventId}`;
  const eventSection = pathname.slice(eventPath.length + 1);
  const eventSectionLabel = eventSectionLabels[eventSection];
  const eventCrumbs: Crumb[] = [
    { label: orgLabel, to: orgPath },
    { label: "Events", to: eventListPath },
    { label: eventLabel },
  ];

  if (pathname === eventPath) return eventCrumbs;
  if (!eventSectionLabel) return eventCrumbs;

  return [
    { label: orgLabel, to: orgPath },
    { label: "Events", to: eventListPath },
    { label: eventLabel, to: eventPath },
    { label: eventSectionLabel },
  ];
}
