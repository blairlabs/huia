import type { ReactNode } from "react";
import { Text } from "@/components/text";

/** Standard content page wrapper with a title header, optional description and action slot, and vertical body content. */
export function ContentPage({
  title,
  description,
  action,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <Text variant="title">{title}</Text>
          {description}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}
