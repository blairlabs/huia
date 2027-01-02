import { useState } from "react";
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
import type { ParticipantAnswerInput, ParticipantAnswerValue } from "@/shared/participant-answers";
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

/** Whether any value someone else changed meanwhile is still shown beside its field. */
function hasChangedMeanwhile(changed: RegistrationDetails, fields: ParticipantField[]): boolean {
  return (
    changed.attendeeName !== undefined ||
    changed.attendeeEmail !== undefined ||
    fields.some(({ _id }) => changed.answers?.[_id] !== undefined)
  );
}

/** Callout beneath a field showing the value someone else saved there while this organiser was editing, with a button to use it. */
function ChangedMeanwhileCallout({
  label,
  value,
  onUse,
}: {
  label: string;
  value: string;
  onUse: () => void;
}) {
  return (
    <Alert variant="warning">
      <AlertTitle>
        {value === "" ? "Cleared while you were editing." : "Changed while you were editing:"}
      </AlertTitle>
      {value === "" ? null : (
        <AlertDescription className="min-w-0">
          <p className="max-h-24 select-text overflow-y-auto whitespace-pre-wrap break-words text-foreground">
            {value}
          </p>
        </AlertDescription>
      )}
      <AlertAction>
        <Button
          type="button"
          variant="outline"
          size="xs"
          aria-label={`Use this value for ${label}`}
          onClick={onUse}
        >
          Use this value
        </Button>
      </AlertAction>
    </Alert>
  );
}

function EditParticipantFields({
  reg,
  fields,
  sessions,
  initialCheckIns,
  changedMeanwhile,
  onChangedMeanwhile,
}: {
  reg: Registration;
  fields: ParticipantField[];
  sessions: readonly CheckInSession[];
  initialCheckIns: Readonly<Record<string, boolean>>;
  changedMeanwhile: RegistrationDetails;
  onChangedMeanwhile: (changed: RegistrationDetails) => void;
}) {
  const form = useAppFormContext({
    defaultValues: {
      attendeeName: "",
      attendeeEmail: "",
      sessionCheckIns: {},
      answers: {},
    } satisfies ParticipantFormValues,
  });

  const restricted = Boolean(reg.ticket?.restriction);
  const soleSession = sessions.length === 1 ? sessions[0] : undefined;

  const { attendeeName: changedName, attendeeEmail: changedEmail, answers } = changedMeanwhile;

  return (
    <>
      <Stack gap={2}>
        <form.AppField name="attendeeName">
          {(field) => (
            <field.TextField id={`participant-${reg._id}-name`} label="Name" required autoFocus />
          )}
        </form.AppField>
        {changedName === undefined ? null : (
          <ChangedMeanwhileCallout
            label="Name"
            value={changedName}
            onUse={() => {
              form.setFieldValue("attendeeName", changedName);
              onChangedMeanwhile({ ...changedMeanwhile, attendeeName: undefined });
            }}
          />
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
          <ChangedMeanwhileCallout
            label="Email"
            value={changedEmail}
            onUse={() => {
              form.setFieldValue("attendeeEmail", changedEmail);
              onChangedMeanwhile({ ...changedMeanwhile, attendeeEmail: undefined });
            }}
          />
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
            )}
          </Stack>
        );
      })}
    </>
  );
}

/** Edit a Registration's details, Participant Field answers, and per-session Check-in status. Saves only what this person changed, and shows beside its field anything another person changed while the dialog was open, so saving again replaces it only on purpose. */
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

  const [opened] = useState(() => ({
    attendeeName: reg.attendeeName,
    attendeeEmail: reg.attendeeEmail,
    answers: storedAnswers(reg, fields),
  }));

  const [shown, setShown] = useState(opened);
  const [changedMeanwhile, setChangedMeanwhile] = useState<RegistrationDetails>({});

  return (
    <FormDialog<ParticipantFormValues>
      open={open}
      onOpenChange={(next) => {
        if (!next) setChangedMeanwhile({});
        onOpenChange(next);
      }}
      title="Edit participant"
      submitLabel={hasChangedMeanwhile(changedMeanwhile, fields) ? "Save anyway" : "Save changes"}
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

        const nameChanged = parsed.attendeeName !== opened.attendeeName;
        const emailChanged = parsed.attendeeEmail !== opened.attendeeEmail;

        const changedFields = fields.filter(
          ({ _id }) => !sameAnswer(parsed.answers[_id], opened.answers[_id]),
        );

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
        changedMeanwhile={changedMeanwhile}
        onChangedMeanwhile={setChangedMeanwhile}
      />
    </FormDialog>
  );
}
