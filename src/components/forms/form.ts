import { type AnyFormApi, createFormHook } from "@tanstack/react-form";

import { fieldContext, formContext } from "@/components/forms/form-context";
import {
  CheckboxField,
  ColorPickerField,
  DateTimeField,
  NumberInputField,
  PhoneField,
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
  PhoneField,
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

export const revalidateAfterFailedSubmit = {
  onChange: ({ formApi }: { formApi: AnyFormApi }) => {
    if (formApi.state.submissionAttempts > 0) void formApi.validate("submit");
  },
};
