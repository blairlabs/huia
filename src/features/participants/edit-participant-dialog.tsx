import { useMutation } from "convex/react";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { validateParticipantAnswers } from "@/shared/participant-answers";
import { useAppFormContext } from "@/components/forms/form";
import { FormDialog } from "@/components/form-dialog";
import { ParticipantAnswerField } from "@/features/participants/participant-answer-field";
import type {
  AnswerValue,
  ParticipantField,
  Registration,
} from "@/features/participants/participant-types";

const answerValueSchema = z.union([z.string(), z.boolean(), z.null()]);

function initialAnswers(reg: Registration, fields: ParticipantField[]) {
  // SAFETY: fieldValues values are already AnswerValue by the Convex validator; Object.fromEntries erases that.
  return Object.fromEntries(
    fields.map((field) => [field._id, reg.fieldValues[field._id]?.value ?? null]),
  ) as Record<string, AnswerValue>;
}

function defaultValues(reg: Registration, fields: ParticipantField[]) {
  return {
    attendeeName: reg.attendeeName,
    attendeeEmail: reg.attendeeEmail,
    checkedIn: Boolean(reg.ticket?.checkedInAt),
    answers: initialAnswers(reg, fields),
  };
}

function participantSchema(fields: ParticipantField[]) {
  return z
    .object({
      attendeeName: z.string().trim().min(1, "Name is required"),
      attendeeEmail: z.string().trim().pipe(z.email("A valid email is required")),
      checkedIn: z.boolean(),
      answers: z.record(z.string(), answerValueSchema),
    })
    .superRefine((value, ctx) => {
      validateParticipantAnswers(value.answers, fields, ctx, { validateSelectOptions: true });
    });
}

type ParticipantFormValues = z.infer<ReturnType<typeof participantSchema>>;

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
          <field.CheckboxField id={`participant-${reg._id}-checked-in`} label="Checked in" />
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
      contentClassName="sm:max-w-lg"
      submitLabel="Save changes"
      errorLabel="Could not update participant"
      requireDirty
      defaultValues={defaultValues(reg, fields)}
      getDefaultValues={() => defaultValues(reg, fields)}
      validators={{ onSubmit: schema }}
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
