import { cn } from "@/lib/utils";
import type { ComponentProps } from "react";

const variantStyles = {
  title: "text-2xl font-semibold tracking-tight",
  muted: "text-sm text-muted-foreground",
} as const;

const variantElements = {
  title: "h1",
  muted: "p",
} as const;

type TextVariant = keyof typeof variantStyles;

export function Text({
  variant = "muted",
  className,
  ...props
}: Omit<ComponentProps<"p">, "ref"> & { variant?: TextVariant }) {
  const Component = variantElements[variant];

  return <Component className={cn(variantStyles[variant], className)} {...props} />;
}
