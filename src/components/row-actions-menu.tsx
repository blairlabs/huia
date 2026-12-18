import { EllipsisIcon } from "lucide-react";
import type { RowAction } from "@/components/row-actions";
import { Button } from "@/components/ui/button";
import {
  Menu,
  MenuPopup,
  MenuItem,
  MenuGroupLabel,
  MenuGroup,
  MenuTrigger,
} from "@/components/ui/menu";

/** Overflow ellipsis dropdown menu rendering a list of `RowAction` items. */
export function RowActionsMenu({ actions }: { actions: RowAction[] }) {
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" title="Actions" aria-label="Actions">
            <EllipsisIcon />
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
