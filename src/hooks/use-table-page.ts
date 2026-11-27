import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type {
  DefaultFunctionArgs,
  FunctionReference,
  PaginationOptions,
  PaginationResult,
} from "convex/server";
import { TABLE_PAGE_SIZE } from "@/shared/table-page";

type PageQuery<Row> = {
  gcTime?: number;
  queryKey: readonly [
    "convexQuery",
    FunctionReference<"query", "public", DefaultFunctionArgs, PaginationResult<Row>>,
    unknown,
  ];
};

type CursorStack = { resetKey: string; cursors: (string | null)[] };

const FIRST_PAGE: (string | null)[] = [null];

export const EMPTY_TABLE_ROWS: never[] = [];

export function useTablePage<Row>({
  resetKey,
  keepEmptyPages = false,
  query,
}: {
  resetKey: string;
  keepEmptyPages?: boolean;
  query: (paginationOpts: PaginationOptions) => PageQuery<Row>;
}) {
  const [stack, setStack] = useState<CursorStack>({ resetKey, cursors: FIRST_PAGE });

  if (stack.resetKey !== resetKey) setStack({ resetKey, cursors: FIRST_PAGE });

  const cursors = stack.resetKey === resetKey ? stack.cursors : FIRST_PAGE;
  const pageIndex = cursors.length - 1;

  const { queryKey, gcTime = 0 } = query({
    numItems: TABLE_PAGE_SIZE,
    cursor: cursors[pageIndex] ?? null,
  });

  const { data, isPlaceholderData } = useQuery<PaginationResult<Row>>({
    queryKey,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime,
    placeholderData: keepPreviousData,
  });

  const settled = data !== undefined && !isPlaceholderData;
  const previous = () => setStack({ resetKey, cursors: cursors.slice(0, -1) });

  if (!keepEmptyPages && settled && data.page.length === 0 && data.isDone && pageIndex > 0) {
    previous();
  }

  return {
    rows: data?.page,
    pageNumber: pageIndex + 1,
    canPrevious: settled && pageIndex > 0,
    canNext: settled && !data.isDone,
    previous,
    next: () => {
      if (settled) setStack({ resetKey, cursors: [...cursors, data.continueCursor] });
    },
  };
}
