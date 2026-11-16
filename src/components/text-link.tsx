import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const textLinkVariants = cva(
  "rounded-sm underline-offset-4 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
  {
    variants: {
      underline: {
        hover: "hover:underline",
        always: "underline hover:text-foreground",
      },
    },
    defaultVariants: {
      underline: "hover",
    },
  },
);

export function TextLink({
  className,
  underline,
  render,
  ...props
}: useRender.ComponentProps<"a"> & VariantProps<typeof textLinkVariants>) {
  const defaultProps = {
    className: cn(textLinkVariants({ underline }), className),
    "data-slot": "text-link",
  };

  return useRender({
    defaultTagName: "a",
    render,
    props: mergeProps<"a">(defaultProps, props),
  });
}
