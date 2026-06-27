import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { z } from "zod";
import { useAppForm } from "@/components/forms/form";
import { Stack } from "@/components/layout";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toastError } from "@/lib/toast";

const singleFieldSchema = z.object({
  value: z.string().trim().min(1, "This field is required"),
});

type SingleFieldInputProps = Omit<
  React.ComponentProps<typeof Input>,
  "id" | "name" | "value" | "onBlur" | "onChange" | "aria-invalid"
>;

/**
 * Dialog with a single required text input and an async submit action.
 * Shared by the create-event and invite-member flows.
 */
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
  /** Receives the trimmed value; throw to keep the dialog open. */
  onSubmit: (value: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const wasOpen = useRef(open);

  const form = useAppForm({
    defaultValues: { value: "" },
    validators: { onSubmit: singleFieldSchema },
    onSubmit: async ({ value }) => {
      try {
        await onSubmit(singleFieldSchema.parse(value).value);
        setOpen(false);
        form.reset({ value: "" });
      } catch (err) {
        toastError(err, errorMessage);
      }
    },
  });

  useEffect(() => {
    if (open && !wasOpen.current) {
      form.reset({ value: "" });
    }
    wasOpen.current = open;
  }, [open, form]);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) form.reset({ value: "" });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={trigger} />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
          className="grid gap-4"
        >
          <form.AppForm>
            <Stack gap={2}>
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
            </Stack>
            <DialogFooter>
              <form.SubmitButton pendingLabel={pendingLabel} requireNonEmpty={["value"]}>
                {submitLabel}
              </form.SubmitButton>
            </DialogFooter>
          </form.AppForm>
        </form>
      </DialogContent>
    </Dialog>
  );
}
