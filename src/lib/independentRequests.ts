// Independent settled results, analogous to TanStack Query parallel queries.
// Rejections are reported per source, without hiding successful sources.
export const runIndependentRequests = async <K extends string, T>(
  keys: readonly K[],
  request: (key: K) => Promise<T>,
  settle: (key: K, result: PromiseSettledResult<T>) => void,
): Promise<void> => {
  await Promise.allSettled(keys.map(async key => {
    let result: PromiseSettledResult<T>
    try { result = { status: 'fulfilled', value: await request(key) } }
    catch (reason) { result = { status: 'rejected', reason } }
    settle(key, result)
  }))
}

export const withRequestDeadline = async <T>(work: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> => {
  if (signal?.aborted) throw signal.reason
  let timeout: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error('请求超时')), ms)
      if (signal) {
        onAbort = () => reject(signal.reason)
        signal.addEventListener('abort', onAbort, { once: true })
        if (signal.aborted) onAbort()
      }
    })])
  } finally {
    if (timeout !== undefined) clearTimeout(timeout)
    if (onAbort) signal?.removeEventListener('abort', onAbort)
  }
}
