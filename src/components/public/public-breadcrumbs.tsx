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
import { cn } from "@/lib/utils";

type PublicBreadcrumbOrg = Pick<
  Awaited<ReturnType<typeof toPublicOrg>>,
  "_id" | "name" | "iconUrl"
>;

type PublicBreadcrumbEvent = { name: string; slug: string | null };

function EventCrumb({ event, current }: { event: PublicBreadcrumbEvent; current: boolean }) {
  if (current || event.slug === null) {
    return <BreadcrumbPage className="min-w-0 truncate leading-none">{event.name}</BreadcrumbPage>;
  }

  return (
    <BreadcrumbLink
      render={<Link to="/events/$event" params={{ event: event.slug }} />}
      className="min-w-0 truncate leading-none"
    >
      {event.name}
    </BreadcrumbLink>
  );
}

/** Breadcrumb trail linking the Organisation home page, the Event (rendered as the current page when `page` is omitted, or a link when `event.slug` is non-null), and an optional subpage title. */
export function PublicBreadcrumb({
  org,
  event,
  page,
}: {
  org: PublicBreadcrumbOrg;
  event: PublicBreadcrumbEvent;
  page?: string;
}) {
  const eventIsHeading = page === undefined;

  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="min-w-0 flex-nowrap">
        <BreadcrumbItem className="min-w-0 shrink-[2]">
          <BreadcrumbLink
            render={<Link to="/" />}
            className="inline-flex min-w-0 items-center gap-2 leading-none"
          >
            <EntityAvatar seed={org._id} name={org.name} src={org.iconUrl} size={20} />
            <span className="min-w-0 truncate">{org.name}</span>
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator
          className={cn("inline-flex shrink-0 items-center", eventIsHeading && "max-sm:hidden")}
        />
        <BreadcrumbItem className={cn("min-w-0 shrink-[2]", eventIsHeading && "max-sm:hidden")}>
          <EventCrumb event={event} current={eventIsHeading} />
        </BreadcrumbItem>
        {page === undefined ? null : (
          <>
            <BreadcrumbSeparator className="inline-flex shrink-0 items-center" />
            <BreadcrumbItem className="min-w-0 shrink-[0.25]">
              <BreadcrumbPage className="min-w-0 truncate leading-none">{page}</BreadcrumbPage>
            </BreadcrumbItem>
          </>
        )}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
