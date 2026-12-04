import { useMemo, useRef, type KeyboardEvent } from "react";

export interface YamlCodeEditorProps {
  readonly value: string;
  readonly onChange: (nextValue: string) => void;
  readonly readOnly?: boolean;
  readonly testMode?: boolean;
  readonly theme?: "light" | "dark";
  readonly ariaLabel?: string;
  readonly highlightedLines?: ReadonlySet<number>;
}

/**
 * Local-first, zero-CDN YAML/code editor with synchronized line numbers
 * and soft 2-space indentation. Works identically in browsers (under strict CSP)
 * and jsdom test environments.
 */
export function YamlCodeEditor({
  value,
  onChange,
  readOnly = false,
  theme = "light",
  ariaLabel = "robot.yaml editor",
  highlightedLines,
}: YamlCodeEditorProps) {
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const lineCount = useMemo(() => Math.max(1, value.split("\n").length), [value]);
  const isDark = theme === "dark";

  function handleScroll() {
    if (gutterRef.current && textareaRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (readOnly || event.key !== "Tab") return;
    event.preventDefault();
    const target = event.currentTarget;
    const start = target.selectionStart;
    const end = target.selectionEnd;
    const next = `${value.slice(0, start)}  ${value.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.selectionStart = start + 2;
        textareaRef.current.selectionEnd = start + 2;
      }
    });
  }

  return (
    <div
      className={`flex h-full w-full overflow-hidden ${
        isDark ? "bg-[#0d1117] text-slate-100" : "bg-white text-slate-900"
      }`}
    >
      <div
        ref={gutterRef}
        aria-hidden="true"
        className={`w-12 shrink-0 select-none overflow-hidden border-r py-3.5 pr-3 text-right font-mono text-xs leading-6 ${
          isDark
            ? "border-slate-800/80 bg-[#0d1117] text-slate-500"
            : "border-slate-200/80 bg-slate-50/90 text-slate-400"
        }`}
      >
        {Array.from({ length: lineCount }, (_, index) => {
          const lineNumber = index + 1;
          const matched = highlightedLines?.has(lineNumber) ?? false;
          return (
            <div
              key={lineNumber}
              className={
                matched
                  ? isDark
                    ? "font-semibold text-amber-300"
                    : "font-semibold text-blue-600"
                  : undefined
              }
            >
              {lineNumber}
            </div>
          );
        })}
      </div>
      <textarea
        ref={textareaRef}
        aria-label={ariaLabel}
        className={`h-full w-full resize-none px-4 py-3.5 font-mono text-[13px] leading-6 focus:outline-none ${
          isDark
            ? "bg-[#0d1117] text-slate-100 placeholder:text-slate-500 selection:bg-blue-500/35"
            : "bg-white text-slate-800 placeholder:text-slate-400"
        }`}
        readOnly={readOnly}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        value={value}
        onScroll={handleScroll}
        onKeyDown={handleKeyDown}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
