import { Stack } from "@/components/layout";
import { useState, type ReactElement, type ReactNode } from "react";
import { z } from "zod";
import { useAppForm } from "@/components/forms/form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { Input } from "@/components/ui/input";
import { useResetFormOnOpen } from "@/hooks/use-reset-form-on-open";
import { toastError } from "@/lib/toast";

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

  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = props.trigger === undefined;
  const open = isControlled ? props.open : uncontrolledOpen;
  const setOpen = isControlled ? props.onOpenChange : setUncontrolledOpen;
  const singleFieldSchema = z.object({ value: schema });

  const form = useAppForm({
    defaultValues: { value: initialValue },
    validators: { onSubmit: singleFieldSchema },
    onSubmit: async ({ value }) => {
      try {
        await onSubmit(singleFieldSchema.parse(value).value);
        setOpen(false);
      } catch (err) {
        toastError(err, errorMessage);
      }
    },
  });

  useResetFormOnOpen(open, form, { value: initialValue });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger ? <DialogTrigger render={trigger} /> : null}
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
          className="contents"
        >
          <form.AppForm>
            <DialogPanel render={<Stack />}>
              <form.AppField name="value">
                {(field) => (
                  <field.TextField
                    id={fieldId}
                    label={fieldLabel}
                    required
                    autoFocus
                    {...inputProps}
                  />
                )}
              </form.AppField>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
              <form.SubmitButton pendingLabel={pendingLabel} requireNonEmpty={["value"]}>
                {submitLabel}
              </form.SubmitButton>
            </DialogFooter>
          </form.AppForm>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
