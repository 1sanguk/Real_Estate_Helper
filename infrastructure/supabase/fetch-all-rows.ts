/** Supabase(PostgREST)는 한 번에 최대 1000행만 돌려주므로 전체가 필요하면 나눠 읽는다. */
export const SUPABASE_PAGE_SIZE = 1000;

type PageResult<Row> = PromiseLike<{ data: Row[] | null; error: unknown }>;

/**
 * `fetchPage(from, to)`가 돌려주는 구간을 이어 붙여 전체 행을 모은다.
 * 정렬 기준이 고정된 쿼리를 넘겨야 페이지 사이에 행이 빠지거나 겹치지 않는다.
 */
export async function fetchAllRows<Row>(
  fetchPage: (from: number, to: number) => PageResult<Row>,
  pageSize = SUPABASE_PAGE_SIZE,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) throw error;
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}
