import { useState } from "react";
import { Search } from "lucide-react";

export interface PaletteCommand {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly onRun: () => void;
}

export function CommandPalette({
  open,
  commands,
  onClose,
}: {
  readonly open: boolean;
  readonly commands: readonly PaletteCommand[];
  readonly onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  if (!open) return null;

  const trimmed = query.trim().toLowerCase();
  const filtered = commands.filter(
    (cmd) =>
      trimmed.length === 0 ||
      cmd.label.toLowerCase().includes(trimmed) ||
      cmd.group.toLowerCase().includes(trimmed),
  );

  return (
    <div
      role="dialog"
      aria-label="Command Palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/25 pt-24 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_24px_64px_rgba(15,23,42,0.16)]">
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3">
          <Search className="h-4 w-4 text-slate-400" aria-hidden="true" />
          <input
            aria-label="Filter commands"
            autoFocus
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            placeholder="Jump to workspace, tool, or action..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button
            type="button"
            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
            onClick={onClose}
          >
            Esc
          </button>
        </div>
        <ul className="max-h-72 overflow-y-auto p-2">
          {filtered.map((cmd) => (
            <li key={cmd.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm text-slate-700 transition hover:bg-slate-100/90 hover:text-slate-950"
                onClick={() => {
                  cmd.onRun();
                  setQuery("");
                  onClose();
                }}
              >
                <span className="font-medium">{cmd.label}</span>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                  {cmd.group}
                </span>
              </button>
            </li>
          ))}
          {filtered.length === 0 && (
            <li className="px-3 py-6 text-center text-xs text-slate-400">
              No matching commands.
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
