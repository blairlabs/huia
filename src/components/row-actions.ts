import type { LucideIcon } from "lucide-react";
import { PencilIcon, Trash2Icon } from "lucide-react";

export type RowAction = {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  destructive?: boolean;
};

export function editDeleteActions(onEdit: () => void, onDelete: () => void): RowAction[] {
  return [
    { label: "Edit", icon: PencilIcon, onClick: onEdit },
    { label: "Delete", icon: Trash2Icon, destructive: true, onClick: onDelete },
  ];
}
