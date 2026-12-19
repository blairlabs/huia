import { useState } from "react";
import type { ReactNode } from "react";
import { editDeleteActions } from "@/components/row-actions";
import type { RowAction } from "@/components/row-actions";
import { RowActionsMenu } from "@/components/row-actions-menu";

type RowActionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * Right-aligned row actions menu appending standard Edit and Delete actions after `extraActions`,
 * managing open state for the dialogs rendered by `renderEdit` and `renderDelete`.
 */
export function RowActionsCell({
  renderEdit,
  renderDelete,
  extraActions,
}: {
  renderEdit: (props: RowActionDialogProps) => ReactNode;
  renderDelete: (props: RowActionDialogProps) => ReactNode;
  extraActions?: RowAction[];
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <div className="flex justify-end">
      <RowActionsMenu
        actions={[
          ...(extraActions ?? []),
          ...editDeleteActions(
            () => setEditOpen(true),
            () => setDeleteOpen(true),
          ),
        ]}
      />
      {renderEdit({ open: editOpen, onOpenChange: setEditOpen })}
      {renderDelete({ open: deleteOpen, onOpenChange: setDeleteOpen })}
    </div>
  );
}
