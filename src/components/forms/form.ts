import { createFormHook } from "@tanstack/react-form";

import { fieldContext, formContext } from "@/components/forms/form-context";
import {
  CheckboxField,
  ColorPickerField,
  DateField,
  DateTimeField,
  NumberInputField,
  SelectField,
  SubmitButton,
  SwitchField,
  TextareaField,
  TextField,
} from "@/components/forms/form-fields";

const fieldComponents = {
  TextField,
  TextareaField,
  NumberInputField,
  DateField,
  DateTimeField,
  SelectField,
  CheckboxField,
  SwitchField,
  ColorPickerField,
} as const;

const formComponents = {
  SubmitButton,
} as const;

export const {
  useAppForm,
  withForm,
  useTypedAppFormContext: useAppFormContext,
} = createFormHook({
  fieldContext,
  formContext,
  fieldComponents,
  formComponents,
});
