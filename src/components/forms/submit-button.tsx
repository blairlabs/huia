import type { ComponentProps, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import type { TextButtonSize } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

type BaseSubmitButtonProps = Omit<ComponentProps<typeof Button>, "type" | "children" | "size"> & {
  size?: TextButtonSize;
  children: string;
  pending?: boolean;
  pendingLabel?: string;
  icon?: ReactNode;
};

/** Submit button that disables while `pending` or `disabled`, swaps `icon` for a spinner when pending, and shows `pendingLabel` when provided. */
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
