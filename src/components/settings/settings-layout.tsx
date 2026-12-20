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

/**
 * Label-and-control row inside a SettingsGroup with responsive layout presets (`field` by default) and accessible label association.
 * `image` is a grid for `AutoSaveImage`: the leading preview and label in column 1, the actions in columns 2 and 3 (below them under `sm`), and an upload error across the full row underneath.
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

  const labelColumn = (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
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

  if (control === "image") {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-y-3 px-4 py-3.5 sm:gap-y-2">
        <Row className="col-span-full row-start-1 min-w-0 gap-3.5 sm:col-span-1 sm:pr-3.5">
          {leading}
          {labelColumn}
        </Row>
        <div className="contents">{children}</div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex flex-col gap-3 px-4 py-3.5",
        control !== "block" && "sm:flex-row sm:items-center sm:justify-between sm:gap-6",
        control === "compact" && "flex-row items-center justify-between gap-3.5",
      )}
    >
      {leading ? (
        <Row className="min-w-0 flex-1 gap-3.5">
          {leading}
          {labelColumn}
        </Row>
      ) : (
        labelColumn
      )}
      <div
        className={cn(
          control === "compact" && "flex shrink-0 items-center justify-end gap-2",
          control === "field" && "w-full sm:w-64 sm:shrink-0",
          control === "narrow" && "w-full sm:w-48 sm:shrink-0",
          control === "pair" && "grid w-full items-start gap-2 sm:w-96 sm:shrink-0 sm:grid-cols-2",
          control === "block" && "w-full",
        )}
      >
        {children}
      </div>
    </div>
  );
}
