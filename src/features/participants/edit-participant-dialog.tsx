import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useAppFormContext } from "@/components/forms/form";
import { FormDialog } from "@/components/form-dialog";
import { Stack } from "@/components/layout";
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
import type { ParticipantAnswerInput, ParticipantAnswerValue } from "@/shared/participant-answers";
import { isPhoneAnswer, phoneInputFromStored } from "@/shared/phone";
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

function EditParticipantFields({
  reg,
  fields,
  sessions,
  initialCheckIns,
}: {
  reg: Registration;
  fields: ParticipantField[];
  sessions: readonly CheckInSession[];
  initialCheckIns: Readonly<Record<string, boolean>>;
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

  return (
    <>
      <form.AppField name="attendeeName">
        {(field) => (
          <field.TextField id={`participant-${reg._id}-name`} label="Name" required autoFocus />
        )}
      </form.AppField>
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
      {fields.map((participantField) => (
        <ParticipantAnswerField
          key={participantField._id}
          regId={reg._id}
          participantField={participantField}
        />
      ))}
    </>
  );
}

/** Edit a Registration's details, Participant Field answers, and per-session Check-in status; Check-in changes are diffed against the mount-time snapshot. */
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

  return (
    <FormDialog<ParticipantFormValues>
      open={open}
      onOpenChange={onOpenChange}
      title="Edit participant"
      submitLabel="Save changes"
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

        await update({
          registrationId: reg._id,
          attendeeName: parsed.attendeeName,
          attendeeEmail: parsed.attendeeEmail,
          answers: parsed.answers,
          sessionCheckIns: sessionUpdates,
        });
      }}
    >
      <EditParticipantFields
        reg={reg}
        fields={fields}
        sessions={sessions}
        initialCheckIns={mountedDefaults.sessionCheckIns}
      />
    </FormDialog>
  );
}
