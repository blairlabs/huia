import { useEffect, useRef, type ReactNode } from "react";
import type { FormValidateOrFn } from "@tanstack/react-form";
import { useAppForm } from "@/components/forms/form";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { meetsDirtyRequirement } from "@/hooks/use-synced-form";
import { toastError } from "@/lib/toast";

type FormDialogProps<TFormData> = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  contentClassName?: string;
  submitLabel: string;
  pendingLabel?: string;
  errorLabel?: string;
  requireDirty?: boolean;
  defaultValues: TFormData;
  /** Called when the dialog opens to seed reset values (e.g. from props). */
  getDefaultValues?: () => TFormData;
  validators?: { onSubmit?: FormValidateOrFn<TFormData> };
  onSubmit: (args: { value: TFormData }) => Promise<void>;
  children: ReactNode;
};

// fallow-ignore-next-line complexity
function resetFormIfNewlyOpened<TFormData>(
  open: boolean,
  wasOpen: boolean,
  form: { reset: (values: TFormData) => void },
  defaultValues: TFormData,
  getDefaultValues?: () => TFormData,
) {
  if (!open) return;
  if (wasOpen) return;
  form.reset(getDefaultValues?.() ?? defaultValues);
}

function useResetFormOnOpen<TFormData>(
  open: boolean,
  form: { reset: (values: TFormData) => void },
  defaultValues: TFormData,
  getDefaultValues?: () => TFormData,
) {
  const wasOpen = useRef(open);
  const getDefaultValuesRef = useRef(getDefaultValues);
  getDefaultValuesRef.current = getDefaultValues;

  useEffect(() => {
    resetFormIfNewlyOpened(open, wasOpen.current, form, defaultValues, getDefaultValuesRef.current);
    wasOpen.current = open;
  }, [open, form, defaultValues]);
}

/**
 * Dialog wrapping a TanStack Form. Resets on open, handles submit pending state,
 * error toast, and closes on success.
 */
export function FormDialog<TFormData>({
  open,
  onOpenChange,
  title,
  contentClassName,
  submitLabel,
  pendingLabel = "Saving…",
  errorLabel = "Could not save",
  requireDirty = false,
  defaultValues,
  getDefaultValues,
  validators,
  onSubmit,
  children,
}: FormDialogProps<TFormData>) {
  const form = useAppForm({
    defaultValues,
    validators,
    onSubmit: async ({ value }) => {
      try {
        await onSubmit({ value });
        onOpenChange(false);
      } catch (err) {
        toastError(err, errorLabel);
      }
    },
  });

  useResetFormOnOpen(open, form, defaultValues, getDefaultValues);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={contentClassName}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!meetsDirtyRequirement(form.state, requireDirty)) return;
            void form.handleSubmit();
          }}
          className="grid gap-4"
        >
          <form.AppForm>
            {children}
            <DialogFooter>
              <form.SubmitButton pendingLabel={pendingLabel} requireDirty={requireDirty}>
                {submitLabel}
              </form.SubmitButton>
            </DialogFooter>
          </form.AppForm>
        </form>
      </DialogContent>
    </Dialog>
  );
}
