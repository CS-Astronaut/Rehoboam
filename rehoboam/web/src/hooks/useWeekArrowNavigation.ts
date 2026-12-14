import { useEffect } from 'react'

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  return target.closest('[contenteditable="true"]') !== null
}

interface Options {
  /** Guard evaluated lazily on keydown so active modals/menus/drags can block navigation. */
  disabled?: () => boolean
  onPrev: () => void
  onNext: () => void
}

/** Bind unmodified Left/Right arrow keys to week stepping while active. */
export function useWeekArrowNavigation({ disabled, onPrev, onNext }: Options): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      if (
        disabled?.() ||
        isEditableTarget(event.target) ||
        document.querySelector('[role="menu"], [role="dialog"]') !== null
      ) {
        return
      }
      event.preventDefault()
      if (event.key === 'ArrowLeft') onPrev()
      else onNext()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [disabled, onPrev, onNext])
}
