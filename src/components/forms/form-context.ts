import { createFormHookContexts } from "@tanstack/react-form";

/** Shared TanStack Form contexts and hooks for field and form components. */
export const {
  /** TanStack Form context for the active field. */
  fieldContext,
  /** TanStack Form context for the active form. */
  formContext,
  /** Hook returning the current TanStack Form field context. */
  useFieldContext,
  /** Hook returning the current TanStack Form context. */
  useFormContext,
} = createFormHookContexts();

/** Return the current TanStack Form field context (`field`) and whether it is touched and invalid (`isInvalid`). */
export function useFieldState<TValue>() {
  const field = useFieldContext<TValue>();
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;

  return { field, isInvalid };
}
