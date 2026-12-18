import type { AnyFieldLikeMetaBase, AnyFieldMeta } from "@tanstack/react-form";

type DiscountCodeForm = {
  getFieldMeta(name: "discountCode"): AnyFieldMeta | undefined;
  setFieldMeta(
    name: "discountCode",
    updater: (meta: AnyFieldLikeMetaBase) => AnyFieldLikeMetaBase,
  ): void;
};

/** Set or clear the discount code field's server error and mark the field touched, doing nothing when the field is not mounted. */
export function setDiscountCodeRefusal(form: DiscountCodeForm, message: string | undefined) {
  if (!form.getFieldMeta("discountCode")) return;

  form.setFieldMeta("discountCode", (meta) => ({
    ...meta,
    isTouched: true,
    errorMap: { ...meta.errorMap, onServer: message },
  }));
}
