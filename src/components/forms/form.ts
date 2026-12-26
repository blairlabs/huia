import { createFormHook } from "@tanstack/react-form";
import type { AnyFormApi } from "@tanstack/react-form";

import { fieldContext, formContext } from "@/components/forms/form-context";
import {
  CheckboxField,
  PhoneField,
  SelectField,
  TextareaField,
} from "@/components/forms/form-fields";
import { SubmitButton } from "@/components/forms/form-submit-button";
import { TextField } from "@/components/forms/text-field";

const fieldComponents = {
  TextField,
  TextareaField,
  PhoneField,
  SelectField,
  CheckboxField,
} as const;

const formComponents = {
  SubmitButton,
} as const;

/** TanStack Form hook, HOC wrapper, and typed context hook pre-bound to the app's field and submit components. */
export const {
  /** Form hook pre-bound to the app's field and submit button components. */
  useAppForm,
  /** Higher-order form wrapper pre-bound to the app's field and submit button components. */
  withForm,
  /** Hook returning the typed form context from an ancestor `<form.AppForm>` provider. */
  useTypedAppFormContext: useAppFormContext,
} = createFormHook({
  fieldContext,
  formContext,
  fieldComponents,
  formComponents,
});

/** TanStack Form `listeners` config that re-runs `"submit"` validation on change after at least one submission attempt. */
export const revalidateAfterFailedSubmit = {
  onChange: ({ formApi }: { formApi: AnyFormApi }) => {
    if (formApi.state.submissionAttempts > 0) void formApi.validate("submit");
  },
};
