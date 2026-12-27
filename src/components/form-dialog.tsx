import { Stack } from "@/components/layout";
import type { ReactNode } from "react";
import type { DeepKeys, FormValidateOrFn } from "@tanstack/react-form";
import { revalidateAfterFailedSubmit, useAppForm } from "@/components/forms/form";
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
import { useResetFormOnOpen } from "@/hooks/use-reset-form-on-open";
import { meetsDirtyRequirement } from "@/hooks/use-synced-form";
import { toast, toastError } from "@/lib/toast";

/** Expected rejection a `FormDialog` submit handler returns to show `error` in a toast and keep the dialog open. */
export type FormDialogRejection = { ok: false; error: string };

type FormDialogProps<TFormData> = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger?: React.ReactElement;
  title: React.ReactNode;
  description?: ReactNode;
  size?: React.ComponentProps<typeof DialogPopup>["size"];
  submitLabel: string;
  pendingLabel?: string;
  errorLabel?: string;
  requireDirty?: boolean;
  requireNonEmpty?: string[];
  defaultValues: TFormData;
  getDefaultValues?: () => TFormData;
  validators?: { onSubmit?: FormValidateOrFn<TFormData> };
  revalidateOnChange?: boolean;
  onSubmit: (args: {
    value: TFormData;
    /** Whether a mounted field differs from the value it opened with. */
    isChanged: (name: DeepKeys<TFormData>) => boolean;
  }) => Promise<FormDialogRejection | void>;
  children: ReactNode;
};

/**
 * Modal dialog wrapping a TanStack Form that resets to `defaultValues` (or `getDefaultValues`) when opened,
 * enforces optional `requireDirty`/`requireNonEmpty` submit guards, closes on successful `onSubmit`, shows `toastError` when it throws, and shows a returned `FormDialogRejection` as an error toast without closing.
 */
export function FormDialog<TFormData>({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  size,
  submitLabel,
  pendingLabel = "Saving…",
  errorLabel = "Could not save",
  requireDirty = false,
  requireNonEmpty,
  defaultValues,
  getDefaultValues,
  validators,
  revalidateOnChange = false,
  onSubmit,
  children,
}: FormDialogProps<TFormData>) {
  const form = useAppForm({
    defaultValues,
    validators,
    listeners: revalidateOnChange ? revalidateAfterFailedSubmit : undefined,
    onSubmit: async ({ value, formApi }) => {
      try {
        const rejection = await onSubmit({
          value,
          isChanged: (name) => formApi.getFieldMeta(name)?.isDefaultValue === false,
        });

        if (rejection) {
          toast.error(rejection.error);

          return;
        }

        onOpenChange(false);
      } catch (cause) {
        toastError(cause, errorLabel);
      }
    },
  });

  useResetFormOnOpen(open, form, defaultValues, getDefaultValues);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger ? <DialogTrigger render={trigger} /> : null}
      <DialogPopup size={size}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();

            if (!meetsDirtyRequirement(form.state, requireDirty)) return;
            void form.handleSubmit();
          }}
          className="contents"
        >
          <form.AppForm>
            <DialogPanel render={<Stack />}>{children}</DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button variant="ghost" />}>Cancel</DialogClose>
              <form.SubmitButton
                pendingLabel={pendingLabel}
                requireDirty={requireDirty}
                requireNonEmpty={requireNonEmpty}
              >
                {submitLabel}
              </form.SubmitButton>
            </DialogFooter>
          </form.AppForm>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
