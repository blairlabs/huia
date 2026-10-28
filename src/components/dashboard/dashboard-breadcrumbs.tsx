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
  const { event, campaignId } = useParams({ strict: false }) as {
    event?: string;
    campaignId?: string;
  };
  const eventId = event as Id<"events"> | undefined;
  const club = useQuery(api.organizations.get);
  const eventDoc = useQuery(api.events.getById, eventId ? { eventId } : "skip");
  const campaign = useQuery(
    api.communications.getCampaignBreadcrumb,
    eventId && campaignId ? { eventId, campaignId: campaignId as Id<"emailCampaigns"> } : "skip",
  );

  const crumbs = buildCrumbs({
    pathname: pathname.replace(/\/$/, ""),
    clubLabel: club?.name ?? "Club",
    clubLoading: club === undefined,
    eventId,
    eventLabel: eventDoc?.name ?? "Event",
    eventLoading: eventId !== undefined && eventDoc === undefined,
    campaignLabel: campaign?.subject ?? "Email",
    campaignLoading: campaignId !== undefined && campaign === undefined,
  });

  if (crumbs.length === 0) return null;

  return (
    <Breadcrumb className="min-w-0 overflow-hidden">
      <BreadcrumbList className="min-w-0 flex-nowrap overflow-hidden">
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
  clubLabel,
  clubLoading,
  eventId,
  eventLabel,
  eventLoading,
  campaignLabel,
  campaignLoading,
}: {
  pathname: string;
  clubLabel: string;
  clubLoading: boolean;
  eventId?: Id<"events">;
  eventLabel: string;
  eventLoading: boolean;
  campaignLabel: string;
  campaignLoading: boolean;
}): Crumb[] {
  const club: Crumb = {
    label: clubLabel,
    loading: clubLoading,
    skeletonClassName: "w-24",
    to: "/dashboard",
  };

  if (pathname === "/dashboard") return [{ ...club, to: undefined }];
  if (pathname === "/dashboard/events") return [club, { label: "Events" }];
  if (pathname === "/dashboard/access") return [club, { label: "Access" }];
  if (pathname.startsWith("/dashboard/settings")) {
    if (pathname === "/dashboard/settings") return [club, { label: "Settings" }];
    if (pathname === "/dashboard/settings/account") {
      return [club, { label: "Settings", to: "/dashboard/settings" }, { label: "Account" }];
    }
    return [club, { label: "Settings", to: "/dashboard/settings" }];
  }

  if (!eventId) return [club];

  const eventBase = `/dashboard/events/${eventId}`;
  const eventCrumb: Crumb = {
    label: eventLabel,
    loading: eventLoading,
    skeletonClassName: "w-28",
    to: eventBase,
  };
  const base = [club, { label: "Events", to: "/dashboard/events" }];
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

  const sectionLabel = eventSectionLabels[section];
  return sectionLabel ? [...base, eventCrumb, { label: sectionLabel }] : [...base, eventCrumb];
}
