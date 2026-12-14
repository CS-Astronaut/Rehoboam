import { useCallback, useEffect, useRef, useState } from 'react'

interface PollResult<T> {
  data: T | null
  error: string | null
  /** Date.now() at which `data` was fetched */
  fetchedAt: number | null
  /** Triggers an immediate refetch (does not reset the interval). */
  refresh: () => void
}

/**
 * Polls via `fetcher` every `intervalMs` with a non-overlapping setTimeout
 * chain. `deps` works like a useEffect dependency list: changing values
 * restart the cycle and fetch immediately. Never throws; failures surface
 * via `error` while the last good `data` stays available.
 */
export function usePolling<T>(
  fetcher: () => Promise<T>,
  intervalMs: number,
  deps: unknown[] = [],
): PollResult<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fetchedAt, setFetchedAt] = useState<number | null>(null)

  const tickRef = useRef(0)
  const wakeRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const myTick = ++tickRef.current

    const run = () => {
      if (!alive || tickRef.current !== myTick) return
      fetcher()
        .then((result) => {
          if (!alive || tickRef.current !== myTick) return
          setData(result)
          setError(null)
          setFetchedAt(Date.now())
        })
        .catch((e: unknown) => {
          if (!alive || tickRef.current !== myTick) return
          setError(e instanceof Error ? e.message : String(e))
        })
        .finally(() => {
          timer = setTimeout(run, intervalMs)
        })
    }

    wakeRef.current = () => {
      clearTimeout(timer)
      run()
    }

    run()
    return () => {
      alive = false
      clearTimeout(timer)
      wakeRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs, ...deps])

  const refresh = useCallback(() => {
    wakeRef.current?.()
  }, [])

  return { data, error, fetchedAt, refresh }
}
