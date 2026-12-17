import { groupColor } from '../../lib/format'
import {
  groupViewKey,
  RAIL_ALL,
  RAIL_DONE,
  RAIL_POSTPONED,
  type RailGroupItem,
  type RailView,
} from './rail'

interface Props {
  activeView: RailView
  onSelectView: (view: RailView) => void
  railGroups: RailGroupItem[]
  allOpenCount: number
  postponedCount: number
  doneCount: number
  dragOverKey: string | null
  isDragging: boolean
  onDragOverTarget: (targetKey: string, e: React.DragEvent) => void
  onDragLeaveTarget: (targetKey: string) => void
  onDropTarget: (targetKey: string, e: React.DragEvent) => void
}

export function BoardSidebarRail({
  activeView,
  onSelectView,
  railGroups,
  allOpenCount,
  postponedCount,
  doneCount,
  dragOverKey,
  isDragging,
  onDragOverTarget,
  onDragLeaveTarget,
  onDropTarget,
}: Props) {
  return (
    <aside
      aria-label="Board groups and views"
      className="scrollbar-stable max-h-36 w-full shrink-0 overflow-y-auto border-b border-line/70 bg-bg-deep/40 p-2 md:max-h-none md:w-52 md:border-r md:border-b-0"
    >
      <nav className="space-y-0.5">
        <button
          type="button"
          onClick={() => onSelectView(RAIL_ALL)}
          aria-current={activeView === RAIL_ALL ? 'page' : undefined}
          className={`flex w-full items-center gap-2 rounded-md border-l-2 px-2.5 py-1.5 text-left text-xs transition-colors ${
            activeView === RAIL_ALL
              ? 'border-l-blue bg-panel-hover font-medium text-fg'
              : 'border-l-transparent text-fg/85 hover:bg-panel/70 hover:text-fg'
          }`}
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-blue/80" />
          <span className="min-w-0 flex-1 truncate">All Open</span>
          <span className="font-mono text-[11px] tabular-nums text-dim">
            {allOpenCount}
          </span>
        </button>

        <p className="px-2.5 pt-2.5 pb-1 text-[10px] font-semibold tracking-widest text-dim uppercase">
          Groups
        </p>

        <div className="space-y-0.5">
          {railGroups.map(({ group, openCount }) => {
            const viewKey = groupViewKey(group.name)
            const targetKey = String(group.id)
            const isSelected =
              activeView.toLowerCase() === viewKey.toLowerCase()
            const isOver = dragOverKey === targetKey
            const isEmpty = openCount === 0

            return (
              <button
                key={group.id}
                type="button"
                onClick={() => onSelectView(viewKey)}
                onDragOver={(e) => onDragOverTarget(targetKey, e)}
                onDragLeave={() => onDragLeaveTarget(targetKey)}
                onDrop={(e) => onDropTarget(targetKey, e)}
                aria-current={isSelected ? 'page' : undefined}
                className={`flex w-full items-center gap-2 rounded-md border border-l-2 px-2.5 py-1.5 text-left text-xs transition-colors ${
                  isOver
                    ? 'border-blue border-l-blue bg-blue/15 text-fg'
                    : isSelected
                      ? 'border-line/70 border-l-blue bg-panel-hover font-medium text-fg'
                      : isDragging
                        ? 'border-dashed border-line/50 border-l-transparent hover:border-blue/50 hover:bg-panel/60'
                        : 'border-transparent border-l-transparent hover:bg-panel/70'
                } ${!isOver && !isSelected && isEmpty ? 'text-dim' : 'text-fg'}`}
              >
                <span
                  className="pointer-events-none h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: groupColor(group.name),
                    opacity: isEmpty && !isSelected && !isOver ? 0.45 : 1,
                  }}
                />
                <span className="pointer-events-none min-w-0 flex-1 truncate">
                  {group.name}
                </span>
                <span
                  className={`pointer-events-none font-mono text-[11px] tabular-nums ${
                    isEmpty && !isSelected ? 'text-dim/60' : 'text-dim'
                  }`}
                >
                  {openCount}
                </span>
              </button>
            )
          })}
        </div>

        <div className="my-2 border-t border-line/70" />

        <button
          type="button"
          onClick={() => onSelectView(RAIL_POSTPONED)}
          onDragOver={(e) => onDragOverTarget(RAIL_POSTPONED, e)}
          onDragLeave={() => onDragLeaveTarget(RAIL_POSTPONED)}
          onDrop={(e) => onDropTarget(RAIL_POSTPONED, e)}
          aria-current={activeView === RAIL_POSTPONED ? 'page' : undefined}
          className={`flex w-full items-center gap-2 rounded-md border border-l-2 px-2.5 py-1.5 text-left text-xs transition-colors ${
            dragOverKey === RAIL_POSTPONED
              ? 'border-yellow border-l-yellow bg-yellow/15 text-fg'
              : activeView === RAIL_POSTPONED
                ? 'border-line/70 border-l-yellow bg-panel-hover font-medium text-fg'
                : isDragging
                  ? 'border-dashed border-line/50 border-l-transparent text-fg/85 hover:border-yellow/60 hover:bg-panel/60'
                  : 'border-transparent border-l-transparent text-fg/85 hover:bg-panel/70 hover:text-fg'
          }`}
        >
          <span className="pointer-events-none shrink-0 text-xs text-yellow">
            ⏳
          </span>
          <span className="pointer-events-none min-w-0 flex-1 truncate">
            Postponed
          </span>
          <span className="pointer-events-none font-mono text-[11px] tabular-nums text-dim">
            {postponedCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectView(RAIL_DONE)}
          onDragOver={(e) => onDragOverTarget(RAIL_DONE, e)}
          onDragLeave={() => onDragLeaveTarget(RAIL_DONE)}
          onDrop={(e) => onDropTarget(RAIL_DONE, e)}
          aria-current={activeView === RAIL_DONE ? 'page' : undefined}
          className={`flex w-full items-center gap-2 rounded-md border border-l-2 px-2.5 py-1.5 text-left text-xs transition-colors ${
            dragOverKey === RAIL_DONE
              ? 'border-green border-l-green bg-green/15 text-fg'
              : activeView === RAIL_DONE
                ? 'border-line/70 border-l-green bg-panel-hover font-medium text-fg'
                : isDragging
                  ? 'border-dashed border-line/50 border-l-transparent text-fg/85 hover:border-green/60 hover:bg-panel/60'
                  : 'border-transparent border-l-transparent text-fg/85 hover:bg-panel/70 hover:text-fg'
          }`}
        >
          <span className="pointer-events-none shrink-0 text-xs font-semibold text-green">
            ✓
          </span>
          <span className="pointer-events-none min-w-0 flex-1 truncate">
            Done
          </span>
          <span className="pointer-events-none font-mono text-[11px] tabular-nums text-dim">
            {doneCount}
          </span>
        </button>
      </nav>
    </aside>
  )
}
