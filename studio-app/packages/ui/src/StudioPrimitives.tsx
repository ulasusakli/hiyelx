import { useEffect, type ReactNode } from "react";

/** Canonical external HIYELX documentation URL for SDK, URDF, and YAML references. */
export const STUDIO_DOCS_URL = "https://hiyelx.com/documents";

export type StudioButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type StudioButtonSize = "xs" | "sm" | "md";

const BUTTON_VARIANT_CLASSES: Readonly<Record<StudioButtonVariant, string>> = {
  primary:
    "bg-[#111317] text-white border border-[#111317] hover:bg-slate-800 hover:border-slate-800 disabled:border-slate-300 disabled:bg-slate-300 disabled:text-white/90",
  secondary:
    "border border-[#d6dae0] bg-white text-slate-700 hover:border-[#111317] hover:text-[#111317] disabled:cursor-not-allowed disabled:opacity-50",
  ghost:
    "border border-transparent bg-transparent text-slate-600 hover:bg-[#eef0f3] hover:text-[#111317] disabled:cursor-not-allowed disabled:opacity-50",
  danger:
    "border border-rose-200 bg-rose-50 text-rose-700 hover:border-rose-600 hover:bg-rose-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-50",
};

const BUTTON_SIZE_CLASSES: Readonly<Record<StudioButtonSize, string>> = {
  xs: "px-2 py-1 text-[10.5px] gap-1",
  sm: "px-3 py-1.5 text-[11.5px] gap-1.5",
  md: "px-4 py-2 text-xs gap-1.5",
};

/**
 * Shared HIYELX Studio button class builder.
 * Standardizes radius (`rounded-lg`), timing (`duration-150`), and the 3-tier + danger palette.
 */
export function studioButtonClass(
  variant: StudioButtonVariant = "secondary",
  size: StudioButtonSize = "sm",
  extra = "",
): string {
  return [
    "inline-flex shrink-0 items-center justify-center rounded-lg font-medium transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/35 disabled:cursor-not-allowed",
    BUTTON_VARIANT_CLASSES[variant],
    BUTTON_SIZE_CLASSES[size],
    extra,
  ]
    .filter(Boolean)
    .join(" ");
}

/** Shared HIYELX Studio surface card class builder (`rounded-xl`, crisp 1px border). */
export function studioCardClass(interactive = false, extra = ""): string {
  return [
    "rounded-xl border border-[#e2e5e9] bg-white",
    interactive ? "transition-colors duration-150 hover:border-slate-400" : "",
    extra,
  ]
    .filter(Boolean)
    .join(" ");
}

export interface StudioTabItem<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly count?: number;
  readonly icon?: ReactNode;
  readonly testId?: string;
}

/**
 * Left-aligned segmented tab bar used inside locked modal headers and Studio panels.
 */
export function StudioTabBar<T extends string>({
  ariaLabel,
  tabs,
  activeId,
  onChange,
  size = "sm",
  className = "",
}: {
  readonly ariaLabel: string;
  readonly tabs: readonly StudioTabItem<T>[];
  readonly activeId: T;
  readonly onChange: (id: T) => void;
  readonly size?: "xs" | "sm";
  readonly className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-[#e2e5e9] bg-[#f4f5f6] p-0.5 ${className}`}
    >
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            data-testid={tab.testId}
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/35 ${
              size === "xs" ? "px-2 py-1 text-[10.5px]" : "px-3 py-1.5 text-[11.5px]"
            } ${
              active
                ? "bg-white font-semibold text-[#111317] shadow-2xs ring-1 ring-[#e2e5e9]"
                : "text-slate-600 hover:text-[#111317]"
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
            {typeof tab.count === "number" && (
              <span
                className={`rounded px-1 py-px font-mono text-[9.5px] ${
                  active ? "bg-[#f4f5f6] text-[#111317]" : "text-slate-400"
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Standardized HIYELX Studio modal shell with a strict locked 2-row header:
 * - Row 1: Icon + title + subtitle on the left, single close button on the top-right.
 * - Row 2 (optional): Left-pinned `tabBar` (`mr-auto`) + right-anchored `headerUtility`
 *   slot so tabs NEVER jump horizontally when the utility slot changes or clears.
 */
export function StudioModalShell({
  open,
  ariaLabel,
  title,
  subtitle,
  icon,
  closeLabel = "Close modal",
  maxWidthClass = "max-w-5xl",
  heightClass = "max-h-[92vh]",
  tabBar,
  headerUtility,
  footer,
  onClose,
  children,
}: {
  readonly open: boolean;
  readonly ariaLabel: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly icon?: ReactNode;
  readonly closeLabel?: string;
  readonly maxWidthClass?: string;
  readonly heightClass?: string;
  readonly tabBar?: ReactNode;
  readonly headerUtility?: ReactNode;
  readonly footer?: ReactNode;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
    >
      <div
        className={`flex w-full flex-col overflow-hidden rounded-2xl border border-[#d6dae0] bg-white shadow-2xl ${maxWidthClass} ${heightClass}`}
      >
        {/* Row 1: Locked Title + Single Top-Right Close */}
        <header className="shrink-0 border-b border-[#e2e5e9] bg-[#fafafa]">
          <div className="flex items-center justify-between gap-4 px-5 py-3.5">
            <div className="flex min-w-0 items-center gap-3">
              {icon && (
                <div className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-lg bg-[#111317] text-white">
                  {icon}
                </div>
              )}
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold tracking-tight text-[#111317]">
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 truncate text-[11px] text-slate-500">{subtitle}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              aria-label={closeLabel}
              onClick={onClose}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-slate-500 transition-colors duration-150 hover:border-[#d6dae0] hover:bg-white hover:text-[#111317] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/35"
            >
              <svg
                viewBox="0 0 16 16"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </div>

          {/* Row 2: Locked Left-Pinned Tabs + Right-Anchored Utility Slot */}
          {(tabBar || headerUtility) && (
            <div
              data-modal-tab-row="locked"
              className="flex min-h-[44px] flex-wrap items-center gap-3 border-t border-[#eceef1] bg-white px-5 py-2"
            >
              <div className="mr-auto flex shrink-0 items-center">{tabBar}</div>
              <div className="flex min-h-[30px] shrink-0 items-center justify-end gap-2">
                {headerUtility}
              </div>
            </div>
          )}
        </header>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white">{children}</div>

        {/* Optional Footer */}
        {footer && (
          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[#e2e5e9] bg-[#fafafa] px-5 py-3">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}
