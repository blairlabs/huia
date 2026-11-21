import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useAppFormContext } from "@/components/forms/form";
import { FormDialog } from "@/components/form-dialog";
import { ParticipantAnswerField } from "@/features/participants/participant-answer-field";
import {
  participantSchema,
  type ParticipantFormValues,
} from "@/features/participants/participant-form";
import type { ParticipantField, Registration } from "@/features/participants/participant-types";
import type { ParticipantAnswerValue } from "@/shared/participant-answers";

function initialAnswers(reg: Registration, fields: ParticipantField[]) {
  // SAFETY: fieldValues values are already ParticipantAnswerValue by the Convex validator; Object.fromEntries erases that.
  return Object.fromEntries(
    fields.map((field) => [field._id, reg.fieldValues[field._id]?.value ?? null]),
  ) as Record<string, ParticipantAnswerValue>;
}

function defaultValues(reg: Registration, fields: ParticipantField[]) {
  return {
    attendeeName: reg.attendeeName,
    attendeeEmail: reg.attendeeEmail,
    checkedIn: reg.ticket?.checkIn.kind === "checked-in",
    answers: initialAnswers(reg, fields),
  };
}

function EditParticipantFields({ reg, fields }: { reg: Registration; fields: ParticipantField[] }) {
  const form = useAppFormContext({
    defaultValues: {
      attendeeName: "",
      attendeeEmail: "",
      checkedIn: false,
      answers: {},
    } satisfies ParticipantFormValues,
  });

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
      <form.AppField name="checkedIn">
        {(field) => (
          <field.CheckboxField
            id={`participant-${reg._id}-checked-in`}
            label="Checked in"
            disabled={Boolean(reg.ticket?.restriction)}
          />
        )}
      </form.AppField>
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

export function EditParticipantDialog({
  reg,
  fields,
  open,
  onOpenChange,
}: {
  reg: Registration;
  fields: ParticipantField[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const update = useMutation(api.registrations.update);
  const schema = participantSchema(fields);

  return (
    <FormDialog<ParticipantFormValues>
      open={open}
      onOpenChange={onOpenChange}
      title="Edit participant"
      submitLabel="Save changes"
      errorLabel="Could not update participant"
      requireDirty
      defaultValues={defaultValues(reg, fields)}
      getDefaultValues={() => defaultValues(reg, fields)}
      validators={{ onSubmit: schema }}
      revalidateOnChange
      onSubmit={async ({ value }) => {
        const parsed = schema.parse(value);
        await update({
          registrationId: reg._id,
          attendeeName: parsed.attendeeName,
          attendeeEmail: parsed.attendeeEmail,
          checkedIn: parsed.checkedIn,
          answers: parsed.answers,
        });
      }}
    >
      <EditParticipantFields reg={reg} fields={fields} />
    </FormDialog>
  );
}
