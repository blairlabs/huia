import type { ReactNode } from "react";
import { useAppFormContext } from "@/components/forms/form";
import type { ParticipantField, Registration } from "./types";

type ParticipantFormValues = {
  attendeeName: string;
  attendeeEmail: string;
  checkedIn: boolean;
  answers: Record<string, string | boolean | null>;
};

type AnswerFieldRenderer = {
  TextField: (props: { id: string; label: string; required?: boolean }) => ReactNode;
  TextareaField: (props: { id: string; label: string; required?: boolean }) => ReactNode;
  NativeSelectField: (props: {
    id: string;
    label: string;
    required?: boolean;
    placeholder?: string;
    options: Array<{ label: string; value: string }>;
  }) => ReactNode;
  CheckboxField: (props: { id: string; label: string; required?: boolean }) => ReactNode;
};

function TextAnswerField({
  field,
  customField,
  id,
}: {
  field: AnswerFieldRenderer;
  customField: ParticipantField;
  id: string;
}) {
  return <field.TextField id={id} label={customField.label} required={customField.required} />;
}

function TextareaAnswerField({
  field,
  customField,
  id,
}: {
  field: AnswerFieldRenderer;
  customField: ParticipantField;
  id: string;
}) {
  return <field.TextareaField id={id} label={customField.label} required={customField.required} />;
}

function SelectAnswerField({
  field,
  customField,
  id,
}: {
  field: AnswerFieldRenderer;
  customField: ParticipantField;
  id: string;
}) {
  return (
    <field.NativeSelectField
      id={id}
      label={customField.label}
      required={customField.required}
      placeholder="Select an option"
      options={(customField.options ?? []).map((option) => ({
        label: option,
        value: option,
      }))}
    />
  );
}

function CheckboxAnswerField({
  field,
  customField,
  id,
}: {
  field: AnswerFieldRenderer;
  customField: ParticipantField;
  id: string;
}) {
  return <field.CheckboxField id={id} label={customField.label} required={customField.required} />;
}

const answerFieldByType = {
  text: TextAnswerField,
  textarea: TextareaAnswerField,
  select: SelectAnswerField,
  checkbox: CheckboxAnswerField,
} as const;

export function ParticipantAnswerField({
  regId,
  customField,
}: {
  regId: Registration["_id"];
  customField: ParticipantField;
}) {
  const form = useAppFormContext({
    defaultValues: {
      attendeeName: "",
      attendeeEmail: "",
      checkedIn: false,
      answers: {},
    } satisfies ParticipantFormValues,
  });
  const fieldName = `answers.${customField._id}` as `answers.${string}`;
  const id = `participant-${regId}-${customField._id}`;
  const AnswerField = answerFieldByType[customField.type];

  return (
    <form.AppField name={fieldName}>
      {(field) => <AnswerField field={field} customField={customField} id={id} />}
    </form.AppField>
  );
}
