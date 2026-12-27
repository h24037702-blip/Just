// PostgREST range pagination, with the server's exact count when available.
// Use a stable order (unique final tie breaker) and the actual number received,
// since the project's max_rows can be lower than the requested page size.
export type PagedResponse<T> = { data: T[] | null; error: unknown; count?: number | null }
export const collectPagedRows = async <T>(
  fetchPage: (from: number, to: number, includeCount: boolean) => PromiseLike<PagedResponse<T>>,
  options: { pageSize?: number; key?: (row: T) => string; maxRows?: number } = {},
): Promise<{ rows: T[]; total: number | null; reachedCap: boolean }> => {
  const pageSize = Math.min(1000, Math.max(1, Math.floor(options.pageSize ?? 500)))
  const cap = options.maxRows === undefined ? Infinity : Math.max(1, Math.floor(options.maxRows))
  const rows: T[] = []
  const seen = new Set<string>()
  let total: number | null = null
  let offset = 0
  while (offset < cap) {
    const count = Math.min(pageSize, cap - offset)
    const result = await fetchPage(offset, offset + count - 1, offset === 0)
    if (result.error) throw result.error
    if (offset === 0 && typeof result.count === 'number' && Number.isSafeInteger(result.count) && result.count >= 0) total = result.count
    if (!Array.isArray(result.data)) throw new Error('分页读取未返回有效的数据列表')
    const page = result.data
    if (page.length > count) throw new Error('分页接口返回了超过请求范围的记录')
    if (page.length === 0) {
      if (total !== null && offset < Math.min(total, cap)) throw new Error('分页读取未达到预期记录数量，数据可能已变化，请重试。')
      return { rows, total, reachedCap: false }
    }
    for (const row of page) {
      if (options.key) {
        const id = options.key(row)
        if (!id || seen.has(id)) throw new Error('分页读取出现重复或无效记录，数据可能已变化，请重试。')
        seen.add(id)
      }
      rows.push(row)
    }
    offset += page.length
    if (total !== null && offset >= total) {
      if (offset !== total) throw new Error('分页读取期间记录数量发生变化，请重试。')
      return { rows, total, reachedCap: false }
    }
    // Without a trustworthy count, even a short page may be the server cap.
    // Continue by the number received until an empty page, never silently stop.
  }
  return { rows, total, reachedCap: total === null || total > rows.length }
}

export const readAllPages = async <T>(
  fetchPage: (from: number, to: number, includeCount: boolean) => PromiseLike<PagedResponse<T>>,
  options: { pageSize?: number; key?: (row: T) => string } = {},
): Promise<T[]> => (await collectPagedRows(fetchPage, options)).rows
