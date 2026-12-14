import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import {
  floatingPlacement,
  type FloatingPoint,
} from '../lib/calendar'

export function useFloatingPosition(anchor: FloatingPoint, gap = 12) {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState(() =>
    floatingPlacement(anchor, 0, 0, gap),
  )

  const update = useCallback(() => {
    const element = ref.current
    if (!element) return
    const rect = element.getBoundingClientRect()
    const width = rect.width || element.offsetWidth
    const height = rect.height || element.offsetHeight
    const next = floatingPlacement(anchor, width, height, gap)
    setPosition((current) =>
      current.left === next.left && current.top === next.top ? current : next,
    )
  }, [anchor, gap])

  useLayoutEffect(() => {
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    window.visualViewport?.addEventListener('resize', update)
    window.visualViewport?.addEventListener('scroll', update)

    const element = ref.current
    const observer =
      element && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(update)
        : null
    if (element && observer) observer.observe(element)

    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
      window.visualViewport?.removeEventListener('resize', update)
      window.visualViewport?.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }, [update])

  return { ref, position, update }
}
