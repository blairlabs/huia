import type { ComponentProps, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

type BaseSubmitButtonProps = Omit<ComponentProps<typeof Button>, "type"> & {
  pending?: boolean;
  pendingLabel?: ReactNode;
  icon?: ReactNode;
};

type SubmitButtonContentProps = Pick<
  BaseSubmitButtonProps,
  "children" | "icon" | "pendingLabel"
> & {
  pending: boolean;
};

function SubmitButtonContent({ children, icon, pending, pendingLabel }: SubmitButtonContentProps) {
  if (pending) {
    return (
      <>
        <Spinner />
        {pendingLabel ?? children}
      </>
    );
  }

  return (
    <>
      {icon}
      {children}
    </>
  );
}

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
      <SubmitButtonContent icon={icon} pending={pending} pendingLabel={pendingLabel}>
        {children}
      </SubmitButtonContent>
    </Button>
  );
}

export { BaseSubmitButton };
