import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { CenteredMessage, Muted, PageTitle, Row, Stack } from "@/components/primitives";
import { Card, CardContent } from "@/components/ui/card";
import { EventsListSkeleton } from "@/components/dashboard/skeletons";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/$org/events/")({
  component: EventsList,
});

function EventsList() {
  const { org, isOwner } = useOrg();
  const events = useQuery(api.events.listForOrg, org ? { orgId: org._id } : "skip");
  const navigate = useNavigate();
  const isLoading = org === undefined || events === undefined;
  const isNotFound = org === null;

  if (isLoading) return <EventsListSkeleton showAction={org === undefined || isOwner} />;
  if (isNotFound) return <CenteredMessage>Organisation not found.</CenteredMessage>;

  return (
    <Stack gap={6}>
      <Row className="justify-between">
        <PageTitle>Events</PageTitle>
        {isOwner ? <CreateEventDialog orgId={org._id} /> : null}
      </Row>

      {events.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Muted>No events yet. Create your first one to get started.</Muted>
          </CardContent>
        </Card>
      ) : (
        <Stack gap={2}>
          {events.map((event) => {
            const isPublished = event.status === "published";

            return (
              <Card
                key={event._id}
                className="cursor-pointer py-0 transition-colors hover:bg-muted/50"
                onClick={async () =>
                  await navigate({
                    to: "/dashboard/$org/events/$event",
                    params: { org: org.slug, event: event._id },
                  })
                }
              >
                <CardContent className="flex items-center justify-between py-4">
                  <Stack gap={1}>
                    <span className="font-medium">{event.name}</span>
                    <Muted>
                      /{org.slug}/{event.slug}
                    </Muted>
                  </Stack>
                  <Badge variant={isPublished ? "default" : "secondary"}>{event.status}</Badge>
                </CardContent>
              </Card>
            );
          })}
        </Stack>
      )}
    </Stack>
  );
}

function CreateEventDialog({ orgId }: { orgId: Id<"organizations"> }) {
  const create = useMutation(api.events.create);
  const navigate = useNavigate();
  const { org } = useOrg();
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit() {
    if (!name.trim()) return;
    setPending(true);
    try {
      const eventId = await create({ orgId, name: name.trim() });
      setOpen(false);
      setName("");
      if (org)
        await navigate({
          to: "/dashboard/$org/events/$event",
          params: { org: org.slug, event: eventId },
        });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create event");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button>
            <HugeiconsIcon icon={Add01Icon} size={16} />
            New event
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create event</DialogTitle>
          <DialogDescription>You can edit all the details after creating it.</DialogDescription>
        </DialogHeader>
        <Stack gap={2}>
          <Label htmlFor="event-name">Event name</Label>
          <Input
            id="event-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Annual Conference 2026"
            autoFocus
          />
        </Stack>
        <DialogFooter>
          <Button onClick={submit} disabled={pending || !name.trim()}>
            {pending ? "Creating…" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
