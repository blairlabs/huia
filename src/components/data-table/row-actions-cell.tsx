import { useState } from "react";
import type { ReactNode } from "react";
import { editDeleteActions } from "@/components/row-actions";
import { RowActionsMenu } from "@/components/row-actions-menu";

type RowActionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** Right-aligned Edit and Delete row actions menu, managing open state for the dialogs rendered by `renderEdit` and `renderDelete`. */
export function RowActionsCell({
  renderEdit,
  renderDelete,
}: {
  renderEdit: (props: RowActionDialogProps) => ReactNode;
  renderDelete: (props: RowActionDialogProps) => ReactNode;
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <div className="flex justify-end">
      <RowActionsMenu
        actions={editDeleteActions(
          () => setEditOpen(true),
          () => setDeleteOpen(true),
        )}
      />
      {renderEdit({ open: editOpen, onOpenChange: setEditOpen })}
      {renderDelete({ open: deleteOpen, onOpenChange: setDeleteOpen })}
    </div>
  );
}
