import type { ReactNode } from "react";
import { useAppFormContext } from "@/components/forms/form";
import { useFieldContext } from "@/components/forms/form-context";
import type { ParticipantAnswerInput } from "@/shared/participant-answers";
import { selectAnswerControl } from "@/features/participants/participant-form";
import type { ParticipantFormValues } from "@/features/participants/participant-form";
import type { ParticipantField, Registration } from "@/features/participants/participant-types";

type AnswerFieldRenderer = {
  TextField: (props: { id: string; label: string; required?: boolean }) => ReactNode;
  TextareaField: (props: { id: string; label: string; required?: boolean }) => ReactNode;
  SelectField: (props: {
    id: string;
    label: string;
    required?: boolean;
    placeholder?: string;
    options: Array<{ label: string; value: string }>;
    selection?: { value: string; onChange: (value: string) => void };
  }) => ReactNode;
  CheckboxField: (props: { id: string; label: string; required?: boolean }) => ReactNode;
  PhoneField: (props: { id: string; label: string; required?: boolean }) => ReactNode;
};

function TextAnswerField({
  field,
  participantField,
  id,
}: {
  field: AnswerFieldRenderer;
  participantField: ParticipantField;
  id: string;
}) {
  return (
    <field.TextField id={id} label={participantField.label} required={participantField.required} />
  );
}

function TextareaAnswerField({
  field,
  participantField,
  id,
}: {
  field: AnswerFieldRenderer;
  participantField: ParticipantField;
  id: string;
}) {
  return (
    <field.TextareaField
      id={id}
      label={participantField.label}
      required={participantField.required}
    />
  );
}

function SelectAnswerField({
  field,
  participantField,
  id,
}: {
  field: AnswerFieldRenderer;
  participantField: ParticipantField;
  id: string;
}) {
  const answerField = useFieldContext<ParticipantAnswerInput>();

  const control = selectAnswerControl(
    participantField.options,
    answerField.state.value,
    answerField.handleChange,
    { includeRemoved: true },
  );

  return (
    <field.SelectField
      id={id}
      label={participantField.label}
      required={participantField.required}
      placeholder="Select an option"
      options={control.options}
      selection={control.selection}
    />
  );
}

function CheckboxAnswerField({
  field,
  participantField,
  id,
}: {
  field: AnswerFieldRenderer;
  participantField: ParticipantField;
  id: string;
}) {
  return (
    <field.CheckboxField
      id={id}
      label={participantField.label}
      required={participantField.required}
    />
  );
}

function PhoneAnswerField({
  field,
  participantField,
  id,
}: {
  field: AnswerFieldRenderer;
  participantField: ParticipantField;
  id: string;
}) {
  return (
    <field.PhoneField id={id} label={participantField.label} required={participantField.required} />
  );
}

const answerFieldByType = {
  text: TextAnswerField,
  textarea: TextareaAnswerField,
  select: SelectAnswerField,
  checkbox: CheckboxAnswerField,
  phone: PhoneAnswerField,
} as const;

/** Render the form control for one Participant Field inside a participant form's `answers` record. */
export function ParticipantAnswerField({
  regId,
  participantField,
}: {
  regId: Registration["_id"];
  participantField: ParticipantField;
}) {
  const form = useAppFormContext({
    defaultValues: {
      attendeeName: "",
      attendeeEmail: "",
      sessionCheckIns: {},
      answers: {},
    } satisfies ParticipantFormValues,
  });

  // SAFETY: fieldName is built from the answer field id and matches the form's answer path.
  const fieldName = `answers.${participantField._id}` as `answers.${string}`;
  const id = `participant-${regId}-${participantField._id}`;
  const AnswerField = answerFieldByType[participantField.type];

  return (
    <form.AppField name={fieldName}>
      {(field) => <AnswerField field={field} participantField={participantField} id={id} />}
    </form.AppField>
  );
}
