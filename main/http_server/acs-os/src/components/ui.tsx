/**
 * Shared building blocks for the redesigned pages (Pool, Network, Settings, Firmware).
 * They follow the Overview and Miner pages: neutral text, colour only in small dots and bars.
 */
import type { ComponentChildren } from "preact";

export const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acs-accent";
export const CARD = "min-w-0 rounded-xl border border-acs-hairline bg-acs-panel";
export const BUTTON = `inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-acs-hairline px-3.5 text-[13px] font-medium text-acs-ink hover:bg-acs-surface-hover disabled:cursor-not-allowed disabled:opacity-50 rail:min-h-9 ${FOCUS}`;
export const PRIMARY = `inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-acs-action px-3.5 text-[13px] font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 rail:min-h-9 ${FOCUS}`;
export const INPUT = `h-11 w-full min-w-0 rounded-lg border border-acs-hairline bg-[#0a0a0a] px-3 font-mono text-[13px] text-acs-ink placeholder:text-acs-ink-muted rail:h-10 ${FOCUS}`;
export const LABEL = "block text-[13px] text-acs-ink-muted";
export const LINK = `text-[13px] text-acs-accent underline-offset-2 hover:underline ${FOCUS}`;
export const KICKER = "font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-acs-ink-muted";

export type Tone = "success" | "warning" | "danger" | "muted" | "accent";

export const DOT: Record<Tone, string> = {
  success: "bg-acs-success",
  warning: "bg-acs-warning",
  danger: "bg-acs-danger",
  muted: "bg-acs-ink-muted",
  accent: "bg-acs-accent",
};

export function Dot({ tone, class: extra = "" }: { tone: Tone; class?: string }) {
  return <span class={`inline-block size-2 shrink-0 rounded-full ${DOT[tone]} ${extra}`} aria-hidden='true' />;
}

/** A status line: a coloured dot and neutral text. */
export function Status({ tone, children }: { tone: Tone; children: ComponentChildren }) {
  return (
    <span class='inline-flex items-center gap-2 text-sm font-semibold text-acs-ink'>
      <Dot tone={tone} />
      {children}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: ComponentChildren;
}) {
  return (
    <header class='flex flex-wrap items-end justify-between gap-3'>
      <div class='flex flex-col gap-1'>
        <h1 class='text-[27px] font-semibold leading-[1.1] tracking-[-0.035em] md:text-[32px]'>
          {title}
        </h1>
        <p class='text-[13px] text-acs-ink-muted'>{subtitle}</p>
      </div>
      {action}
    </header>
  );
}

export function Card({
  title,
  aside,
  children,
  class: extra = "",
  label,
}: {
  title?: ComponentChildren;
  aside?: ComponentChildren;
  children: ComponentChildren;
  class?: string;
  label?: string;
}) {
  return (
    <section aria-label={label} class={`${CARD} flex flex-col px-3.5 pb-3.5 md:px-4 md:pb-4 ${title ? "" : "pt-3.5 md:pt-4"} ${extra}`}>
      {title && (
        <div class='flex min-h-12 items-center justify-between gap-3'>
          <h2 class='text-sm font-semibold'>{title}</h2>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export interface Row {
  label: string;
  value: ComponentChildren;
  title?: string;
}

export function Rows({ rows }: { rows: Row[] }) {
  return (
    <dl class='divide-y divide-acs-hairline'>
      {rows.map((row) => (
        <div key={row.label} class='flex min-h-10 items-center justify-between gap-3 py-1.5'>
          <dt class='shrink-0 text-[13px] text-acs-ink-muted'>{row.label}</dt>
          <dd title={row.title} class='min-w-0 truncate text-right font-mono text-[13px] text-acs-ink-soft'>
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Sticky bar with the unsaved-change note and Discard / Save. */
export function SaveBar({
  text,
  onDiscard,
  onSave,
  saving,
  saveLabel,
  disabled,
}: {
  text: string;
  onDiscard?: () => void;
  onSave: () => void;
  saving: boolean;
  saveLabel: string;
  disabled?: boolean;
}) {
  return (
    <div class={`${CARD} flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4`}>
      <p class='text-[13px] text-acs-ink-muted'>{text}</p>
      <div class='flex gap-2'>
        {onDiscard && (
          <button type='button' class={`${BUTTON} flex-1 sm:flex-none`} onClick={onDiscard} disabled={saving}>
            Discard
          </button>
        )}
        <button
          type='button'
          class={`${PRIMARY} flex-1 sm:flex-none`}
          onClick={onSave}
          disabled={saving || disabled}
        >
          {saving ? "Saving..." : saveLabel}
        </button>
      </div>
    </div>
  );
}

/** Signal bars for a Wi-Fi RSSI in dBm: 4 at -55 or better, 1 below -75. */
export function signalBars(rssi: number): number {
  if (rssi >= -55) return 4;
  if (rssi >= -65) return 3;
  if (rssi >= -75) return 2;
  return 1;
}

export function signalWord(rssi: number): string {
  return ["", "weak", "fair", "good", "strong"][signalBars(rssi)];
}

export function SignalBars({ rssi }: { rssi: number }) {
  const bars = signalBars(rssi);
  return (
    <span class='inline-flex h-3 items-end gap-0.5' aria-label={`Signal ${signalWord(rssi)}`} role='img'>
      {[1, 2, 3, 4].map((n) => (
        <span
          key={n}
          class={`w-[3px] rounded-[1px] ${n <= bars ? "bg-acs-ink" : "bg-acs-hairline"}`}
          style={{ height: `${n * 3}px` }}
        />
      ))}
    </span>
  );
}
