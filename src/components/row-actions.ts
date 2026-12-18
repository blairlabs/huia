import type { LucideIcon } from "lucide-react";
import { PencilIcon, Trash2Icon } from "lucide-react";

/** Action descriptor for `RowActionsMenu`, specifying label, Lucide icon, click handler, and optional destructive styling. */
export type RowAction = {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  destructive?: boolean;
};

/** Build the standard Edit and destructive Delete `RowAction` pair for a table or list row. */
export function editDeleteActions(onEdit: () => void, onDelete: () => void): RowAction[] {
  return [
    { label: "Edit", icon: PencilIcon, onClick: onEdit },
    { label: "Delete", icon: Trash2Icon, destructive: true, onClick: onDelete },
  ];
}
