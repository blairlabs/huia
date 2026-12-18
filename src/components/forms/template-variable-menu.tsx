import { useRef } from "react";
import { BracesIcon } from "lucide-react";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import { ToolbarButton } from "@/components/ui/toolbar";
import type { TemplateVariable } from "@/shared/template-variables";

/** Dropdown menu of insertable `{{ key }}` template variables, rendered as a toolbar button when `inToolbar` is true. */
export function TemplateVariableMenu({
  label,
  variables,
  onInsert,
  inToolbar = false,
}: {
  label: string;
  variables: TemplateVariable[];
  onInsert: (key: string) => void;
  inToolbar?: boolean;
}) {
  const selectedRef = useRef(false);

  const button = (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      className="text-muted-foreground"
    />
  );

  const trigger = inToolbar ? (
    <ToolbarButton render={<MenuTrigger render={button} />}>
      <BracesIcon />
    </ToolbarButton>
  ) : (
    <MenuTrigger render={button}>
      <BracesIcon />
    </MenuTrigger>
  );

  return (
    <Menu>
      {trigger}
      <MenuPopup
        align="end"
        className="max-w-(--available-width)"
        finalFocus={() => {
          if (selectedRef.current) {
            selectedRef.current = false;

            return false;
          }

          return true;
        }}
      >
        {variables.map((variable) => (
          <MenuItem
            key={variable.key}
            onClick={() => {
              selectedRef.current = true;
              onInsert(variable.key);
            }}
          >
            <span className="min-w-0 wrap-anywhere">{variable.label}</span>
            <Text variant="caption" as="span" className="ms-auto min-w-0 wrap-anywhere font-mono">
              {`{{ ${variable.key} }}`}
            </Text>
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}
