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

/** Navigation and `beforeunload` blocker that prompts for confirmation when `when` is true and invokes `onDiscard` before leaving via in-app navigation. A page that `reloadPageWhenRestored` has hidden loads again without asking, as cancelling would leave it blank. */
export function UnsavedChangesGuard({ when, onDiscard }: { when: boolean; onDiscard: () => void }) {
  const blocker = useBlocker({
    shouldBlockFn: () => when,
    enableBeforeUnload: () => when && !document.documentElement.hidden,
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
          <AlertDialogTitle>Discard changes?</AlertDialogTitle>
          <AlertDialogDescription>
            You have unsaved changes. Discard them to leave this page, or keep editing.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>Keep editing</AlertDialogClose>
          <Button variant="destructive" onClick={discardAndLeave}>
            Discard
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
