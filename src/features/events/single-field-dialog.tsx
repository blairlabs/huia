import { useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { z } from "zod";
import { FormDialog } from "@/components/form-dialog";
import { useAppFormContext } from "@/components/forms/form";
import type { Input } from "@/components/ui/input";
import { parseValidated } from "@/lib/schema-validator";

type SingleFieldInputProps = Omit<
  React.ComponentProps<typeof Input>,
  "id" | "name" | "value" | "onBlur" | "onChange" | "aria-invalid"
>;

type SingleFieldDialogBaseProps = {
  title: ReactNode;
  description?: ReactNode;
  fieldId: string;
  fieldLabel: ReactNode;
  inputProps?: SingleFieldInputProps;
  submitLabel: string;
  pendingLabel: string;
  errorMessage: string;
  initialValue?: string;
  schema: z.ZodType<string, string>;
  onSubmit: (value: string) => Promise<void>;
};

type SingleFieldDialogProps = SingleFieldDialogBaseProps &
  (
    | { trigger: ReactElement; open?: never; onOpenChange?: never }
    | { trigger?: undefined; open: boolean; onOpenChange: (open: boolean) => void }
  );

function SingleFieldDialogInput({
  fieldId,
  fieldLabel,
  inputProps,
}: Pick<SingleFieldDialogBaseProps, "fieldId" | "fieldLabel" | "inputProps">) {
  const form = useAppFormContext({ defaultValues: { value: "" } });

  return (
    <form.AppField name="value">
      {(field) => (
        <field.TextField id={fieldId} label={fieldLabel} required autoFocus {...inputProps} />
      )}
    </form.AppField>
  );
}

/** Reusable dialog for a single required text field; use either `trigger` for uncontrolled use or `open` and `onOpenChange` for controlled use, with `schema` validating the submitted string. */
export function SingleFieldDialog(props: SingleFieldDialogProps) {
  const {
    trigger,
    title,
    description,
    fieldId,
    fieldLabel,
    inputProps,
    submitLabel,
    pendingLabel,
    errorMessage,
    initialValue = "",
    schema,
    onSubmit,
  } = props;

  const [localOpen, setLocalOpen] = useState(false);
  const formSchema = z.object({ value: schema });

  return (
    <FormDialog
      open={props.open ?? localOpen}
      onOpenChange={props.onOpenChange ?? setLocalOpen}
      trigger={trigger}
      title={title}
      description={description}
      submitLabel={submitLabel}
      pendingLabel={pendingLabel}
      errorLabel={errorMessage}
      requireNonEmpty={["value"]}
      defaultValues={{ value: initialValue }}
      validators={{ onSubmit: formSchema }}
      onSubmit={({ value }) => onSubmit(parseValidated(formSchema, value).value)}
    >
      <SingleFieldDialogInput fieldId={fieldId} fieldLabel={fieldLabel} inputProps={inputProps} />
    </FormDialog>
  );
}
