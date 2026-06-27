import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { FormDialog } from "@/components/dashboard/form-dialog";
import type { AnswerValue, ParticipantField, Registration } from "./types";

function initialAnswers(reg: Registration, fields: ParticipantField[]) {
  return Object.fromEntries(
    fields.map((field) => [field._id, reg.fieldValues[field._id]?.value ?? null]),
  ) as Record<string, AnswerValue>;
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
  const [attendeeName, setAttendeeName] = useState(reg.attendeeName);
  const [attendeeEmail, setAttendeeEmail] = useState(reg.attendeeEmail);
  const [checkedIn, setCheckedIn] = useState(Boolean(reg.ticket?.checkedInAt));
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>(() =>
    initialAnswers(reg, fields),
  );

  function reset() {
    setAttendeeName(reg.attendeeName);
    setAttendeeEmail(reg.attendeeEmail);
    setCheckedIn(Boolean(reg.ticket?.checkedInAt));
    setAnswers(initialAnswers(reg, fields));
  }

  function setAnswer(fieldId: string, value: AnswerValue) {
    setAnswers((current) => ({ ...current, [fieldId]: value }));
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Edit participant"
      contentClassName="sm:max-w-lg"
      submitLabel="Save changes"
      errorLabel="Could not update participant"
      submitDisabled={!attendeeName.trim() || !attendeeEmail.trim()}
      onReset={reset}
      onSubmit={async () => {
        await update({
          registrationId: reg._id,
          attendeeName,
          attendeeEmail,
          checkedIn,
          answers,
        });
      }}
    >
      <Stack gap={2}>
        <Label htmlFor={`participant-${reg._id}-name`}>Name</Label>
        <Input
          id={`participant-${reg._id}-name`}
          value={attendeeName}
          onChange={(e) => setAttendeeName(e.target.value)}
          autoFocus
        />
      </Stack>
      <Stack gap={2}>
        <Label htmlFor={`participant-${reg._id}-email`}>Email</Label>
        <Input
          id={`participant-${reg._id}-email`}
          type="email"
          value={attendeeEmail}
          onChange={(e) => setAttendeeEmail(e.target.value)}
        />
      </Stack>
      <Row gap={2}>
        <Checkbox
          id={`participant-${reg._id}-checked-in`}
          checked={checkedIn}
          onCheckedChange={setCheckedIn}
        />
        <Label htmlFor={`participant-${reg._id}-checked-in`}>Checked in</Label>
      </Row>
      {fields.map((field) => {
        const value = answers[field._id];
        return (
          <Stack key={field._id} gap={2}>
            <Label htmlFor={`participant-${reg._id}-${field._id}`}>{field.label}</Label>
            {field.type === "textarea" ? (
              <Textarea
                id={`participant-${reg._id}-${field._id}`}
                value={typeof value === "string" ? value : ""}
                onChange={(e) => setAnswer(field._id, e.target.value)}
              />
            ) : field.type === "select" ? (
              <NativeSelect
                id={`participant-${reg._id}-${field._id}`}
                value={typeof value === "string" ? value : ""}
                onChange={(e) => setAnswer(field._id, e.target.value || null)}
              >
                <NativeSelectOption value="">Select an option</NativeSelectOption>
                {(field.options ?? []).map((option) => (
                  <NativeSelectOption key={option} value={option}>
                    {option}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            ) : field.type === "checkbox" ? (
              <Row gap={2}>
                <Checkbox
                  id={`participant-${reg._id}-${field._id}`}
                  checked={value === true}
                  onCheckedChange={(checked) => setAnswer(field._id, checked)}
                />
                <Text variant="muted">Yes</Text>
              </Row>
            ) : (
              <Input
                id={`participant-${reg._id}-${field._id}`}
                value={typeof value === "string" ? value : ""}
                onChange={(e) => setAnswer(field._id, e.target.value)}
              />
            )}
          </Stack>
        );
      })}
    </FormDialog>
  );
}
