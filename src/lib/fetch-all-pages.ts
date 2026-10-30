export type PageResult<T> = {
  page: T[];
  continueCursor: string;
  isDone: boolean;
};

export async function fetchAllPages<T>(
  fetchPage: (cursor: string | null) => Promise<PageResult<T>>,
  onPage?: (rows: T[]) => void,
): Promise<T[]> {
  const rows: T[] = [];
  let cursor: string | null = null;
  let isDone = false;

  while (!isDone) {
    const result = await fetchPage(cursor);
    rows.push(...result.page);
    onPage?.(rows);
    cursor = result.continueCursor;
    isDone = result.isDone;
  }

  return rows;
}
