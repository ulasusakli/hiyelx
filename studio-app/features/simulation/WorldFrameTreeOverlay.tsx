import { useState } from "react";
import {
  Box,
  ChevronDown,
  ChevronRight,
  Compass,
  Eye,
  EyeOff,
  Sliders,
} from "lucide-react";
import type { FrameTreeBranch } from "@hiyelx/kinematics-engine";

interface WorldFrameTreeOverlayProps {
  readonly branches: readonly FrameTreeBranch[];
  readonly hiddenIds: ReadonlySet<string>;
  readonly selectedId: string | null;
  readonly onToggleVisibility: (id: string) => void;
  readonly onSelectFrame: (id: string | null) => void;
  readonly onEditFrame?: (id: string) => void;
}

function formatOffsetShort(mm: readonly [number, number, number]): string | null {
  const parts: string[] = [];
  if (mm[0] !== 0) parts.push(`x:${mm[0] > 0 ? "+" : ""}${mm[0]}`);
  if (mm[1] !== 0) parts.push(`y:${mm[1] > 0 ? "+" : ""}${mm[1]}`);
  if (mm[2] !== 0) parts.push(`z:${mm[2] > 0 ? "+" : ""}${mm[2]}`);
  return parts.length > 0 ? `${parts.join(" ")} mm` : null;
}

function FrameBranchRow({
  branch,
  depth,
  hiddenIds,
  selectedId,
  collapsed,
  onToggleCollapse,
  onToggleVisibility,
  onSelectFrame,
  onEditFrame,
}: {
  readonly branch: FrameTreeBranch;
  readonly depth: number;
  readonly hiddenIds: ReadonlySet<string>;
  readonly selectedId: string | null;
  readonly collapsed: ReadonlySet<string>;
  readonly onToggleCollapse: (id: string) => void;
  readonly onToggleVisibility: (id: string) => void;
  readonly onSelectFrame: (id: string | null) => void;
  readonly onEditFrame?: (id: string) => void;
}) {
  const hasChildren = branch.children.length > 0;
  const isCollapsed = collapsed.has(branch.id);
  const isHidden = hiddenIds.has(branch.id);
  const isSelected = selectedId === branch.id;
  const offsetText = formatOffsetShort(branch.localTranslationMm);

  return (
    <div role="treeitem" aria-expanded={hasChildren ? !isCollapsed : undefined}>
      <div
        style={{ paddingLeft: `${8 + depth * 14}px` }}
        className={`group flex items-center justify-between gap-1 rounded-lg py-1 pr-1.5 text-[11px] transition ${
          isSelected
            ? "bg-indigo-50 text-indigo-950 ring-1 ring-indigo-200"
            : "text-slate-700 hover:bg-slate-100/80"
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1">
          {hasChildren ? (
            <button
              type="button"
              aria-label={isCollapsed ? `Expand ${branch.id}` : `Collapse ${branch.id}`}
              onClick={() => onToggleCollapse(branch.id)}
              className="rounded p-0.5 text-slate-400 hover:text-slate-800"
            >
              {isCollapsed ? (
                <ChevronRight className="h-3 w-3" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              )}
            </button>
          ) : (
            <span className="inline-block w-4 shrink-0 text-center font-mono text-[9px] text-slate-300">
              ·
            </span>
          )}

          <button
            type="button"
            onClick={() => onSelectFrame(isSelected ? null : branch.id)}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          >
            <span
              className={`truncate font-mono text-[11px] font-semibold ${
                isHidden ? "text-slate-400 line-through" : "text-slate-900"
              }`}
            >
              {branch.id}
            </span>
            {offsetText && (
              <span className="shrink-0 rounded bg-indigo-100/80 px-1 py-0.5 font-mono text-[9px] text-indigo-700">
                {offsetText}
              </span>
            )}
            {branch.hasGeometry && (
              <Box className="h-2.5 w-2.5 shrink-0 text-cyan-600" aria-label="Has collision geometry" />
            )}
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {onEditFrame && isSelected && (
            <button
              type="button"
              aria-label={`Edit frame for ${branch.id}`}
              title={`Edit Frame JSON / Form for ${branch.id}`}
              onClick={() => onEditFrame(branch.id)}
              className="rounded p-0.5 text-indigo-600 transition hover:bg-indigo-100"
            >
              <Sliders className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            aria-label={isHidden ? `Show ${branch.id} in 3D Scene` : `Hide ${branch.id} in 3D Scene`}
            onClick={() => onToggleVisibility(branch.id)}
            className="rounded p-0.5 text-slate-400 transition hover:bg-white hover:text-slate-800"
          >
            {isHidden ? (
              <EyeOff className="h-3 w-3 text-slate-400" aria-hidden="true" />
            ) : (
              <Eye className="h-3 w-3" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {hasChildren && !isCollapsed && (
        <div role="group">
          {branch.children.map((child) => (
            <FrameBranchRow
              key={child.id}
              branch={child}
              depth={depth + 1}
              hiddenIds={hiddenIds}
              selectedId={selectedId}
              collapsed={collapsed}
              onToggleCollapse={onToggleCollapse}
              onToggleVisibility={onToggleVisibility}
              onSelectFrame={onSelectFrame}
              {...(onEditFrame ? { onEditFrame } : {})}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Viam-inspired top-left World Frame Tree overlay rendered inside the 3D Scene.
 * Displays exact hierarchical World -> Parent -> Child component relationships with live visibility toggles.
 */
export function WorldFrameTreeOverlay({
  branches,
  hiddenIds,
  selectedId,
  onToggleVisibility,
  onSelectFrame,
  onEditFrame,
}: WorldFrameTreeOverlayProps) {
  const [expanded, setExpanded] = useState(true);
  const [collapsedNodes, setCollapsedNodes] = useState<ReadonlySet<string>>(new Set());

  function toggleNodeCollapse(id: string) {
    setCollapsedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <aside
      aria-label="World Frame Tree"
      className="pointer-events-auto w-[216px] overflow-hidden rounded-2xl border border-slate-200/90 bg-white/94 shadow-sm backdrop-blur-xl"
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 text-left transition hover:bg-slate-50/70"
      >
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-900">
          <Compass className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
          World
        </span>
        <span className="inline-flex items-center gap-1 font-mono text-[9.5px] text-slate-400">
          {branches.length} root
          {expanded ? (
            <ChevronDown className="h-3 w-3" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3 w-3" aria-hidden="true" />
          )}
        </span>
      </button>

      {expanded && (
        <div role="tree" aria-label="3D Scene World Hierarchy" className="max-h-[240px] overflow-y-auto p-1.5">
          {branches.length === 0 ? (
            <p className="px-2 py-3 text-[11px] text-slate-400">No objects displayed</p>
          ) : (
            branches.map((branch) => (
              <FrameBranchRow
                key={branch.id}
                branch={branch}
                depth={0}
                hiddenIds={hiddenIds}
                selectedId={selectedId}
                collapsed={collapsedNodes}
                onToggleCollapse={toggleNodeCollapse}
                onToggleVisibility={onToggleVisibility}
                onSelectFrame={onSelectFrame}
                {...(onEditFrame ? { onEditFrame } : {})}
              />
            ))
          )}
        </div>
      )}
    </aside>
  );
}
