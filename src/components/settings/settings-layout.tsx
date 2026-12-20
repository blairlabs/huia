import type { ReactNode } from "react";
import { Row } from "@/components/layout";
import { Text } from "@/components/text";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { AutoSaveProvider, SaveStatus } from "@/components/settings/auto-save";

/** Page shell for settings screens that provides AutoSaveProvider, a header with optional SaveStatus, and an optional notice banner. */
export function SettingsPage({
  title,
  description,
  autoSave = true,
  action,
  notice,
  children,
}: {
  title: string;
  description?: ReactNode;
  autoSave?: boolean;
  action?: ReactNode;
  notice?: ReactNode;
  children: ReactNode;
}) {
  const headerAction = action ?? (autoSave ? <SaveStatus /> : null);

  return (
    <AutoSaveProvider>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-0 py-2 sm:px-2 sm:py-4">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline-last sm:justify-between sm:gap-6">
            <div className="flex min-w-0 flex-col gap-1.5">
              <Text variant="title" className="text-xl">
                {title}
              </Text>
              {description ? <Text variant="muted">{description}</Text> : null}
            </div>
            {headerAction ? <div className="shrink-0">{headerAction}</div> : null}
          </div>
          {notice}
        </div>
        {children}
      </div>
    </AutoSaveProvider>
  );
}

/** Titled section container for a settings group with optional description, heading hint, and header action. */
export function SettingsSection({
  title,
  description,
  hint,
  action,
  children,
}: {
  title: string;
  description?: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const heading = <h2 className="text-sm font-medium">{title}</h2>;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          {hint ? (
            <Row gap={1} className="min-w-0">
              {heading}
              {hint}
            </Row>
          ) : (
            heading
          )}
          {description ? <Text variant="caption">{description}</Text> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Divided card container for settings rows, supporting default and destructive border tones. */
export function SettingsGroup({
  tone = "default",
  children,
}: {
  tone?: "default" | "destructive";
  children: ReactNode;
}) {
  return (
    <Card
      className={cn("divide-y overflow-hidden", tone === "destructive" && "border-destructive/40")}
    >
      {children}
    </Card>
  );
}

/** Control column class names for the rows that stack the control under the label below the `sm` breakpoint. */
const STACKED_CONTROL_CLASS_NAMES = {
  field: "w-full sm:w-64 sm:shrink-0",
  narrow: "w-full sm:w-48 sm:shrink-0",
  pair: "grid w-full items-start gap-2 sm:w-96 sm:shrink-0 sm:grid-cols-2",
  block: "w-full",
} as const;

/**
 * Label-and-control row inside a SettingsGroup with responsive layout presets (`field` by default) and accessible label association.
 *
 * **Details**
 *
 * `compact` and `image` rows wrap only when needed: the label (with its leading preview) never shrinks below its longest word, and controls that don't fit beside it move to their own line.
 * `image` places `AutoSaveImage`'s actions and upload error directly in the row, so the error spans the full row underneath.
 */
export function SettingsRow({
  label,
  labelId,
  description,
  hint,
  htmlFor,
  leading,
  control = "field",
  children,
}: {
  label: ReactNode;
  labelId?: string;
  description?: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
  leading?: ReactNode;
  control?: "compact" | "image" | "field" | "narrow" | "pair" | "block";
  children: ReactNode;
}) {
  const labelNode = htmlFor ? (
    <Label htmlFor={htmlFor}>{label}</Label>
  ) : (
    <span id={labelId} className="font-medium text-base/4.5 sm:text-sm/4">
      {label}
    </span>
  );

  const wraps = control === "compact" || control === "image";
  const labelMinWidth = wraps ? "min-w-min" : "min-w-0";

  const labelColumn = (
    <div className={cn("flex flex-1 flex-col gap-0.5", leading ? "min-w-0" : labelMinWidth)}>
      {hint ? (
        <Row gap={1} className="min-w-0">
          {labelNode}
          {hint}
        </Row>
      ) : (
        labelNode
      )}
      {description ? <Text variant="caption">{description}</Text> : null}
    </div>
  );

  const labelItem = leading ? (
    <Row className={cn("flex-1 gap-3.5", labelMinWidth)}>
      {leading}
      {labelColumn}
    </Row>
  ) : (
    labelColumn
  );

  if (wraps) {
    return (
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-3.5 px-4 py-3.5",
          control === "image" ? "gap-y-2" : "gap-y-3 sm:gap-x-6",
        )}
      >
        {labelItem}
        {control === "image" ? children : <Row className="ml-auto shrink-0">{children}</Row>}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex flex-col gap-3 px-4 py-3.5",
        control !== "block" && "sm:flex-row sm:items-center sm:justify-between sm:gap-6",
      )}
    >
      {labelItem}
      <div className={STACKED_CONTROL_CLASS_NAMES[control]}>{children}</div>
    </div>
  );
}
