import { Text } from "@/components/text";
import { useState } from "react";
import { notFound } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { InboxIcon, PaperclipIcon, Trash2Icon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Brand } from "@/components/brand";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { downloadBlob } from "@/lib/download";
import { formatDateTime } from "@/lib/format";
import { useOrgTimeZone } from "@/hooks/use-org-time-zone";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/empty-state";

type MailboxEmail = NonNullable<FunctionReturnType<typeof api.dev.outbox.list>>[number];

const mailboxStatusLabels: Record<MailboxEmail["status"], string> = {
  queued: "Queued",
  sent: "Sent",
  delivered: "Delivered",
  bounced: "Bounced",
  complained: "Marked as spam",
};

/**
 * Local development mailbox page listing captured emails, previewing their HTML, and allowing the
 * mailbox to be cleared or permanent bounces and spam complaints to be simulated.
 */
export function DevMailboxPage() {
  const { data: emails } = useQuery(convexQuery(api.dev.outbox.list));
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
        <Text as="span">{emails ? `${emails.length} captured` : null}</Text>
        <ClearMailboxButton disabled={!emails || emails.length === 0} />
      </header>
      {isLoading ? <MailboxSkeleton /> : null}
      {emails?.length === 0 ? (
        <EmptyState
          icon={InboxIcon}
          title="No email yet"
          description="Email the app sends from this local backend shows up here instead of going out."
          className="flex-1 justify-center"
        />
      ) : null}
      {emails && emails.length > 0 ? (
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
      ) : null}
    </div>
  );
}

function ClearMailboxButton({ disabled }: { disabled: boolean }) {
  const clear = useMutation(api.dev.outbox.clear);
  const [isClearing, setIsClearing] = useState(false);

  async function handleClear() {
    setIsClearing(true);

    try {
      await clear();
    } catch (cause) {
      toastError(cause, "Could not clear the mailbox");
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
      <Trash2Icon data-icon="inline-start" />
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
    <Button
      variant="ghost"
      onClick={onSelect}
      aria-current={isSelected}
      className={cn(
        "h-auto w-full flex-col items-stretch gap-1 rounded-none border-0 border-b px-4 py-3 text-left font-normal whitespace-normal before:rounded-none",
        isSelected && "bg-accent",
      )}
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="truncate text-sm font-medium">{email.to}</span>
        <Text variant="caption" as="span" className="shrink-0">
          {formatDateTime(email._creationTime, timeZone)}
        </Text>
      </span>
      <Text as="span" className="truncate">
        {email.subject}
      </Text>
    </Button>
  );
}

const PREVIEW_BASE = '<base target="_blank">';

function EmailPreview({ id, timeZone }: { id: Id<"devOutbox">; timeZone: string }) {
  const { data: email } = useQuery(convexQuery(api.dev.outbox.get, { id }));

  if (email === undefined) {
    return (
      <div className="p-6">
        <Skeleton className="h-full w-full" />
      </div>
    );
  }

  if (email === null) {
    return (
      <EmptyState
        icon={InboxIcon}
        title="Email not found"
        description="It may have been cleared from the mailbox since the list loaded."
        className="flex-1 justify-center"
      />
    );
  }

  return (
    <article className="flex min-h-0 flex-col">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-b px-6 py-4 text-sm">
        <dt className="text-muted-foreground">Subject</dt>
        <dd className="flex items-center gap-2 font-medium">
          {email.subject}
          <Badge variant="secondary">{mailboxStatusLabels[email.status]}</Badge>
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
        {email.attachments?.length ? (
          <>
            <dt className="text-muted-foreground">Attachments</dt>
            <dd className="flex flex-wrap gap-2">
              {email.attachments.map((attachment) => (
                <Button
                  key={attachment.filename}
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    downloadBlob(
                      new Blob([attachment.text], { type: attachment.contentType }),
                      attachment.filename,
                    )
                  }
                >
                  <PaperclipIcon aria-hidden />
                  {attachment.filename}
                </Button>
              ))}
            </dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">Sent</dt>
        <dd>{formatDateTime(email._creationTime, timeZone)}</dd>
        <dt className="text-muted-foreground">Simulate</dt>
        <dd className="flex gap-2">
          <SimulateProblemButton id={email._id} type="email.bounced" label="Permanent bounce" />
          <SimulateProblemButton id={email._id} type="email.complained" label="Spam complaint" />
        </dd>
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

function SimulateProblemButton({
  id,
  type,
  label,
}: {
  id: Id<"devOutbox">;
  type: "email.bounced" | "email.complained";
  label: string;
}) {
  const simulate = useMutation(api.dev.outbox.simulateProblem);
  const [isSimulating, setIsSimulating] = useState(false);

  async function handleSimulate() {
    setIsSimulating(true);

    try {
      await simulate({ outboxId: id, type });
    } catch (cause) {
      toastError(cause, "Could not simulate the event");
    } finally {
      setIsSimulating(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      disabled={isSimulating}
      onClick={handleSimulate}
    >
      {label}
    </Button>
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
