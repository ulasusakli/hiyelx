import { useMemo, useRef, type KeyboardEvent } from "react";

export interface YamlCodeEditorProps {
  readonly value: string;
  readonly onChange: (nextValue: string) => void;
  readonly readOnly?: boolean;
  readonly testMode?: boolean;
}

/**
 * Local-first, zero-CDN Light Mode YAML/code editor with synchronized line numbers
 * and soft 2-space indentation. Works identically in browsers (under strict CSP)
 * and jsdom test environments.
 */
export function YamlCodeEditor({
  value,
  onChange,
  readOnly = false,
}: YamlCodeEditorProps) {
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const lineCount = useMemo(() => Math.max(1, value.split("\n").length), [value]);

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
    <div className="flex h-full w-full overflow-hidden bg-white text-slate-900">
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="w-12 shrink-0 select-none overflow-hidden border-r border-slate-200/80 bg-slate-50/90 py-3.5 pr-3 text-right font-mono text-xs leading-6 text-slate-400"
      >
        {Array.from({ length: lineCount }, (_, index) => (
          <div key={index + 1}>{index + 1}</div>
        ))}
      </div>
      <textarea
        ref={textareaRef}
        aria-label="robot.yaml editor"
        className="h-full w-full resize-none bg-white px-4 py-3.5 font-mono text-[13px] leading-6 text-slate-800 placeholder:text-slate-400 focus:outline-none"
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
