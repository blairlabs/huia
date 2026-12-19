import { useBlocker } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogPopup,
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

/** Navigation and `beforeunload` blocker that prompts for confirmation when `when` is true and invokes `onDiscard` before leaving via in-app navigation. */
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
    } catch (cause) {
      toastError(cause, "Could not discard changes");
    }
  }

  return (
    <AlertDialog
      open={blocker.status === "blocked"}
      onOpenChange={(open) => {
        if (!open) blocker.reset?.();
      }}
    >
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>
            {keepEditingLabel}
          </AlertDialogClose>
          <Button variant="destructive" onClick={discardAndLeave}>
            {discardLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
