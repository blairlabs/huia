import { Link } from "@tanstack/react-router";
import { EntityAvatar } from "@/components/entity-avatar";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";

type PublicBreadcrumbOrg = {
  _id: string;
  name: string;
  slug: string;
  iconUrl?: string | null;
};

function OrgCrumbContent({ org }: { org: PublicBreadcrumbOrg }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2 leading-none">
      <EntityAvatar seed={org._id} name={org.name} src={org.iconUrl} className="size-5" />
      <span className="truncate leading-none">{org.name}</span>
    </span>
  );
}

export function PublicOrgBreadcrumb({ org }: { org: PublicBreadcrumbOrg }) {
  return (
    <Breadcrumb>
      <BreadcrumbList className="items-center leading-none">
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbPage className="inline-flex min-w-0 items-center leading-none">
            <OrgCrumbContent org={org} />
          </BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}

export function PublicEventBreadcrumb({
  org,
  eventName,
}: {
  org: PublicBreadcrumbOrg;
  eventName: string;
}) {
  return (
    <Breadcrumb>
      <BreadcrumbList className="items-center leading-none">
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbLink
            render={<Link to="/$org" params={{ org: org.slug }} />}
            className="inline-flex min-w-0 items-center leading-none"
          >
            <OrgCrumbContent org={org} />
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator className="inline-flex items-center" />
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbPage className="inline-flex truncate leading-none">{eventName}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}

export function PublicRegisterBreadcrumb({
  org,
  eventSlug,
  eventName,
}: {
  org: PublicBreadcrumbOrg;
  eventSlug: string;
  eventName: string;
}) {
  return (
    <Breadcrumb>
      <BreadcrumbList className="items-center leading-none">
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbLink
            render={<Link to="/$org" params={{ org: org.slug }} />}
            className="inline-flex min-w-0 items-center leading-none"
          >
            <OrgCrumbContent org={org} />
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator className="inline-flex items-center" />
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbLink
            render={<Link to="/$org/$event" params={{ org: org.slug, event: eventSlug }} />}
            className="inline-flex truncate leading-none"
          >
            {eventName}
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator className="inline-flex items-center" />
        <BreadcrumbItem>
          <BreadcrumbPage className="inline-flex leading-none">Register</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}
