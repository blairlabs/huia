import * as React from "react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type FieldProps = React.ComponentProps<"div"> & {
  orientation?: "vertical" | "horizontal" | "responsive";
};

function Field({ className, orientation = "vertical", ...props }: FieldProps) {
  return (
    <div
      data-slot="field"
      data-orientation={orientation}
      className={cn(
        "group/field flex gap-2 data-[invalid=true]:text-destructive",
        orientation === "vertical" && "flex-col",
        orientation === "horizontal" && "flex-row items-center",
        orientation === "responsive" && "flex-col sm:flex-row sm:items-start",
        className,
      )}
      {...props}
    />
  );
}

function FieldGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="field-group" className={cn("flex flex-col gap-4", className)} {...props} />
  );
}

function FieldContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="field-content"
      className={cn("flex flex-1 flex-col gap-1.5", className)}
      {...props}
    />
  );
}

function FieldLabel({ className, ...props }: React.ComponentProps<typeof Label>) {
  return <Label data-slot="field-label" className={cn(className)} {...props} />;
}

function FieldDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="field-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export type FieldErrorValue = string | { message: string };

type FieldErrorProps = Omit<React.ComponentProps<"div">, "children"> & {
  errors?: FieldErrorValue[];
};

function isTextError(value: FieldErrorValue): value is string {
  return typeof value === "string";
}

function errorMessage(error: FieldErrorValue): string | null {
  return isTextError(error) ? error : error.message || null;
}

function FieldError({ className, errors, ...props }: FieldErrorProps) {
  const messages = (errors ?? [])
    .map(errorMessage)
    .filter((message): message is string => !!message);

  if (messages.length === 0) return null;

  return (
    <div
      data-slot="field-error"
      className={cn("text-sm font-medium text-destructive", className)}
      role="alert"
      {...props}
    >
      {messages.map((message) => (
        <p key={message}>{message}</p>
      ))}
    </div>
  );
}

export { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel };
