import { cn } from "@/lib/utils";
import type { ComponentProps } from "react";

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

export function Stack({ gap = 4, className, ...props }: ComponentProps<"div"> & { gap?: Gap }) {
  return <div className={cn("flex flex-col", gapMap[gap], className)} {...props} />;
}

export function Row({ gap = 2, className, ...props }: ComponentProps<"div"> & { gap?: Gap }) {
  return <div className={cn("flex flex-row items-center", gapMap[gap], className)} {...props} />;
}
