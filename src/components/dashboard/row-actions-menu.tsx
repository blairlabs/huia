import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, Edit02Icon, MoreHorizontalIcon } from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type RowAction = {
  label: string;
  icon: IconSvgElement;
  onClick: () => void;
  destructive?: boolean;
};

/**
 * The standard Edit/Delete pair used by most data-table row menus. The caller
 * supplies the handlers that open its own edit and delete dialogs.
 */
export function editDeleteActions(onEdit: () => void, onDelete: () => void): RowAction[] {
  return [
    { label: "Edit", icon: Edit02Icon, onClick: onEdit },
    { label: "Delete", icon: Delete02Icon, destructive: true, onClick: onDelete },
  ];
}

/**
 * The "…" overflow menu shown in a data-table row's actions column. Renders the
 * trigger button and a labelled list of actions; the caller owns any dialogs the
 * actions open.
 */
export function RowActionsMenu({ actions }: { actions: RowAction[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" title="Actions" aria-label="Actions">
            <HugeiconsIcon icon={MoreHorizontalIcon} size={16} />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel>Actions</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {actions.map((action) => (
          <DropdownMenuItem
            key={action.label}
            variant={action.destructive ? "destructive" : "default"}
            onClick={action.onClick}
          >
            <HugeiconsIcon icon={action.icon} size={16} />
            {action.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
