import { useBlocker } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toastError } from "@/lib/toast";

type UnsavedChangesGuardProps = {
  when: boolean;
  onDiscard: () => void;
  title?: string;
  description?: string;
  discardLabel?: string;
  keepEditingLabel?: string;
};

export function UnsavedChangesGuard({
  when,
  onDiscard,
  title = "Discard changes?",
  description = "You have unsaved changes. Discard them to leave this page, or keep editing.",
  discardLabel = "Discard",
  keepEditingLabel = "Keep editing",
}: UnsavedChangesGuardProps) {
  const blocker = useBlocker({
    shouldBlockFn: () => when,
    enableBeforeUnload: () => when,
    withResolver: true,
  });

  function discardAndLeave() {
    try {
      onDiscard();
      blocker.proceed?.();
    } catch (err) {
      toastError(err, "Could not discard changes");
    }
  }

  return (
    <AlertDialog
      open={blocker.status === "blocked"}
      onOpenChange={(open) => {
        if (!open) blocker.reset?.();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{keepEditingLabel}</AlertDialogCancel>
          <Button variant="destructive" onClick={discardAndLeave}>
            {discardLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
