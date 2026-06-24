import { createFormHook } from "@tanstack/react-form";

import { fieldContext, formContext } from "@/components/forms/form-context";
import {
  CheckboxField,
  NativeSelectField,
  SubmitButton,
  TextareaField,
  TextField,
} from "@/components/forms/form-fields";

export const { useAppForm, withForm } = createFormHook({
  fieldContext,
  formContext,
  fieldComponents: {
    TextField,
    TextareaField,
    NativeSelectField,
    CheckboxField,
  },
  formComponents: {
    SubmitButton,
  },
});
