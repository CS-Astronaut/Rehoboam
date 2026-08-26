import { useEffect, useRef, useState } from 'react'

interface PollResult<T> {
  data: T | null
  error: string | null
  /** Date.now() at which `data` was fetched */
  fetchedAt: number | null
}

/**
 * Polls `url` every `intervalMs` with a non-overlapping setTimeout chain.
 * Never throws; failures surface via `error` while the last good `data`
 * stays available.
 */
export function usePolling<T>(
  fetcher: () => Promise<T>,
  intervalMs: number,
): PollResult<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fetchedAt, setFetchedAt] = useState<number | null>(null)

  const tickRef = useRef(0)

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const myTick = ++tickRef.current

    async function run() {
      if (!alive || tickRef.current !== myTick) return
      try {
        const result = await fetcher()
        if (!alive || tickRef.current !== myTick) return
        setData(result)
        setError(null)
        setFetchedAt(Date.now())
      } catch (e) {
        if (!alive || tickRef.current !== myTick) return
        setError(e instanceof Error ? e.message : String(e))
      }
      timer = setTimeout(run, intervalMs)
    }

    run()
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs, tickRef])

  return { data, error, fetchedAt }
}
