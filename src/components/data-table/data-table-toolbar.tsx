import type { ReactNode, Ref } from "react";
import type { RowData, Table } from "@tanstack/react-table";
import { EllipsisIcon, SearchIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import type { DataTableFeatures } from "@/components/ui/data-table";
import { Row } from "@/components/layout";
import { ColumnVisibilityMenu } from "@/components/data-table/column-visibility-menu";
import { CsvExportButton, CsvExportMenuItem } from "@/components/data-table/csv-export-button";
import type { CsvExportProps } from "@/components/data-table/csv-export-button";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

/** Overflow menu action descriptor rendered inside `DataTableToolbar`'s more-actions menu. */
export type DataTableAction = {
  label: string;
  icon: LucideIcon;
  disabled?: boolean;
  onSelect: () => void;
};

/** Configuration for `DataTableToolbar` search input, filter controls, primary action, CSV export, overflow actions, and column visibility toggle. */
export type DataTableToolbarOptions = {
  search?: {
    label: string;
    placeholder?: string;
    value: string;
    onChange: (value: string) => void;
  };
  filters?: ReactNode;
  primary?: ReactNode;
  exportAction?: CsvExportProps;
  moreActions?: readonly DataTableAction[];
  moreTriggerRef?: Ref<HTMLButtonElement>;
  showColumns?: boolean;
};

/** Toolbar header for a data table inside a `disabled`-controlled fieldset, laying out search, filters, primary/export buttons, and overflow menu. */
export function DataTableToolbar<TData extends RowData>({
  table,
  options: { search, filters, primary, exportAction, moreActions, moreTriggerRef, showColumns },
  disabled,
}: {
  table: Table<DataTableFeatures, TData>;
  options: DataTableToolbarOptions;
  disabled: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="@container min-w-0 px-1 pt-1 pb-2">
      <Row gap={1} className="min-w-0">
        {search ? (
          <InputGroup className="w-full min-w-0 max-w-60 flex-1 border-transparent bg-foreground/4 shadow-none before:hidden hover:bg-foreground/6 has-[input:focus-visible]:border-ring @min-[42rem]:min-w-40 sm:min-w-32 dark:bg-foreground/4">
            <InputGroupAddon>
              <SearchIcon aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              size="sm"
              type="search"
              aria-label={search.label}
              placeholder={search.placeholder ?? "Search name or email…"}
              value={search.value}
              onChange={(event) => search.onChange(event.target.value)}
            />
          </InputGroup>
        ) : null}
        {filters}
        <Row gap={1} className="ml-auto shrink-0">
          {exportAction ? (
            <CsvExportButton {...exportAction} variant="ghost" className="max-md:hidden" />
          ) : null}
          {primary}
          <DataTableMoreActions
            table={table}
            exportAction={exportAction}
            moreActions={moreActions}
            moreTriggerRef={moreTriggerRef}
            showColumns={showColumns}
            disabled={disabled}
          />
        </Row>
      </Row>
    </fieldset>
  );
}

function DataTableMoreActions<TData extends RowData>({
  table,
  exportAction,
  moreActions,
  moreTriggerRef,
  showColumns,
  disabled,
}: Pick<
  DataTableToolbarOptions,
  "exportAction" | "moreActions" | "moreTriggerRef" | "showColumns"
> & {
  table: Table<DataTableFeatures, TData>;
  disabled: boolean;
}) {
  const mobile = useIsMobile();
  const columns = showColumns ? table.getAllColumns().filter((column) => column.getCanHide()) : [];
  const hasActions = Boolean(moreActions?.length) || columns.length > 0;
  const mobileExport = mobile && exportAction;

  if (!hasActions && !exportAction) return null;

  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            ref={moreTriggerRef}
            variant="ghost"
            size="icon-sm"
            disabled={disabled}
            aria-label="More actions"
            className={cn(!hasActions && "md:hidden")}
          >
            <EllipsisIcon />
          </Button>
        }
      />
      <MenuPopup align="end" className="min-w-48">
        {mobileExport ? <CsvExportMenuItem {...mobileExport} /> : null}
        {moreActions?.map(({ label, icon: Icon, disabled: unavailable, onSelect }) => (
          <MenuItem key={label} disabled={unavailable} onClick={onSelect}>
            <Icon />
            {label}
          </MenuItem>
        ))}
        {columns.length > 0 ? (
          <>
            {moreActions?.length || mobileExport ? <MenuSeparator /> : null}
            <ColumnVisibilityMenu columns={columns} />
          </>
        ) : null}
      </MenuPopup>
    </Menu>
  );
}
