import { useCallback, useState } from 'react'

export type Tab = 'calendar' | 'overview' | 'habits'

export const DASHBOARD_TABS: { key: Tab; label: string; short: string }[] = [
  { key: 'calendar', label: 'Calendar', short: 'Cal' },
  { key: 'overview', label: 'Overview', short: 'Ovw' },
  { key: 'habits', label: 'Habits', short: 'Hab' },
]

const DEFAULT_TAB_KEY = 'rehoboam:default-tab'

function isTab(value: string | null): value is Tab {
  return value === 'calendar' || value === 'overview' || value === 'habits'
}

export function readStartupTab(): Tab {
  try {
    const stored = localStorage.getItem(DEFAULT_TAB_KEY)
    if (isTab(stored)) return stored
  } catch {
    // localStorage can be unavailable in restricted browsing modes
  }
  return 'calendar'
}

export function useDashboardTab() {
  const [tab, setTab] = useState<Tab>(readStartupTab)
  const [startupTab, setStartupTabState] = useState<Tab>(readStartupTab)

  const setStartupTab = useCallback((next: Tab) => {
    setStartupTabState(next)
    try {
      localStorage.setItem(DEFAULT_TAB_KEY, next)
    } catch {
      // ignore storage failures; the in-memory choice still applies
    }
  }, [])

  return { tab, setTab, startupTab, setStartupTab }
}
