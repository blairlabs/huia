import { useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { useMutation } from "convex/react";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { BadgeCheckIcon, PlusIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { useAppFormContext } from "@/components/forms/form";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { SettingsPage, SettingsSection } from "@/components/settings/settings-layout";
import {
  DeleteRowButton,
  EditRowButton,
  SortableList,
  SortableListRow,
} from "@/components/sortable-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActiveSessionControl } from "@/features/check-in/active-session-select";
import type { EventDoc } from "@/lib/convex-queries";
import { toast, toastError } from "@/lib/toast";
import {
  CHECK_IN_SESSION_LIMIT_MESSAGE,
  checkInSessionNameSchema,
  getActiveCheckInSession,
  hasDuplicateCheckInSessionName,
  isCheckInSessionDeleting,
  isMultiSessionEvent,
  liveCheckInSessions,
  nextDefaultCheckInSessionName,
} from "@/shared/check-in-sessions";
import type { CheckInSession } from "@/shared/check-in-sessions";
import { MAX_CHECK_IN_SESSIONS } from "@/shared/limits";
import { parseValidated } from "@/lib/schema-validator";

type SessionFormValues = { name: string };

function sessionFormSchema(sessions: readonly CheckInSession[], excludeSessionId?: string) {
  return z
    .object({
      name: checkInSessionNameSchema,
    })
    .superRefine((value, ctx) => {
      if (hasDuplicateCheckInSessionName(sessions, value.name, excludeSessionId)) {
        ctx.addIssue({
          code: "custom",
          path: ["name"],
          message: "A check-in session with this name already exists. Choose another name.",
        });
      }
    });
}

function SessionNameField({ id, placeholder }: { id: string; placeholder: string }) {
  const form = useAppFormContext({ defaultValues: { name: "" } satisfies SessionFormValues });

  return (
    <form.AppField name="name">
      {(field) => (
        <field.TextField
          id={id}
          label="Session name"
          placeholder={placeholder}
          required
          autoFocus
        />
      )}
    </form.AppField>
  );
}

function SessionFormDialog({
  trigger,
  title,
  description,
  submitLabel,
  pendingLabel,
  errorLabel,
  requireDirty,
  sessions,
  excludeSessionId,
  defaultName,
  placeholder,
  id,
  onSubmit,
}: {
  trigger: ReactElement;
  title: string;
  description?: string;
  submitLabel: string;
  pendingLabel: string;
  errorLabel: string;
  requireDirty?: boolean;
  sessions: readonly CheckInSession[];
  excludeSessionId?: string;
  defaultName: () => string;
  placeholder: string;
  id: string;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const schema = sessionFormSchema(sessions, excludeSessionId);

  return (
    <FormDialog<SessionFormValues>
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      title={title}
      submitLabel={submitLabel}
      pendingLabel={pendingLabel}
      errorLabel={errorLabel}
      requireDirty={requireDirty}
      requireNonEmpty={["name"]}
      defaultValues={{ name: defaultName() }}
      getDefaultValues={() => ({ name: defaultName() })}
      validators={{ onSubmit: schema }}
      onSubmit={async ({ value }) => {
        const parsed = parseValidated(schema, value);
        await onSubmit(parsed.name);
      }}
    >
      <Stack gap={3}>
        {description ? <Text variant="muted">{description}</Text> : null}
        <SessionNameField id={id} placeholder={placeholder} />
      </Stack>
    </FormDialog>
  );
}

function AddCheckInSessionDialog({
  event,
  disabled,
  label = "Add session",
}: {
  event: EventDoc;
  disabled?: boolean;
  label?: string;
}) {
  const createSession = useMutation(api.events.checkInSessions.create);
  const isSingle = !isMultiSessionEvent(event);
  const firstSessionName = getActiveCheckInSession(event).name;

  return (
    <SessionFormDialog
      trigger={
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          title={disabled ? CHECK_IN_SESSION_LIMIT_MESSAGE : undefined}
        >
          <PlusIcon />
          {label}
        </Button>
      }
      title="Add check-in session"
      description={
        isSingle
          ? `Existing check-ins stay on ${firstSessionName}, which starts as the active session.`
          : undefined
      }
      submitLabel="Add session"
      pendingLabel="Adding…"
      errorLabel="Could not add check-in session. Try again."
      sessions={event.checkInSessions}
      defaultName={() => nextDefaultCheckInSessionName(event.checkInSessions)}
      placeholder="Day 2"
      id="add-check-in-session-name"
      onSubmit={async (name) => {
        await createSession({ eventId: event._id, name });
        toast.success(`Added ${name}`);
      }}
    />
  );
}

function RenameCheckInSessionDialog({
  event,
  session,
  disabled,
}: {
  event: EventDoc;
  session: CheckInSession;
  disabled?: boolean;
}) {
  const renameSession = useMutation(api.events.checkInSessions.rename);

  return (
    <SessionFormDialog
      trigger={<EditRowButton label="Rename session" disabled={disabled} />}
      title="Rename check-in session"
      submitLabel="Save changes"
      pendingLabel="Saving…"
      errorLabel="Could not rename check-in session. Try again."
      requireDirty
      sessions={event.checkInSessions}
      excludeSessionId={session.id}
      defaultName={() => session.name}
      placeholder="Morning"
      id={`rename-check-in-session-${session.id}`}
      onSubmit={async (name) => {
        await renameSession({ eventId: event._id, sessionId: session.id, name });
        toast.success("Session renamed");
      }}
    />
  );
}

function DeleteCheckInSessionButton({
  event,
  session,
  checkedInCount,
}: {
  event: EventDoc;
  session: CheckInSession;
  checkedInCount: number | undefined;
}) {
  const removeSession = useMutation(api.events.checkInSessions.remove);
  const [deleting, setDeleting] = useState(false);
  const [confirmCount, setConfirmCount] = useState<number | null>(null);

  const liveSessions = liveCheckInSessions(event.checkInSessions);
  const sessionDeleting = isCheckInSessionDeleting(session);
  const remainingLive = liveSessions.filter((entry) => entry.id !== session.id);
  const disabled = sessionDeleting || liveSessions.length <= 1 || checkedInCount === undefined;
  const willReturnToSingle = remainingLive.length === 1;
  const isActive = event.activeCheckInSessionId === session.id;
  const nextActive = remainingLive[0];

  async function handleImmediateDelete() {
    setDeleting(true);

    try {
      await removeSession({
        eventId: event._id,
        sessionId: session.id,
        expectedCheckedInCount: 0,
      });
      toast.success(`Deleted ${session.name}`);
    } catch (cause) {
      toastError(cause, "Could not delete check-in session. Try again.");
    } finally {
      setDeleting(false);
    }
  }

  const displayedCount = confirmCount ?? checkedInCount ?? 0;
  const checkInWord = displayedCount === 1 ? "check-in" : "check-ins";

  return (
    <>
      <DeleteRowButton
        label="Delete session"
        disabled={disabled || deleting}
        onClick={() => {
          if (checkedInCount === 0) void handleImmediateDelete();
          else if (checkedInCount !== undefined) setConfirmCount(checkedInCount);
        }}
      />
      <ActionConfirmationDialog
        open={confirmCount !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmCount(null);
        }}
        title={`Delete ${session.name}?`}
        description={
          <>
            This will permanently remove {displayedCount} recorded {checkInWord} for {session.name}.
            This cannot be undone.
            {isActive && nextActive ? ` Active check-in will switch to ${nextActive.name}.` : null}
            {willReturnToSingle ? " The event will return to single check-in mode." : null}
          </>
        }
        confirmLabel="Delete session"
        pendingLabel="Deleting…"
        confirmVariant="destructive"
        errorLabel="Could not delete check-in session. Try again."
        onConfirm={async () => {
          const expectedCheckedInCount = confirmCount ?? checkedInCount ?? 0;

          try {
            await removeSession({
              eventId: event._id,
              sessionId: session.id,
              expectedCheckedInCount,
            });
            toast.success(`Deleted ${session.name}`);
          } catch (cause) {
            setConfirmCount(null);
            throw cause;
          }
        }}
      />
    </>
  );
}

function SessionRow({
  session,
  checkedInCount,
  isActive,
  handle,
  actions,
}: {
  session: CheckInSession;
  checkedInCount: number | undefined;
  isActive: boolean;
  handle?: ReactNode;
  actions: ReactNode;
}) {
  const deleting = isCheckInSessionDeleting(session);

  return (
    <SortableListRow
      handle={handle}
      actions={
        <>
          <Text
            variant="caption"
            as="span"
            className="mr-2 inline-block min-w-20 text-right tabular-nums"
          >
            {checkedInCount === undefined ? "…" : `${checkedInCount} checked in`}
          </Text>
          {actions}
        </>
      }
    >
      <span className="truncate text-sm font-medium">{session.name}</span>
      {deleting ? <Badge variant="warning">Deleting…</Badge> : null}
      {!deleting && isActive ? <Badge variant="success">Active</Badge> : null}
    </SortableListRow>
  );
}

/** Event settings page for Check-in sessions: adding the first extra session enables multi-session Check-in, and the page handles renaming, reordering, deletion, and active-session selection. */
export function EventCheckInSettings({ event }: { event: EventDoc }) {
  const reorder = useMutation(api.events.checkInSessions.reorder);
  const multiSession = isMultiSessionEvent(event);

  const { data: counts } = useQuery(
    convexQuery(api.events.queries.checkInCounts, multiSession ? { eventId: event._id } : "skip"),
  );

  const sessionCount = (sessionId: string) =>
    counts ? (counts.sessionCheckedInCounts[sessionId] ?? 0) : undefined;

  const activeSession = getActiveCheckInSession(event);
  const anyDeleting = event.checkInSessions.some(isCheckInSessionDeleting);

  return (
    <SettingsPage
      title="Check-in sessions"
      description="Control whether participants check in once or across multiple sessions."
      autoSave={false}
    >
      {multiSession ? (
        <SettingsSection
          title="Sessions"
          action={
            <Row gap={2} className="flex-wrap justify-end">
              <ActiveSessionControl
                id={`active-session-${event._id}`}
                eventId={event._id}
                sessions={event.checkInSessions}
                activeSession={activeSession}
                canSwitch
                successMessage={(name) => `Active session set to ${name}`}
              />
              <AddCheckInSessionDialog
                event={event}
                disabled={event.checkInSessions.length >= MAX_CHECK_IN_SESSIONS}
              />
            </Row>
          }
        >
          <SortableList
            items={event.checkInSessions}
            getId={(session) => session.id}
            getLabel={(session) => session.name}
            onReorder={async (sessionIds) => {
              if (anyDeleting) return;
              await reorder({ eventId: event._id, sessionIds });
            }}
            errorLabel="Could not reorder check-in sessions. Try again."
            renderItem={(session, handle) => (
              <SessionRow
                session={session}
                checkedInCount={sessionCount(session.id)}
                isActive={session.id === activeSession.id}
                handle={anyDeleting ? undefined : handle}
                actions={
                  <>
                    <RenameCheckInSessionDialog
                      event={event}
                      session={session}
                      disabled={isCheckInSessionDeleting(session)}
                    />
                    <DeleteCheckInSessionButton
                      event={event}
                      session={session}
                      checkedInCount={sessionCount(session.id)}
                    />
                  </>
                }
              />
            )}
            renderOverlay={(session, handle) => (
              <SessionRow
                session={session}
                checkedInCount={sessionCount(session.id)}
                isActive={session.id === activeSession.id}
                handle={handle}
                actions={
                  <>
                    <EditRowButton label="Rename session" />
                    <DeleteRowButton label="Delete session" />
                  </>
                }
              />
            )}
          />
        </SettingsSection>
      ) : (
        <SettingsSection title="Check-in sessions">
          <EmptyState
            bordered
            icon={BadgeCheckIcon}
            title="Single check-in mode"
            action={<AddCheckInSessionDialog event={event} />}
          />
        </SettingsSection>
      )}
    </SettingsPage>
  );
}
