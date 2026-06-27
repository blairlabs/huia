import { useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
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
import { Label } from "@/components/ui/label";
import { Stack } from "@/components/layout";
import { toastError } from "@/lib/toast";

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
  inputProps?: React.ComponentProps<typeof Input>;
  submitLabel: ReactNode;
  pendingLabel: ReactNode;
  errorMessage: string;
  /** Receives the trimmed value; throw to keep the dialog open. */
  onSubmit: (value: string) => Promise<void>;
}) {
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) setValue("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const trimmed = value.trim();
    if (!trimmed) return;
    setPending(true);
    try {
      await onSubmit(trimmed);
      setOpen(false);
      setValue("");
    } catch (err) {
      toastError(err, errorMessage);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={trigger} />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <Stack gap={2}>
            <Label htmlFor={fieldId}>{fieldLabel}</Label>
            <Input
              id={fieldId}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoFocus
              {...inputProps}
            />
          </Stack>
          <DialogFooter>
            <Button type="submit" disabled={pending || !value.trim()}>
              {pending ? pendingLabel : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
