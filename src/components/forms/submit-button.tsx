import type { ComponentProps, ReactNode } from "react";
import { useHydrated } from "@tanstack/react-router";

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

/** Submit button that disables while `pending` or `disabled`, or until a server-rendered page can handle the form. Swaps `icon` for a spinner when pending, and shows `pendingLabel` when provided. */
function BaseSubmitButton({
  children,
  disabled,
  pending = false,
  pendingLabel,
  icon,
  ...props
}: BaseSubmitButtonProps) {
  const hydrated = useHydrated();

  return (
    <Button type="submit" disabled={!hydrated || pending || disabled} {...props}>
      {icon && pending ? <Spinner /> : icon}
      {pending ? (pendingLabel ?? children) : children}
    </Button>
  );
}

export { BaseSubmitButton };
