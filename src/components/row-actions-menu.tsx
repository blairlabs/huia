import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon, Edit02Icon, MoreHorizontalIcon } from "@hugeicons/core-free-icons";
import type { IconSvgElement } from "@hugeicons/react";
import { Button } from "@/components/ui/button";
import {
  Menu,
  MenuPopup,
  MenuItem,
  MenuGroupLabel,
  MenuGroup,
  MenuTrigger,
} from "@/components/ui/menu";

export type RowAction = {
  label: string;
  icon: IconSvgElement;
  onClick: () => void;
  destructive?: boolean;
};

export function editDeleteActions(onEdit: () => void, onDelete: () => void): RowAction[] {
  return [
    { label: "Edit", icon: Edit02Icon, onClick: onEdit },
    { label: "Delete", icon: Delete02Icon, destructive: true, onClick: onDelete },
  ];
}

export function RowActionsMenu({ actions }: { actions: RowAction[] }) {
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" title="Actions" aria-label="Actions">
            <HugeiconsIcon icon={MoreHorizontalIcon} size={16} />
          </Button>
        }
      />
      <MenuPopup align="end" className="w-48">
        <MenuGroup>
          <MenuGroupLabel>Actions</MenuGroupLabel>
          {actions.map((action) => (
            <MenuItem
              key={action.label}
              variant={action.destructive ? "destructive" : "default"}
              onClick={action.onClick}
            >
              <HugeiconsIcon icon={action.icon} size={16} />
              {action.label}
            </MenuItem>
          ))}
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}
