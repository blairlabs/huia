import type { ReactNode } from "react";
import { useAppFormContext } from "@/components/forms/form";
import { useFieldContext } from "@/components/forms/form-context";
import {
  isSelectAnswer,
  selectAnswerLabel,
  type ParticipantAnswerInput,
} from "@/shared/participant-answers";
import { activeParticipantFieldOptions } from "@/shared/participant-fields";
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
    selectedValue?: string;
    onSelectedValueChange?: (value: string) => void;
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
  const options = activeParticipantFieldOptions(participantField.options);
  const state = useFieldContext<ParticipantAnswerInput>();
  const answer = isSelectAnswer(state.state.value) ? state.state.value : undefined;
  const removed = answer && !options.some((option) => option.id === answer.optionId);

  return (
    <field.SelectField
      id={id}
      label={participantField.label}
      required={participantField.required}
      placeholder="Select an option"
      options={[
        ...options.map((option) => ({ label: option.label, value: option.id })),
        ...(removed
          ? [
              {
                label: `${selectAnswerLabel(participantField.options, answer)} (no longer offered)`,
                value: answer.optionId,
              },
            ]
          : []),
      ]}
      selectedValue={answer?.optionId ?? ""}
      onSelectedValueChange={(optionId) => {
        const option = options.find((candidate) => candidate.id === optionId);

        state.handleChange({
          optionId,
          label: option?.label ?? answer?.label ?? "",
        });
      }}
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
