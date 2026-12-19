import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { ArrowUpRightIcon } from "lucide-react";
import { isValidElement } from "react";
import { IconText } from "@/components/icon-text";
import { cn } from "@/lib/utils";

const textLinkVariants = cva(
  "rounded-sm underline-offset-4 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
  {
    variants: {
      underline: {
        hover: "hover:underline hover:text-foreground",
        always: "underline hover:text-foreground",
      },
    },
    defaultVariants: {
      underline: "hover",
    },
  },
);

/** Composable inline link with `hover` (default) or `always` underline styling that appends an external icon and screen-reader notice when `target="_blank"`. */
export function TextLink({
  className,
  underline,
  render,
  children,
  ...props
}: useRender.ComponentProps<"a"> & VariantProps<typeof textLinkVariants>) {
  const renderTarget = isValidElement<{ target?: string }>(render)
    ? render.props.target
    : undefined;

  const opensNewTab = (renderTarget ?? props.target) === "_blank";

  const defaultProps = {
    className: cn(textLinkVariants({ underline }), className),
    "data-slot": "text-link",
    children: opensNewTab ? (
      <IconText
        icon={<ArrowUpRightIcon aria-hidden className="size-[0.875em] opacity-70" />}
        iconSide="end"
        className="inline-flex gap-0.5 [text-decoration:inherit]"
      >
        {children}
        <span className="sr-only"> (opens in a new tab)</span>
      </IconText>
    ) : (
      children
    ),
  };

  return useRender({
    defaultTagName: "a",
    render,
    props: mergeProps<"a">(defaultProps, props),
  });
}
