import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { ColumnRadioFilter } from "@/components/data-table/column-radio-filter";

function triggerText(value: string): string {
  const markup = renderToStaticMarkup(
    <ColumnRadioFilter
      menuLabel="Status"
      value={value}
      options={[
        { value: "all", label: "All payments" },
        { value: "refunded", label: "Refunded only" },
      ]}
      onChange={() => {}}
    />,
  );

  return markup.replaceAll(/<[^>]*>/gu, "");
}

test("the trigger shows the label of the selected option", () => {
  expect(triggerText("refunded")).toBe("Refunded only");
});

test("a value with no option leaves the trigger blank", () => {
  expect(triggerText("disputed")).toBe("");
});
