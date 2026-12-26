import { createFormHook } from "@tanstack/react-form";
import { fieldContext, formContext } from "@/components/forms/form-context";
import { SubmitButton } from "@/components/forms/form-submit-button";
import { TextField } from "@/components/forms/text-field";

/** TanStack Form hook for a form with only text fields. It leaves out the phone, select and checkbox code that `useAppForm` downloads. */
export const {
  /** Form hook pre-bound to the text field and submit button. */
  useAppForm: useTextForm,
} = createFormHook({
  fieldContext,
  formContext,
  fieldComponents: { TextField },
  formComponents: { SubmitButton },
});
