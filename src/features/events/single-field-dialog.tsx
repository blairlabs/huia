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

const singleFieldSchema = z.object({
  value: z.string().trim().min(1, "This field is required"),
});

type SingleFieldInputProps = Omit<
  React.ComponentProps<typeof Input>,
  "id" | "name" | "value" | "onBlur" | "onChange" | "aria-invalid"
>;

export function SingleFieldDialog({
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
  onSubmit,
}: {
  trigger: ReactElement;
  title: ReactNode;
  description: ReactNode;
  fieldId: string;
  fieldLabel: ReactNode;
  inputProps?: SingleFieldInputProps;
  submitLabel: ReactNode;
  pendingLabel: ReactNode;
  errorMessage: string;
  initialValue?: string;
  onSubmit: (value: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);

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
      <DialogTrigger render={trigger} />
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
          className="contents"
        >
          <form.AppForm>
            <DialogPanel className="flex flex-col gap-4">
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
