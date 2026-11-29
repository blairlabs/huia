import { FieldApi, FormApi } from "@tanstack/react-form";
import { expect, test } from "vite-plus/test";
import { setDiscountCodeRefusal } from "@/features/registration/discount-code-refusal";

function mountDiscountCodeField() {
  const form = new FormApi({ defaultValues: { discountCode: "" } });
  const field = new FieldApi({ form, name: "discountCode" });
  const unmount = field.mount();

  return { form, unmount };
}

test("clearing a refusal is a no-op when the discount code field never mounted", () => {
  const form = new FormApi({ defaultValues: { discountCode: "" } });

  expect(() => setDiscountCodeRefusal(form, undefined)).not.toThrow();
  expect(form.getFieldMeta("discountCode")).toBeUndefined();
});

test("a refusal reaches the mounted discount code field", () => {
  const { form } = mountDiscountCodeField();

  setDiscountCodeRefusal(form, "That code has expired");

  expect(form.getFieldMeta("discountCode")?.errorMap.onServer).toBe("That code has expired");
});

test("clearing a refusal leaves the mounted field touched with no server error", () => {
  const { form } = mountDiscountCodeField();
  setDiscountCodeRefusal(form, "That code has expired");

  setDiscountCodeRefusal(form, undefined);

  expect(form.getFieldMeta("discountCode")?.errorMap.onServer).toBeUndefined();
  expect(form.getFieldMeta("discountCode")?.isTouched).toBe(true);
});
