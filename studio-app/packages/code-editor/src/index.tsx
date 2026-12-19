import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

export type CodeEditorLanguage = "yaml" | "xml" | "json" | "python" | "plain";

export interface YamlCodeEditorProps {
  readonly value: string;
  readonly onChange: (nextValue: string) => void;
  readonly readOnly?: boolean;
  readonly testMode?: boolean;
  readonly theme?: "light" | "dark";
  readonly language?: CodeEditorLanguage;
  readonly ariaLabel?: string;
  readonly placeholder?: string;
  readonly highlightedLines?: ReadonlySet<number>;
  readonly errorLines?: ReadonlySet<number>;
  readonly onSave?: () => void;
  readonly minHeightClass?: string;
}

interface Palette {
  readonly comment: string;
  readonly key: string;
  readonly string: string;
  readonly number: string;
  readonly keyword: string;
  readonly punct: string;
  readonly tag: string;
  readonly attr: string;
  readonly plain: string;
}

const LIGHT_PALETTE: Palette = {
  comment: "text-slate-400 italic",
  key: "text-[#1d4ed8] font-medium",
  string: "text-[#047857]",
  number: "text-[#b45309]",
  keyword: "text-[#6d28d9] font-medium",
  punct: "text-slate-400",
  tag: "text-[#1d4ed8] font-medium",
  attr: "text-[#6d28d9]",
  plain: "text-[#111317]",
};

const DARK_PALETTE: Palette = {
  comment: "text-slate-500 italic",
  key: "text-sky-300",
  string: "text-emerald-300",
  number: "text-amber-300",
  keyword: "text-violet-300",
  punct: "text-slate-500",
  tag: "text-sky-300",
  attr: "text-violet-300",
  plain: "text-slate-100",
};

const PYTHON_KEYWORDS = new Set([
  "and",
  "as",
  "assert",
  "async",
  "await",
  "break",
  "class",
  "continue",
  "def",
  "del",
  "elif",
  "else",
  "except",
  "False",
  "finally",
  "for",
  "from",
  "if",
  "import",
  "in",
  "is",
  "lambda",
  "None",
  "not",
  "or",
  "pass",
  "raise",
  "return",
  "True",
  "try",
  "while",
  "with",
  "yield",
]);

function highlightScalar(text: string, p: Palette, keyPrefix: string): ReactNode {
  const trimmed = text.trim();
  if (!trimmed) return text;
  const leading = text.slice(0, text.indexOf(trimmed));
  const trailing = text.slice(text.indexOf(trimmed) + trimmed.length);

  // Split inline trailing YAML comment (preceded by whitespace)
  const commentIdx = trimmed.search(/\s+#/);
  if (
    commentIdx !== -1 &&
    !trimmed.startsWith('"') &&
    !trimmed.startsWith("'")
  ) {
    const valPart = trimmed.slice(0, commentIdx);
    const commentPart = trimmed.slice(commentIdx);
    return (
      <>
        {leading}
        {highlightScalar(valPart, p, `${keyPrefix}-v`)}
        <span className={p.comment}>{commentPart}</span>
        {trailing}
      </>
    );
  }

  let cls = p.plain;
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    cls = p.string;
  } else if (/^(true|false|null|~)$/i.test(trimmed)) {
    cls = p.keyword;
  } else if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(trimmed)) {
    cls = p.number;
  } else if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    cls = p.number;
  } else if (trimmed.startsWith("#")) {
    cls = p.comment;
  } else if (!trimmed.includes(":") && trimmed !== "|" && trimmed !== ">") {
    cls = p.string;
  }

  return (
    <>
      {leading}
      <span key={keyPrefix} className={cls}>
        {trimmed}
      </span>
      {trailing}
    </>
  );
}

function tokenizeXmlLine(line: string, p: Palette, lineIdx: number): ReactNode {
  const trimmed = line.trim();
  if (trimmed.startsWith("<!--")) {
    return <span className={p.comment}>{line}</span>;
  }
  const tokens: ReactNode[] = [];
  const regex = /(<\/?[\w:.-]+|[/?]?>|[\w:.-]+(?==)|="[^"]*"|='[^']*')/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let k = 0;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > last) {
      tokens.push(line.slice(last, match.index));
    }
    const tok = match[0];
    if (tok.startsWith("<")) {
      tokens.push(
        <span key={`${lineIdx}-${k++}`} className={p.tag}>
          {tok}
        </span>,
      );
    } else if (tok === ">" || tok === "?>" || tok === "/>") {
      tokens.push(
        <span key={`${lineIdx}-${k++}`} className={p.punct}>
          {tok}
        </span>,
      );
    } else if (tok.startsWith("=")) {
      tokens.push(
        <span key={`${lineIdx}-${k++}`} className={p.punct}>
          =
        </span>,
      );
      tokens.push(
        <span key={`${lineIdx}-${k++}`} className={p.string}>
          {tok.slice(1)}
        </span>,
      );
    } else {
      tokens.push(
        <span key={`${lineIdx}-${k++}`} className={p.attr}>
          {tok}
        </span>,
      );
    }
    last = match.index + tok.length;
  }
  if (last < line.length) {
    tokens.push(line.slice(last));
  }
  return tokens.length > 0 ? tokens : line;
}

function tokenizePythonLine(line: string, p: Palette, lineIdx: number): ReactNode {
  const tokens: ReactNode[] = [];
  const regex = /(#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let k = 0;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > last) tokens.push(line.slice(last, match.index));
    const tok = match[0];
    if (tok.startsWith("#")) {
      tokens.push(
        <span key={`${lineIdx}-${k++}`} className={p.comment}>
          {tok}
        </span>,
      );
    } else if (tok.startsWith('"') || tok.startsWith("'")) {
      tokens.push(
        <span key={`${lineIdx}-${k++}`} className={p.string}>
          {tok}
        </span>,
      );
    } else if (/^\d/.test(tok)) {
      tokens.push(
        <span key={`${lineIdx}-${k++}`} className={p.number}>
          {tok}
        </span>,
      );
    } else if (PYTHON_KEYWORDS.has(tok)) {
      tokens.push(
        <span key={`${lineIdx}-${k++}`} className={p.keyword}>
          {tok}
        </span>,
      );
    } else {
      tokens.push(tok);
    }
    last = match.index + tok.length;
  }
  if (last < line.length) tokens.push(line.slice(last));
  return tokens.length > 0 ? tokens : line;
}

function tokenizeJsonLine(line: string, p: Palette, lineIdx: number): ReactNode {
  const tokens: ReactNode[] = [];
  const regex = /("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let k = 0;
  while ((match = regex.exec(line)) !== null) {
    if (match.index > last) tokens.push(line.slice(last, match.index));
    const tok = match[0];
    const after = line.slice(match.index + tok.length);
    if (tok.startsWith('"') && /^\s*:/.test(after)) {
      tokens.push(
        <span key={`${lineIdx}-${k++}`} className={p.key}>
          {tok}
        </span>,
      );
    } else if (tok.startsWith('"')) {
      tokens.push(
        <span key={`${lineIdx}-${k++}`} className={p.string}>
          {tok}
        </span>,
      );
    } else if (/^(true|false|null)$/.test(tok)) {
      tokens.push(
        <span key={`${lineIdx}-${k++}`} className={p.keyword}>
          {tok}
        </span>,
      );
    } else {
      tokens.push(
        <span key={`${lineIdx}-${k++}`} className={p.number}>
          {tok}
        </span>,
      );
    }
    last = match.index + tok.length;
  }
  if (last < line.length) tokens.push(line.slice(last));
  return tokens.length > 0 ? tokens : line;
}

export function highlightCodeLine(
  line: string,
  language: CodeEditorLanguage,
  isDark: boolean,
  lineIdx: number,
): ReactNode {
  if (!line) return "\u00A0";
  const p = isDark ? DARK_PALETTE : LIGHT_PALETTE;
  if (language === "plain") return line;
  if (language === "xml") return tokenizeXmlLine(line, p, lineIdx);
  if (language === "python") return tokenizePythonLine(line, p, lineIdx);
  if (language === "json") return tokenizeJsonLine(line, p, lineIdx);

  // YAML
  const trimmed = line.trimStart();
  if (trimmed.startsWith("#")) {
    return <span className={p.comment}>{line}</span>;
  }
  if (trimmed === "---" || trimmed === "...") {
    return <span className={p.punct}>{line}</span>;
  }
  const kvMatch = line.match(/^(\s*(?:-\s+)?)([A-Za-z0-9_.-]+)(\s*:)(.*)$/);
  if (kvMatch) {
    const [, prefix, keyName, colon, rest] = kvMatch;
    return (
      <>
        <span className={p.punct}>{prefix}</span>
        <span className={p.key}>{keyName}</span>
        <span className={p.punct}>{colon}</span>
        {rest ? highlightScalar(rest, p, `y-${lineIdx}`) : null}
      </>
    );
  }
  const listMatch = line.match(/^(\s*-\s+)(.*)$/);
  if (listMatch) {
    const [, dash, rest] = listMatch;
    return (
      <>
        <span className={p.punct}>{dash}</span>
        {highlightScalar(rest ?? "", p, `yl-${lineIdx}`)}
      </>
    );
  }
  return line;
}

/**
 * Local-first, zero-CDN syntax-highlighted code editor built over a native
 * `<textarea>` with a synchronized `<pre>` overlay, line numbers, active-line
 * tint, error gutter markers, 2-space Tab indentation, and Cmd/Ctrl+S save.
 * Works identically under strict StudioHost CSP and in jsdom tests.
 */
export function YamlCodeEditor({
  value,
  onChange,
  readOnly = false,
  theme = "light",
  language = "yaml",
  ariaLabel = "robot.yaml editor",
  placeholder,
  highlightedLines,
  errorLines,
  onSave,
  minHeightClass = "min-h-0",
}: YamlCodeEditorProps) {
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const preRef = useRef<HTMLPreElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [activeLine, setActiveLine] = useState<number>(1);

  const lines = useMemo(() => value.split("\n"), [value]);
  const lineCount = Math.max(1, lines.length);
  const isDark = theme === "dark";

  const renderedLines = useMemo(
    () => lines.map((line, idx) => highlightCodeLine(line, language, isDark, idx)),
    [lines, language, isDark],
  );

  function syncScroll() {
    const ta = textareaRef.current;
    if (!ta) return;
    if (gutterRef.current) gutterRef.current.scrollTop = ta.scrollTop;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
  }

  function updateCursorLine() {
    const ta = textareaRef.current;
    if (!ta) return;
    const pos = ta.selectionStart ?? 0;
    const lineNo = ta.value.slice(0, pos).split("\n").length;
    setActiveLine(lineNo);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      onSave?.();
      return;
    }
    if (readOnly || event.key !== "Tab") return;
    event.preventDefault();
    const target = event.currentTarget;
    const start = target.selectionStart;
    const end = target.selectionEnd;

    if (event.shiftKey) {
      const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
      if (value.slice(lineStart, lineStart + 2) === "  ") {
        const next = `${value.slice(0, lineStart)}${value.slice(lineStart + 2)}`;
        onChange(next);
        requestAnimationFrame(() => {
          if (textareaRef.current) {
            textareaRef.current.selectionStart = Math.max(lineStart, start - 2);
            textareaRef.current.selectionEnd = Math.max(lineStart, end - 2);
          }
        });
      }
      return;
    }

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
      data-editor-language={language}
      data-editor-theme={theme}
      className={`flex h-full w-full overflow-hidden ${minHeightClass} ${
        isDark ? "bg-[#0d1117] text-slate-100" : "bg-white text-[#111317]"
      }`}
    >
      {/* Line Number Gutter */}
      <div
        ref={gutterRef}
        aria-hidden="true"
        className={`w-12 shrink-0 select-none overflow-hidden border-r py-3 pr-2.5 text-right font-mono text-[11px] leading-6 ${
          isDark
            ? "border-slate-800/80 bg-[#0d1117] text-slate-500"
            : "border-[#eceef1] bg-[#fafafa] text-slate-400"
        }`}
      >
        {Array.from({ length: lineCount }, (_, index) => {
          const lineNumber = index + 1;
          const isError = errorLines?.has(lineNumber) ?? false;
          const matched = highlightedLines?.has(lineNumber) ?? false;
          const isCurrent = lineNumber === activeLine && !readOnly;
          return (
            <div
              key={lineNumber}
              className={`relative h-6 ${
                isError
                  ? "font-semibold text-rose-600"
                  : matched
                    ? isDark
                      ? "font-semibold text-amber-300"
                      : "font-semibold text-[#2563eb]"
                    : isCurrent
                      ? isDark
                        ? "text-slate-200"
                        : "text-[#111317]"
                      : undefined
              }`}
            >
              {isError && (
                <span className="absolute top-1/2 left-1.5 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-rose-500" />
              )}
              {lineNumber}
            </div>
          );
        })}
      </div>

      {/* Synchronized Highlight Overlay + Native Textarea */}
      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        <pre
          ref={preRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 m-0 overflow-hidden px-3.5 py-3 font-mono text-[12.5px] leading-6 whitespace-pre"
        >
          {renderedLines.map((node, idx) => {
            const lineNumber = idx + 1;
            const isError = errorLines?.has(lineNumber) ?? false;
            const matched = highlightedLines?.has(lineNumber) ?? false;
            const isCurrent = lineNumber === activeLine && !readOnly;
            const rowBg = isError
              ? isDark
                ? "bg-rose-500/15"
                : "bg-rose-50"
              : matched
                ? isDark
                  ? "bg-amber-400/12"
                  : "bg-blue-50"
                : isCurrent
                  ? isDark
                    ? "bg-slate-800/35"
                    : "bg-[#f8fafc]"
                  : "";
            return (
              <span key={lineNumber} className={`block min-h-6 ${rowBg}`}>
                {node}
              </span>
            );
          })}
          {"\n"}
        </pre>

        <textarea
          ref={textareaRef}
          aria-label={ariaLabel}
          wrap="off"
          placeholder={placeholder}
          className={`relative z-10 h-full w-full resize-none overflow-auto bg-transparent px-3.5 py-3 font-mono text-[12.5px] leading-6 whitespace-pre text-transparent focus:outline-none ${
            isDark
              ? "caret-white placeholder:text-slate-600 selection:bg-blue-500/35"
              : "caret-[#111317] placeholder:text-slate-400 selection:bg-[#2563eb]/20"
          }`}
          readOnly={readOnly}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          value={value}
          onScroll={syncScroll}
          onKeyDown={handleKeyDown}
          onKeyUp={updateCursorLine}
          onClick={updateCursorLine}
          onSelect={updateCursorLine}
          onChange={(event) => {
            onChange(event.target.value);
            updateCursorLine();
          }}
        />
      </div>
    </div>
  );
}

/**
 * Read-only syntax-highlighted code viewer with line numbers and optional
 * matched-line highlighting (used for generated files in Configure -> Code).
 */
export function HighlightedCodeView({
  value,
  language = "yaml",
  theme = "light",
  ariaLabel,
  highlightedLines,
}: {
  readonly value: string;
  readonly language?: CodeEditorLanguage;
  readonly theme?: "light" | "dark";
  readonly ariaLabel?: string;
  readonly highlightedLines?: ReadonlySet<number>;
}) {
  const isDark = theme === "dark";
  const lines = useMemo(() => value.split("\n"), [value]);
  return (
    <pre
      aria-label={ariaLabel}
      data-editor-language={language}
      className={`m-0 h-full overflow-auto px-3.5 py-3 font-mono text-[12.5px] leading-6 ${
        isDark ? "bg-[#0d1117] text-slate-200" : "bg-white text-[#111317]"
      }`}
    >
      {lines.map((line, idx) => {
        const lineNumber = idx + 1;
        const matched = highlightedLines?.has(lineNumber) ?? false;
        return (
          <div
            key={lineNumber}
            className={`flex gap-4 rounded-xs px-1 ${
              matched ? (isDark ? "bg-amber-400/15" : "bg-blue-50") : ""
            }`}
          >
            <span
              className={`w-8 shrink-0 select-none text-right text-[11px] ${
                isDark ? "text-slate-600" : "text-slate-400"
              }`}
            >
              {lineNumber}
            </span>
            <span className="whitespace-pre">{highlightCodeLine(line, language, isDark, idx)}</span>
          </div>
        );
      })}
    </pre>
  );
}
