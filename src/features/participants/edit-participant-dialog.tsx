import { useEffect, useRef, useState } from "react";
import { useSelector } from "@tanstack/react-form";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useAppFormContext } from "@/components/forms/form";
import { FormDialog } from "@/components/form-dialog";
import { Stack } from "@/components/layout";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Fieldset, FieldsetLegend } from "@/components/ui/fieldset";
import { ParticipantAnswerField } from "@/features/participants/participant-answer-field";
import { participantSchema } from "@/features/participants/participant-form";
import type { ParticipantFormValues } from "@/features/participants/participant-form";
import type { ParticipantField, Registration } from "@/features/participants/participant-types";
import {
  checkInSessionLabel,
  diffSessionCheckIns,
  isCheckInSessionDeleting,
  isTicketCheckedInForSession,
} from "@/shared/check-in-sessions";
import type { CheckInSession } from "@/shared/check-in-sessions";
import { sameAnswer } from "@/shared/participant-answers";
import type {
  AnyParticipantAnswer,
  ParticipantAnswerInput,
  ParticipantAnswerValue,
} from "@/shared/participant-answers";
import { casesHandled } from "@/shared/defects";
import { isPhoneAnswer, phoneInputFromStored } from "@/shared/phone";
import type { RegistrationDetails } from "@/shared/registrations";
import { formatAnswer } from "@/shared/template-variables";
import { parseValidated } from "@/lib/schema-validator";

function initialAnswer(value: ParticipantAnswerValue): ParticipantAnswerInput {
  return isPhoneAnswer(value) ? phoneInputFromStored(value) : value;
}

function initialAnswers(reg: Registration, fields: ParticipantField[]) {
  // SAFETY: fieldValues values are already ParticipantAnswerValue by the Convex validator; Object.fromEntries erases that.
  return Object.fromEntries(
    fields.map((field) => [field._id, initialAnswer(reg.fieldValues[field._id]?.value ?? null)]),
  ) as Record<string, ParticipantAnswerInput>;
}

function initialSessionCheckIns(reg: Registration, sessions: readonly CheckInSession[]) {
  return Object.fromEntries(
    sessions.map((session) => [
      session.id,
      isTicketCheckedInForSession(reg.ticket?.checkIns, session.id),
    ]),
  );
}

function defaultValues(
  reg: Registration,
  fields: ParticipantField[],
  sessions: readonly CheckInSession[],
): ParticipantFormValues {
  return {
    attendeeName: reg.attendeeName,
    attendeeEmail: reg.attendeeEmail,
    sessionCheckIns: initialSessionCheckIns(reg, sessions),
    answers: initialAnswers(reg, fields),
  };
}

function storedAnswers(reg: Registration, fields: ParticipantField[]) {
  return Object.fromEntries(
    fields.map((field) => [field._id, reg.fieldValues[field._id]?.value ?? null]),
  );
}

/** The Name, Email and answers as the dialog opened, before this organiser edited them. */
type OpenedDetails = {
  attendeeName: string;
  attendeeEmail: string;
  answers: Record<string, ParticipantAnswerValue>;
};

/** The parts of a draft that a save compares with what it replaces. */
type DraftDetails = Pick<ParticipantFormValues, "attendeeName" | "attendeeEmail" | "answers">;

/** Whether two names would be stored alike, trimmed as `personNameSchema` trims them. */
function sameName(a: string, b: string): boolean {
  return a.trim() === b.trim();
}

/** Whether two emails would be stored alike, trimmed and lowercased as `personEmailSchema` normalises them. */
function sameEmail(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Whether a draft value someone else also changed meanwhile would still replace theirs: this organiser changed it and it differs from what is stored. */
function clashes<T>(same: (a: T, b: T) => boolean, draft: T, opened: T, stored: T | undefined) {
  return stored !== undefined && !same(draft, opened) && !same(draft, stored);
}

/** Whether the Name in `draft` would replace a Name someone else saved meanwhile. */
function nameClashes(draft: DraftDetails, opened: OpenedDetails, changed: RegistrationDetails) {
  return clashes(sameName, draft.attendeeName, opened.attendeeName, changed.attendeeName);
}

/** Whether the Email in `draft` would replace an Email someone else saved meanwhile. */
function emailClashes(draft: DraftDetails, opened: OpenedDetails, changed: RegistrationDetails) {
  return clashes(sameEmail, draft.attendeeEmail, opened.attendeeEmail, changed.attendeeEmail);
}

/** Whether the answer to `fieldId` in `draft` would replace an answer someone else saved meanwhile. */
function answerClashes(
  fieldId: string,
  draft: DraftDetails,
  opened: OpenedDetails,
  changed: RegistrationDetails,
) {
  return clashes<AnyParticipantAnswer>(
    sameAnswer,
    draft.answers[fieldId],
    opened.answers[fieldId],
    changed.answers?.[fieldId],
  );
}

/** Whether saving `draft` would replace anything someone else saved meanwhile. */
function anyClashes(
  draft: DraftDetails,
  opened: OpenedDetails,
  changed: RegistrationDetails,
  fields: ParticipantField[],
): boolean {
  return (
    nameClashes(draft, opened, changed) ||
    emailClashes(draft, opened, changed) ||
    fields.some(({ _id }) => answerClashes(_id, draft, opened, changed))
  );
}

/** What `draft` changes from the values the dialog opened with, so a save sends only those. */
function draftChanges(draft: DraftDetails, opened: OpenedDetails, fields: ParticipantField[]) {
  return {
    nameChanged: !sameName(draft.attendeeName, opened.attendeeName),
    emailChanged: !sameEmail(draft.attendeeEmail, opened.attendeeEmail),
    changedFields: fields.filter(({ _id }) => !sameAnswer(draft.answers[_id], opened.answers[_id])),
  };
}

/** Placeholder defaults for reading the dialog's form from context; the dialog supplies the real ones. */
const EMPTY_VALUES = {
  attendeeName: "",
  attendeeEmail: "",
  sessionCheckIns: {},
  answers: {},
} satisfies ParticipantFormValues;

/** Callout beneath a field showing the value someone else saved there while this organiser was editing, with a button to use it that is off while a save is in flight. */
function ChangedMeanwhileCallout({
  label,
  value,
  onUse,
}: {
  label: string;
  value: string;
  onUse: () => void;
}) {
  const form = useAppFormContext({ defaultValues: EMPTY_VALUES });

  const cleared = value === "";

  return (
    <Alert variant="warning">
      <AlertTitle>
        {cleared
          ? "Someone cleared this while you were editing."
          : "Someone changed this while you were editing:"}
      </AlertTitle>
      {cleared ? null : (
        <AlertDescription>
          <p className="max-h-24 select-text overflow-y-auto whitespace-pre-wrap break-words text-foreground">
            {value}
          </p>
        </AlertDescription>
      )}
      <AlertAction>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button
              type="button"
              variant="outline"
              size="xs"
              aria-label={cleared ? `Leave ${label} blank` : `Use their value for ${label}`}
              disabled={isSubmitting}
              onClick={onUse}
              data-use-changed-value=""
            >
              {cleared ? "Leave blank" : "Use theirs"}
            </Button>
          )}
        </form.Subscribe>
      </AlertAction>
    </Alert>
  );
}

function EditParticipantFields({
  reg,
  fields,
  sessions,
  initialCheckIns,
  opened,
  changedMeanwhile,
  clashCount,
  onChangedMeanwhile,
}: {
  reg: Registration;
  fields: ParticipantField[];
  sessions: readonly CheckInSession[];
  initialCheckIns: Readonly<Record<string, boolean>>;
  opened: OpenedDetails;
  changedMeanwhile: RegistrationDetails;
  /** How many saves have clashed; each new one brings the first callout into view once the save settles. */
  clashCount: number;
  onChangedMeanwhile: (changed: RegistrationDetails) => void;
}) {
  const form = useAppFormContext({ defaultValues: EMPTY_VALUES });
  const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);
  const container = useRef<HTMLDivElement>(null);
  const focusedClash = useRef(0);

  useEffect(() => {
    // oxlint-disable-next-line react-you-might-not-need-an-effect/no-event-handler -- the clashing save's handler returns before the form stops submitting and re-enables "Use this value", so focus waits for that render.
    if (isSubmitting || clashCount === focusedClash.current) return;

    focusedClash.current = clashCount;

    const use = container.current?.querySelector<HTMLButtonElement>("[data-use-changed-value]");

    use?.closest('[role="alert"]')?.scrollIntoView({ block: "nearest" });
    use?.focus({ preventScroll: true });
  }, [clashCount, isSubmitting]);

  const restricted = Boolean(reg.ticket?.restriction);
  const soleSession = sessions.length === 1 ? sessions[0] : undefined;

  const { attendeeName: changedName, attendeeEmail: changedEmail, answers } = changedMeanwhile;

  return (
    <div ref={container} className="contents">
      <Stack gap={2}>
        <form.AppField name="attendeeName">
          {(field) => (
            <field.TextField id={`participant-${reg._id}-name`} label="Name" required autoFocus />
          )}
        </form.AppField>
        {changedName === undefined ? null : (
          <form.Subscribe selector={(state) => nameClashes(state.values, opened, changedMeanwhile)}>
            {(clashing) =>
              clashing ? (
                <ChangedMeanwhileCallout
                  label="Name"
                  value={changedName}
                  onUse={() => {
                    form.setFieldValue("attendeeName", changedName);
                    onChangedMeanwhile({ ...changedMeanwhile, attendeeName: undefined });
                  }}
                />
              ) : null
            }
          </form.Subscribe>
        )}
      </Stack>
      <Stack gap={2}>
        <form.AppField name="attendeeEmail">
          {(field) => (
            <field.TextField
              id={`participant-${reg._id}-email`}
              label="Email"
              type="email"
              required
            />
          )}
        </form.AppField>
        {changedEmail === undefined ? null : (
          <form.Subscribe
            selector={(state) => emailClashes(state.values, opened, changedMeanwhile)}
          >
            {(clashing) =>
              clashing ? (
                <ChangedMeanwhileCallout
                  label="Email"
                  value={changedEmail}
                  onUse={() => {
                    form.setFieldValue("attendeeEmail", changedEmail);
                    onChangedMeanwhile({ ...changedMeanwhile, attendeeEmail: undefined });
                  }}
                />
              ) : null
            }
          </form.Subscribe>
        )}
      </Stack>
      {soleSession ? (
        <form.AppField name={`sessionCheckIns.${soleSession.id}`}>
          {(field) => (
            <field.CheckboxField
              id={`participant-${reg._id}-checked-in`}
              label="Checked in"
              disabled={restricted || isCheckInSessionDeleting(soleSession)}
            />
          )}
        </form.AppField>
      ) : (
        <Fieldset>
          <Stack gap={2}>
            <FieldsetLegend className="text-sm font-medium">Check-in sessions</FieldsetLegend>
            {sessions.map((session) => {
              const fieldName: `sessionCheckIns.${string}` = `sessionCheckIns.${session.id}`;
              const isNewSession = !Object.hasOwn(initialCheckIns, session.id);

              return (
                <form.AppField
                  key={session.id}
                  name={fieldName}
                  defaultValue={isNewSession ? false : undefined}
                >
                  {(field) => (
                    <field.CheckboxField
                      id={`participant-${reg._id}-session-${session.id}`}
                      label={checkInSessionLabel(session)}
                      disabled={restricted || isCheckInSessionDeleting(session)}
                    />
                  )}
                </form.AppField>
              );
            })}
          </Stack>
        </Fieldset>
      )}
      {fields.map((participantField) => {
        const { _id, label, options } = participantField;
        const changed = answers?.[_id];

        return (
          <Stack key={_id} gap={2}>
            <ParticipantAnswerField regId={reg._id} participantField={participantField} />
            {changed === undefined ? null : (
              <form.Subscribe
                selector={(state) => answerClashes(_id, state.values, opened, changedMeanwhile)}
              >
                {(clashing) =>
                  clashing ? (
                    <ChangedMeanwhileCallout
                      label={label}
                      value={formatAnswer(changed, options)}
                      onUse={() => {
                        // SAFETY: the path is built from the answer field id and matches the form's answer path, as in ParticipantAnswerField.
                        form.setFieldValue(
                          `answers.${_id}` as `answers.${string}`,
                          initialAnswer(changed),
                        );
                        onChangedMeanwhile({
                          ...changedMeanwhile,
                          answers: Object.fromEntries(
                            Object.entries(answers ?? {}).filter(([fieldId]) => fieldId !== _id),
                          ),
                        });
                      }}
                    />
                  ) : null
                }
              </form.Subscribe>
            )}
          </Stack>
        );
      })}
    </div>
  );
}

/** Edit a Registration's details, Participant Field answers, and per-session Check-in status. Saves only what this person changed, and shows beside its field anything another person changed while the dialog was open that the draft would still replace, bringing the first into view, so saving again replaces it only on purpose. Its caller unmounts it on close, which clears what it shows. */
export function EditParticipantDialog({
  reg,
  fields,
  sessions,
  open,
  onOpenChange,
}: {
  reg: Registration;
  fields: ParticipantField[];
  sessions: readonly CheckInSession[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const update = useMutation(api.registrations.update);

  const schema = participantSchema(
    fields,
    Object.fromEntries(fields.map((field) => [field._id, reg.fieldValues[field._id]?.value])),
  );

  const [mountedDefaults] = useState<ParticipantFormValues>(() =>
    defaultValues(reg, fields, sessions),
  );

  const [opened] = useState<OpenedDetails>(() => ({
    attendeeName: reg.attendeeName,
    attendeeEmail: reg.attendeeEmail,
    answers: storedAnswers(reg, fields),
  }));

  const [shown, setShown] = useState(opened);
  const [changedMeanwhile, setChangedMeanwhile] = useState<RegistrationDetails>({});
  const [clashCount, setClashCount] = useState(0);

  return (
    <FormDialog<ParticipantFormValues>
      open={open}
      onOpenChange={onOpenChange}
      title="Edit participant"
      submitLabel={(values) =>
        anyClashes(values, opened, changedMeanwhile, fields) ? "Save anyway" : "Save changes"
      }
      errorLabel="Could not update participant"
      requireDirty
      defaultValues={mountedDefaults}
      validators={{ onSubmit: schema }}
      revalidateOnChange
      onSubmit={async ({ value }) => {
        const parsed = parseValidated(schema, value);

        const sessionUpdates = diffSessionCheckIns(
          sessions,
          mountedDefaults.sessionCheckIns,
          parsed.sessionCheckIns,
        );

        const { nameChanged, emailChanged, changedFields } = draftChanges(parsed, opened, fields);

        const answersFrom = <T,>(answers: Record<string, T>) =>
          Object.fromEntries(changedFields.map(({ _id }) => [_id, answers[_id] ?? null]));

        const saved = await update({
          registrationId: reg._id,
          attendeeName: nameChanged ? parsed.attendeeName : undefined,
          attendeeEmail: emailChanged ? parsed.attendeeEmail : undefined,
          answers: answersFrom(parsed.answers),
          replacing: {
            attendeeName: nameChanged ? shown.attendeeName : undefined,
            attendeeEmail: emailChanged ? shown.attendeeEmail : undefined,
            answers: answersFrom(shown.answers),
          },
          sessionCheckIns: sessionUpdates,
        });

        switch (saved.kind) {
          case "saved":
            return;
          case "changedMeanwhile": {
            const { answers, ...details } = saved.stored;

            setShown({ ...shown, ...details, answers: { ...shown.answers, ...answers } });
            setChangedMeanwhile(saved.stored);
            setClashCount((count) => count + 1);

            return { ok: false };
          }

          default:
            return casesHandled(saved);
        }
      }}
    >
      <EditParticipantFields
        reg={reg}
        fields={fields}
        sessions={sessions}
        initialCheckIns={mountedDefaults.sessionCheckIns}
        opened={opened}
        changedMeanwhile={changedMeanwhile}
        clashCount={clashCount}
        onChangedMeanwhile={setChangedMeanwhile}
      />
    </FormDialog>
  );
}
