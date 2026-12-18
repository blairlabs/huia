import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { Switch } from "@/components/ui/switch";
import { toastError } from "@/lib/toast";

/**
 * Switch that toggles Organisation-wide AI assistant access, asking for confirmation before
 * turning it off because every connected app loses access.
 */
export function AllowAiAssistantsSwitch({
  id,
  allowed,
  disabled,
}: {
  id: string;
  allowed: boolean;
  disabled: boolean;
}) {
  const setAllowAiAssistants = useMutation(api.organizations.setAllowAiAssistants);
  const [confirmingOff, setConfirmingOff] = useState(false);

  function change(next: boolean) {
    if (!next) {
      setConfirmingOff(true);

      return;
    }

    setAllowAiAssistants({ allowed: true }).catch((cause: unknown) =>
      toastError(cause, "Could not allow AI assistants"),
    );
  }

  return (
    <>
      <Switch id={id} checked={allowed} disabled={disabled} onCheckedChange={change} />
      <ActionConfirmationDialog
        open={confirmingOff}
        onOpenChange={setConfirmingOff}
        title="Turn off AI assistants?"
        description="Every connected app loses access, for everyone in the organisation. To use one again, turn this back on and reconnect it from the assistant."
        confirmLabel="Turn off"
        pendingLabel="Turning off…"
        confirmVariant="destructive"
        errorLabel="Could not turn off AI assistants"
        onConfirm={() => setAllowAiAssistants({ allowed: false })}
      />
    </>
  );
}
