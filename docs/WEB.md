<h1 align="center">Rehoboam Web Dashboard</h1>

<p align="center">
  <b>Frontend cockpit integrated into the Rehoboam package — Calendar, Overview Kanban & Analytics, and 7-Day Rhythm Habits.</b>
</p>

<p align="center">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=11131d">
  <img alt="TypeScript 7" src="https://img.shields.io/badge/TypeScript-7-3178C6?style=flat-square&logo=typescript&logoColor=white">
  <img alt="Vite 8" src="https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white">
  <img alt="Tailwind CSS 4" src="https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white">
  <img alt="Recharts 3" src="https://img.shields.io/badge/Recharts-3-7AA2F7?style=flat-square">
  <img alt="FastAPI" src="https://img.shields.io/badge/FastAPI-0.115%2B-009688?style=flat-square&logo=fastapi&logoColor=white">
</p>

<p align="center">
  <img alt="Rehoboam Showcase" src="../cli/assets/showcase.gif" />
</p>

---

## Overview

The web application lives under `rehoboam/web/` and compiles into `rehoboam/static/` (`emptyOutDir: true`). Both browser users (`http://127.0.0.1:8321`) and the native QtWebEngine window (`rehoboam-app --window`) load the exact same bundle served by `rehoboam/rehoboam_api.py`.

Shared Chrome (`TopBar.tsx`):
- Centered tab switcher (`Calendar` · `Overview` · `Habits`) persisted via `useDashboardTab`.
- Countdown rings pill (`+` button, remaining duration centered inside depletion arc rings, click popover without overlapping native tooltips).
- Live-tracking pupil indicator next to Settings (`lit` with active task/duration tooltip when tracking; `dim` when idle; clicking jumps to `Overview`).

---

## Tabs & Capabilities

### 1. Calendar (`pages/Calendar.tsx`)
- Single-scroll sticky week grid (`sat`–`fri`) aligned with a `56px` time gutter (`scrollbar-gutter: stable`, flush hour labels, `:30` subtle dividers).
- Dual Gregorian + Jalali (`Intl.DateTimeFormat('en-US-u-ca-persian')`) dates across `WeekHeader`, blocks, and `DualDatePicker`.
- Keyboard navigation (`ArrowLeft` / `ArrowRight` via `useWeekArrowNavigation`) guarded against inputs, open menus (`[role="menu"]`), popovers/modals, modifiers, and drags.
- Drag-to-create, move, resize (`15m` snaps), push-to-Kanban linking, reusable week `Schemas` (`Save Week as Schema…` / `Apply`), and opt-in daily quote.

### 2. Overview (`App.tsx` + `components/`)
- **Top Strip:** Compact `TrackingCard` (`NOW TRACKING` hero with **Stop** and **Finish Task** controls) paired beside `TodayPanel` (`Today by group` donut with centered live `TODAY TOTAL` `HH:MM` + `Top tasks today` list).
- **Kanban Board (`BoardView.tsx` + `components/board/`):** Master–detail sidebar group rail (`All Open`, active groups with tabular counts, `Postponed`, and `Done`) paired with a sticky-header task workspace, inline quick-add bar, live filter, hover `▶` / `✎` / `✓` / `⏳` / `↩` actions, inline title rename, multi-select (`click`, `Ctrl/Cmd+click`, `Shift+click`), drag-to-rail moves, right-click context calendar scheduling, and capped `Postponed`/`Done` views (`20` items by default + `Show all (N)` toggle).
- **Analytics:** `HistoryChart` (`7d` / `14d` / `30d` rounded-top Recharts `BarChart` with round snapped Y-axis ticks and zero-minute flat baseline), `Heatmap` (18-week Saturday-start contribution grid), and `DayTimeline` (per-day tracked horizontal bars showing `Xm Ys` under 10 minutes + inline duration edit/delete + completed list).

### 3. Habits (`pages/Habits.tsx` + `components/habits/`)
- **Header & 7-Day Rhythm Ribbon (`RhythmRibbon.tsx`):** Dual-calendar selected date (`Mon, Dec 14 · 23 Azar`), completion fraction, conditional `Today` reset, `←`/`→` week stepping (`useWeekArrowNavigation`, clamped at current week), `+ Add habit` modal trigger, and `sat`–`fri` ribbon cells showing fractions, 3px progress bars, and disabled future days.
- **Tactile Cards (`HabitCard.tsx`):** Header `○ Mark done` / `○ Log <date>` → `✓ Done` toggle for boolean habits; spinnerless `−` / input / `+` stepper with backfill tag for numeric habits; `dir="auto"` titles for LTR/RTL text; interactive monthly grid (today ring vs backfill cyan ring); tabular `Streak`, `Best`, and `Month %` stats; and `7d` trend sparkline on numeric habits only.

---

## Polling & Data Flow

```mermaid
flowchart LR
    API["FastAPI :8321"]
    UI["React SPA\nrehoboam/web/src"]
    LIVE["usePolling(/api/live, 1s)"]
    BOARD["usePolling(/api/board, 20s)"]
    HIST["usePolling(/api/history?days=180, 60s)"]
    CAL["Calendar & Habits on-demand / 60s"]

    API --> LIVE --> UI
    API --> BOARD --> UI
    API --> HIST --> UI
    API --> CAL --> UI
```

Every UI mutation immediately triggers an explicit `refresh()` rather than waiting for the next timer tick, while shared styling uses the Tokyo Night palette tokens in `rehoboam/web/src/index.css` (`--color-bg`, `--color-panel`, `--color-dim`, accent colors).

---

## Development

```bash
# Production build (outputs to rehoboam/static/)
npm --prefix rehoboam/web run build

# Lint (oxlint across rehoboam/web/src/)
npm --prefix rehoboam/web run lint

# Vite HMR dev server (proxies /api -> http://127.0.0.1:${REHOBOAM_PORT:-8321})
npm --prefix rehoboam/web run dev
```

### Frontend Source Map

```text
rehoboam/web/src/
├── App.tsx                  Tab switching, global polling, Overview layout
├── api.ts                   Typed relative fetch wrapper
├── types.ts                 Board, tracking, day/history, and calendar TypeScript contracts
├── index.css                Tailwind v4 theme tokens, scrollbar & spinner utilities
├── hooks/
│   ├── useDashboardTab.ts   Persisted active/startup tab state
│   ├── useFloatingPosition.ts Floating popover clamping
│   ├── usePolling.ts        Interval fetch hook with manual refresh()
│   └── useWeekArrowNavigation.ts Shared ArrowLeft/ArrowRight week navigation hook
├── lib/
│   ├── calendar.ts          sat-fri week math, Jalali formatting, block overlap layout, countdowns
│   ├── format.ts            Group color claims, duration/clock/date helpers
│   └── habits.ts            Habit types, hit predicates, streak calculators
├── components/
│   ├── TopBar.tsx           Global header tabs, countdown rings, live-tracking pupil, settings
│   ├── TrackingCard.tsx     Active session card + Stop / Finish Task actions
│   ├── TodayPanel.tsx       Donut ring with centered TODAY TOTAL + Top tasks today
│   ├── BoardView.tsx        Master-detail Kanban board, batch actions, search, D&D
│   ├── board/               BoardSidebarRail, BoardTaskRow, QuickAddBar
│   ├── HistoryChart.tsx     Daily bar chart with round Y-axis ticks
│   ├── Heatmap.tsx          18-week contribution grid
│   ├── DayTimeline.tsx      Per-day tracked bars & inline editing
│   ├── MiniCalendar.tsx     Day-picker popover
│   ├── Skeleton.tsx         Loading placeholders
│   ├── calendar/            WeekHeader, TimerRing, TimerPopover, TaskPopover, TaskSchemaModal, DualDatePicker, menus
│   └── habits/              RhythmRibbon, HabitCard, AddHabitModal
└── pages/
    ├── Calendar.tsx
    └── Habits.tsx
```
