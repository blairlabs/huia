import { createFormHookContexts } from "@tanstack/react-form";

export const { fieldContext, formContext, useFieldContext, useFormContext } =
  createFormHookContexts();

export function useFieldState<TValue>() {
  const field = useFieldContext<TValue>();
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;

  return { field, isInvalid };
}
