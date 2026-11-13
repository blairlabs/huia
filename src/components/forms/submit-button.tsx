import type { ComponentProps, ReactNode } from "react";

import { PendingLabel } from "@/components/pending-label";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

type BaseSubmitButtonProps = Omit<ComponentProps<typeof Button>, "type" | "children"> & {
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
      <PendingLabel pending={pending} label={children} pendingLabel={pendingLabel ?? children} />
    </Button>
  );
}

export { BaseSubmitButton };
