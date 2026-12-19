import { UploadIcon } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { useTable } from "@tanstack/react-table";
import type { ColumnDef } from "@tanstack/react-table";
import { expect, test, vi } from "vite-plus/test";
import { DataTableToolbar } from "@/components/data-table/data-table-toolbar";
import type { DataTableToolbarOptions } from "@/components/data-table/data-table-toolbar";
import { dataTableFeatures } from "@/components/ui/data-table";

const data = [{ name: "Ruby Taylor" }];

const hideableColumns: ColumnDef<typeof dataTableFeatures, (typeof data)[number]>[] = [
  { accessorKey: "name" },
];

const fixedColumns: typeof hideableColumns = [{ accessorKey: "name", enableHiding: false }];

function ToolbarFixture({
  options,
  disabled = false,
  enableHiding = true,
}: {
  options: DataTableToolbarOptions;
  disabled?: boolean;
  enableHiding?: boolean;
}) {
  const table = useTable({
    features: dataTableFeatures,
    data,
    columns: enableHiding ? hideableColumns : fixedColumns,
  });

  return <DataTableToolbar table={table} options={options} disabled={disabled} />;
}

test("the shared toolbar names search and the overflow trigger", () => {
  const markup = renderToStaticMarkup(
    <ToolbarFixture
      options={{
        search: {
          label: "Search participants",
          value: "Ruby",
          onChange: vi.fn<(value: string) => void>(),
        },
        moreActions: [{ label: "Import", icon: UploadIcon, onSelect: vi.fn<() => void>() }],
      }}
    />,
  );

  expect(markup).toContain('aria-label="Search participants"');
  expect(markup).toContain('value="Ruby"');
  expect(markup).toContain('aria-label="More actions"');
  expect(markup).toContain('aria-haspopup="menu"');
});

test("columns do not create an empty overflow when none can be hidden", () => {
  const markup = renderToStaticMarkup(
    <ToolbarFixture options={{ showColumns: true }} enableHiding={false} />,
  );

  expect(markup).not.toContain('aria-label="More actions"');
});

test("loading tables disable their toolbar instead of dropping its controls", () => {
  const markup = renderToStaticMarkup(<ToolbarFixture options={{ showColumns: true }} disabled />);

  expect(markup).toContain("<fieldset disabled");
  expect(markup).toContain('aria-label="More actions"');
});
