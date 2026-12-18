import { cn } from "@/lib/utils";
import type { ComponentProps } from "react";

const variantStyles = {
  display: "text-3xl font-semibold tracking-tight",
  title: "text-2xl font-semibold tracking-tight",
  heading: "text-xl font-semibold tracking-tight",
  subheading: "text-lg font-semibold tracking-tight",
  muted: "text-sm text-muted-foreground",
  caption: "text-xs text-muted-foreground",
  error: "text-xs text-destructive-foreground",
} as const;

const variantElements = {
  display: "h1",
  title: "h1",
  heading: "h2",
  subheading: "h3",
  muted: "p",
  caption: "p",
  error: "p",
} as const;

type TextVariant = keyof typeof variantStyles;

type TextElement = (typeof variantElements)[TextVariant] | "span";

/** Typography component mapping `variant` (default `"muted"`) to its style and semantic heading or paragraph element unless overridden via `as`. */
export function Text({
  variant = "muted",
  as,
  className,
  ...props
}: Omit<ComponentProps<"p">, "ref"> & { variant?: TextVariant; as?: TextElement }) {
  const Component = as ?? variantElements[variant];

  return <Component className={cn(variantStyles[variant], className)} {...props} />;
}
