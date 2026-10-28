import { useState } from "react";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, InboxIcon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Brand } from "@/components/brand";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime } from "@/lib/format";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";

// Email captured by the dev outbox (convex/devOutbox.ts) on a local Convex
// backend without RESEND_API_KEY. The queries return null on a cloud
// deployment, so the page is a 404 there.
export const Route = createFileRoute("/dev/mailbox")({
  head: () => ({ meta: [{ title: "Mailbox · Lectern" }] }),
  component: Mailbox,
});

type MailboxEmail = NonNullable<FunctionReturnType<typeof api.devOutbox.list>>[number];

function Mailbox() {
  const { data: emails } = useQuery(convexQuery(api.devOutbox.list));
  const timeZone = useOrgTimeZone();
  const [selectedId, setSelectedId] = useState<Id<"devOutbox"> | null>(null);
  const isLoading = emails === undefined;
  const isNotFound = emails === null;

  if (isNotFound) throw notFound();

  const selected = emails?.find((email) => email._id === selectedId) ?? emails?.[0] ?? null;

  return (
    <div className="flex h-svh flex-col">
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <Brand />
        <span className="text-muted-foreground">/</span>
        <h1 className="font-medium">Mailbox</h1>
        <span className="text-sm text-muted-foreground">
          {emails ? `${emails.length} captured` : null}
        </span>
        <ClearMailboxButton disabled={!emails || emails.length === 0} />
      </header>
      {isLoading ? (
        <MailboxSkeleton />
      ) : emails.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={InboxIcon} />
            </EmptyMedia>
            <EmptyTitle>No email yet</EmptyTitle>
            <EmptyDescription>
              Email the app sends from this local backend shows up here instead of going out.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(16rem,22rem)_1fr]">
          <ul className="min-h-0 overflow-y-auto border-r">
            {emails.map((email) => (
              <li key={email._id}>
                <EmailListItem
                  email={email}
                  timeZone={timeZone}
                  isSelected={email._id === selected?._id}
                  onSelect={() => setSelectedId(email._id)}
                />
              </li>
            ))}
          </ul>
          {selected ? <EmailPreview id={selected._id} timeZone={timeZone} /> : null}
        </div>
      )}
    </div>
  );
}

function ClearMailboxButton({ disabled }: { disabled: boolean }) {
  const clear = useMutation(api.devOutbox.clear);
  const [isClearing, setIsClearing] = useState(false);

  async function handleClear() {
    setIsClearing(true);

    try {
      await clear();
    } catch (err) {
      toastError(err, "Could not clear the mailbox");
    } finally {
      setIsClearing(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="ml-auto"
      disabled={disabled || isClearing}
      onClick={handleClear}
    >
      <HugeiconsIcon icon={Delete02Icon} data-icon="inline-start" />
      Clear mailbox
    </Button>
  );
}

function EmailListItem({
  email,
  timeZone,
  isSelected,
  onSelect,
}: {
  email: MailboxEmail;
  timeZone: string;
  isSelected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={isSelected}
      className={cn(
        "flex w-full flex-col gap-1 border-b px-4 py-3 text-left transition-colors hover:bg-muted/50",
        isSelected && "bg-muted",
      )}
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="truncate text-sm font-medium">{email.to}</span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {formatDateTime(email._creationTime, timeZone)}
        </span>
      </span>
      <span className="truncate text-sm text-muted-foreground">{email.subject}</span>
    </button>
  );
}

// Links open in a new tab; the sandbox allows no scripts.
const PREVIEW_BASE = '<base target="_blank">';

function EmailPreview({ id, timeZone }: { id: Id<"devOutbox">; timeZone: string }) {
  const { data: email } = useQuery(convexQuery(api.devOutbox.get, { id }));

  if (email === undefined) {
    return (
      <div className="p-6">
        <Skeleton className="h-full w-full" />
      </div>
    );
  }

  if (email === null) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HugeiconsIcon icon={InboxIcon} />
          </EmptyMedia>
          <EmptyTitle>Email not found</EmptyTitle>
          <EmptyDescription>
            It may have been cleared from the mailbox since the list loaded.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <article className="flex min-h-0 flex-col">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-b px-6 py-4 text-sm">
        <dt className="text-muted-foreground">Subject</dt>
        <dd className="flex items-center gap-2 font-medium">
          {email.subject}
          <Badge variant="secondary">{email.status}</Badge>
        </dd>
        <dt className="text-muted-foreground">From</dt>
        <dd>{email.from}</dd>
        <dt className="text-muted-foreground">To</dt>
        <dd>{email.to}</dd>
        {email.replyTo ? (
          <>
            <dt className="text-muted-foreground">Reply to</dt>
            <dd>{email.replyTo}</dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">Sent</dt>
        <dd>{formatDateTime(email._creationTime, timeZone)}</dd>
      </dl>
      <iframe
        title={email.subject}
        sandbox="allow-popups allow-popups-to-escape-sandbox"
        srcDoc={PREVIEW_BASE + email.html}
        className="min-h-0 flex-1 bg-white"
      />
    </article>
  );
}

function MailboxSkeleton() {
  return (
    <div className="grid flex-1 grid-cols-[minmax(16rem,22rem)_1fr]">
      <div className="flex flex-col gap-3 border-r p-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-12" />
        ))}
      </div>
      <div className="p-6">
        <Skeleton className="h-full" />
      </div>
    </div>
  );
}
