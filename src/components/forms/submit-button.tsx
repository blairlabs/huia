import type { ComponentProps, ReactNode } from "react";

import { Button, type TextButtonSize } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

type BaseSubmitButtonProps = Omit<ComponentProps<typeof Button>, "type" | "children" | "size"> & {
  size?: TextButtonSize;
  children: string;
  pending?: boolean;
  pendingLabel?: string;
  icon?: ReactNode;
};

function BaseSubmitButton({
  children,
  disabled,
  pending = false,
  pendingLabel,
  icon,
  ...props
}: BaseSubmitButtonProps) {
  return (
    <Button type="submit" disabled={pending || disabled} {...props}>
      {icon && pending ? <Spinner /> : icon}
      {pending ? (pendingLabel ?? children) : children}
    </Button>
  );
}

export { BaseSubmitButton };
