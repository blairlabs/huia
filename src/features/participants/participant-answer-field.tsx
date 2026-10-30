import type { ReactNode } from "react";
import { useAppFormContext } from "@/components/forms/form";
import type { ParticipantField, Registration } from "@/features/participants/participant-types";

type ParticipantFormValues = {
  attendeeName: string;
  attendeeEmail: string;
  checkedIn: boolean;
  answers: Record<string, string | boolean | null>;
};

type AnswerFieldRenderer = {
  TextField: (props: { id: string; label: string; required?: boolean }) => ReactNode;
  TextareaField: (props: { id: string; label: string; required?: boolean }) => ReactNode;
  SelectField: (props: {
    id: string;
    label: string;
    required?: boolean;
    placeholder?: string;
    options: Array<{ label: string; value: string }>;
  }) => ReactNode;
  CheckboxField: (props: { id: string; label: string; required?: boolean }) => ReactNode;
  CountryField: (props: { id: string; label: string; required?: boolean }) => ReactNode;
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
  return (
    <field.SelectField
      id={id}
      label={participantField.label}
      required={participantField.required}
      placeholder="Select an option"
      options={(participantField.options ?? []).map((option) => ({
        label: option,
        value: option,
      }))}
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

function CountryAnswerField({
  field,
  participantField,
  id,
}: {
  field: AnswerFieldRenderer;
  participantField: ParticipantField;
  id: string;
}) {
  return (
    <field.CountryField
      id={id}
      label={participantField.label}
      required={participantField.required}
    />
  );
}

const answerFieldByType = {
  text: TextAnswerField,
  textarea: TextareaAnswerField,
  select: SelectAnswerField,
  checkbox: CheckboxAnswerField,
  country: CountryAnswerField,
} as const;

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
      checkedIn: false,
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
