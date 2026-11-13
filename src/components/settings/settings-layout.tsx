import type { ReactNode } from "react";
import { Text } from "@/components/text";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { AutoSaveProvider, SaveStatus } from "@/components/settings/auto-save";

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
  return (
    <AutoSaveProvider>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 pb-12">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div className="flex min-w-0 flex-col gap-1">
              <Text variant="title">{title}</Text>
              {description ? <Text variant="muted">{description}</Text> : null}
            </div>
            {action ?? (autoSave ? <SaveStatus /> : null)}
          </div>
          {notice}
        </div>
        {children}
      </div>
    </AutoSaveProvider>
  );
}

export function SettingsSection({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-sm font-medium">{title}</h2>
          {description ? <Text variant="caption">{description}</Text> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SettingsGroup({
  tone = "default",
  children,
}: {
  tone?: "default" | "destructive";
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-col divide-y rounded-2xl border bg-card text-card-foreground shadow-xs/5",
        tone === "destructive" && "border-destructive/40",
      )}
    >
      {children}
    </div>
  );
}

export function SettingsRow({
  label,
  description,
  htmlFor,
  control = "field",
  children,
}: {
  label: ReactNode;
  description?: ReactNode;
  htmlFor?: string;
  control?: "compact" | "field" | "block";
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 px-5 py-4 sm:px-6",
        control !== "block" && "sm:flex-row sm:items-center sm:justify-between sm:gap-8",
        control === "compact" && "flex-row items-center justify-between gap-6",
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {htmlFor ? (
          <Label htmlFor={htmlFor}>{label}</Label>
        ) : (
          <span className="font-medium text-base/4.5 sm:text-sm/4">{label}</span>
        )}
        {description ? <Text variant="caption">{description}</Text> : null}
      </div>
      <div
        className={cn(
          control === "compact" && "flex shrink-0 items-center justify-end gap-2",
          control === "field" && "w-full sm:w-72 sm:shrink-0",
          control === "block" && "w-full",
        )}
      >
        {children}
      </div>
    </div>
  );
}
