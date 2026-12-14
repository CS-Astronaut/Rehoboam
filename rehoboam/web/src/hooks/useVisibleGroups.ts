import { useCallback, useEffect, useState } from 'react'

const KEY = 'rehoboam.board.visible-groups'

function load(): number[] | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) && parsed.every((v) => typeof v === 'number')
      ? parsed
      : null
  } catch {
    return null
  }
}

/**
 * Persisted selection of visible board group ids. `null` means "everything"
 * until an explicit choice is made; newly created groups default to visible.
 */
export function useVisibleGroups(allIds: number[]) {
  const [selected, setSelected] = useState<number[] | null>(null)

  useEffect(() => {
    setSelected(load())
  }, [])

  const toggle = useCallback((id: number) => {
    setSelected((prev) => {
      const current =
        prev ?? load() ?? []
      // first explicit click on "all visible" state hides just that one group
      const next =
        prev === null
          ? [...allIds.filter((x) => x !== id)]
          : current.includes(id)
            ? current.filter((x) => x !== id)
            : [...current, id]
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {
        /* private mode etc. — selection just won't persist */
      }
      return next
    })
  }, [allIds])

  const isVisible = useCallback(
    (id: number) => selected === null || selected.includes(id),
    [selected],
  )

  return { selected, isVisible, toggle }
}
