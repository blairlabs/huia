import type * as React from "react";
import { Predicate } from "effect";
import { getBy } from "@tanstack/react-form";
import { useFormContext } from "@/components/forms/form-context";
import { BaseSubmitButton } from "@/components/forms/submit-button";
import { meetsDirtyRequirement } from "@/hooks/use-synced-form";

type SubmitButtonProps = Omit<
  React.ComponentProps<typeof BaseSubmitButton>,
  "disabled" | "pending"
> & {
  pendingLabel?: string;
  requireDirty?: boolean;
  requireNonEmpty?: string[];
};

/**
 * Renders a form submit button that subscribes to form state and disables while invalid, submitting,
 * missing required non-empty string paths, or pristine when `requireDirty` is true.
 */
export function SubmitButton({
  children,
  pendingLabel,
  requireDirty = false,
  requireNonEmpty,
  ...props
}: SubmitButtonProps) {
  const form = useFormContext();

  return (
    <form.Subscribe
      selector={(state) => ({
        canSubmit: state.canSubmit,
        dirtyRequirementMet: meetsDirtyRequirement(state, requireDirty),
        isSubmitting: state.isSubmitting,
        values: state.values,
      })}
    >
      {({ canSubmit, dirtyRequirementMet, isSubmitting, values }) => {
        const missing = (requireNonEmpty ?? []).some((path) => {
          const value: unknown = getBy(values, path);

          return !Predicate.isString(value) || value.trim() === "";
        });

        return (
          <BaseSubmitButton
            pending={isSubmitting}
            disabled={!canSubmit || missing || !dirtyRequirementMet}
            pendingLabel={pendingLabel}
            {...props}
          >
            {children}
          </BaseSubmitButton>
        );
      }}
    </form.Subscribe>
  );
}
