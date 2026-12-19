import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import type { ComponentProps, ElementType } from "react";

const containerVariants = cva("mx-auto w-full p-6", {
  variants: {
    size: {
      sm: "max-w-sm",
      md: "max-w-md",
      xl: "max-w-xl",
      "2xl": "max-w-2xl",
      "3xl": "max-w-3xl",
      "5xl": "max-w-5xl",
      "6xl": "max-w-6xl",
    },
  },
  defaultVariants: {
    size: "5xl",
  },
});

type ContainerProps<T extends ElementType = "div"> = {
  as?: T;
} & VariantProps<typeof containerVariants> &
  Omit<ComponentProps<T>, "as">;

/** Centred padded layout container (`p-6`, default `max-w-5xl` via `size="5xl"`) rendered as the element specified by `as` (defaults to `"div"`). */
export function Container<T extends ElementType = "div">({
  as,
  size,
  className,
  ...props
}: ContainerProps<T>) {
  const Component = as ?? "div";

  return <Component className={cn(containerVariants({ size }), className)} {...props} />;
}

const gapMap = {
  0: "gap-0",
  1: "gap-1",
  2: "gap-2",
  3: "gap-3",
  4: "gap-4",
  6: "gap-6",
  8: "gap-8",
} as const;

type Gap = keyof typeof gapMap;

/** Vertical flex container (`flex-col`) with spacing controlled by `gap` (defaults to `4`). */
export function Stack({ gap = 4, className, ...props }: ComponentProps<"div"> & { gap?: Gap }) {
  return <div className={cn("flex flex-col", gapMap[gap], className)} {...props} />;
}

/** Horizontal flex container (`flex-row items-center`) with spacing controlled by `gap` (defaults to `2`). */
export function Row({ gap = 2, className, ...props }: ComponentProps<"div"> & { gap?: Gap }) {
  return <div className={cn("flex flex-row items-center", gapMap[gap], className)} {...props} />;
}
