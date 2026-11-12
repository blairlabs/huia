import type { LucideIcon } from "lucide-react";
import { EllipsisIcon, PencilIcon, Trash2Icon } from "lucide-react";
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

export function RowActionsMenu({ actions }: { actions: RowAction[] }) {
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" title="Actions" aria-label="Actions">
            <EllipsisIcon size={16} />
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
              <action.icon size={16} />
              {action.label}
            </MenuItem>
          ))}
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}
