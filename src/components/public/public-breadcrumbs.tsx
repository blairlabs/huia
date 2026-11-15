import type { toPublicOrg } from "@/convex/organizations";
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

type PublicBreadcrumbOrg = Pick<
  Awaited<ReturnType<typeof toPublicOrg>>,
  "_id" | "name" | "iconUrl"
>;

type PublicBreadcrumbEvent = { name: string; slug: string | null };

function EventCrumb({ event, current }: { event: PublicBreadcrumbEvent; current: boolean }) {
  if (current || event.slug === null) {
    return <BreadcrumbPage className="truncate leading-none">{event.name}</BreadcrumbPage>;
  }

  return (
    <BreadcrumbLink
      render={<Link to="/events/$event" params={{ event: event.slug }} />}
      className="truncate leading-none"
    >
      {event.name}
    </BreadcrumbLink>
  );
}

export function PublicBreadcrumb({
  org,
  event,
  page,
}: {
  org: PublicBreadcrumbOrg;
  event: PublicBreadcrumbEvent;
  page?: string;
}) {
  return (
    <Breadcrumb>
      <BreadcrumbList className="items-center leading-none">
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbLink
            render={<Link to="/" />}
            className="inline-flex min-w-0 items-center gap-2 leading-none"
          >
            <EntityAvatar seed={org._id} name={org.name} src={org.iconUrl} size={20} />
            <span className="truncate">{org.name}</span>
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator className="inline-flex items-center" />
        <BreadcrumbItem className="min-w-0">
          <EventCrumb event={event} current={page === undefined} />
        </BreadcrumbItem>
        {page === undefined ? null : (
          <>
            <BreadcrumbSeparator className="inline-flex items-center" />
            <BreadcrumbItem className="min-w-0">
              <BreadcrumbPage className="truncate leading-none">{page}</BreadcrumbPage>
            </BreadcrumbItem>
          </>
        )}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
