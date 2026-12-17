import type { RefObject } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { useLocation } from "preact-iso";
import {
  Activity,
  ArrowUpRight,
  ChartBar,
  Download,
  Layers,
  LayoutGrid,
  Link,
  Settings,
  Wifi,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-preact";
import { useTheme } from "../context/ThemeContext";
import {
  MAIN_MENU_ID,
  NAV_GROUPS,
  SUPPORT_URL,
  isActivePath,
  wifiLabel,
  type MinerStatus,
} from "./navigation";

interface SidebarProps {
  status: MinerStatus;
  /** Drawer state below the rail breakpoint; at 1100px and wider the rail is always shown. */
  open: boolean;
  onClose: () => void;
  /** The top bar's menu button, which gets focus back when the drawer closes. */
  returnFocusRef: RefObject<HTMLButtonElement>;
}

const ICONS: Record<string, LucideIcon> = {
  "/": LayoutGrid,
  "/miners": Layers,
  "/analytics": ChartBar,
  "/logs": Activity,
  "/pools": Link,
  "/wifi": Wifi,
  "/settings": Settings,
  "/updates": Download,
};

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

const ICON_STROKE = 1.6;

const LINK_BASE =
  "flex h-11 rail:h-10 items-center gap-3 rounded-lg px-3 text-sm transition-colors duration-[120ms] motion-reduce:transition-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-acs-accent";

export function Sidebar({ status, open, onClose, returnFocusRef }: SidebarProps) {
  const { path } = useLocation();
  const { getThemeLogo } = useTheme();
  const panelRef = useRef<HTMLElement>(null);

  useDrawerFocus(open, panelRef, returnFocusRef, onClose);

  const WifiIcon = status.wifiConnected ? Wifi : WifiOff;

  return (
    <>
      {open && (
        <div
          class='fixed inset-0 z-40 bg-black/70 rail:hidden'
          aria-hidden='true'
          onClick={onClose}
        />
      )}
      <aside
        ref={panelRef}
        id={MAIN_MENU_ID}
        role={open ? "dialog" : undefined}
        aria-modal={open ? true : undefined}
        aria-label='Main menu'
        class={`fixed inset-y-0 left-0 z-50 flex w-[272px] flex-col overflow-y-auto border-r border-acs-hairline bg-acs-panel text-acs-ink duration-[160ms] motion-reduce:transition-none md:w-[300px] rail:visible rail:z-30 rail:w-[220px] rail:translate-x-0 ${
          // Opening flips visibility at once so focus can move in; closing keeps the panel
          // visible until it has slid out.
          open
            ? "visible translate-x-0 transition-transform"
            : "invisible -translate-x-full transition-[transform,visibility]"
        }`}
      >
        <div class='flex h-[52px] shrink-0 items-center gap-3 border-b border-acs-hairline pl-4 pr-2 md:h-14'>
          <img src={getThemeLogo()} alt='ACS' class='h-6 w-auto' />
          <div class='flex min-w-0 flex-col leading-tight'>
            <span class='truncate text-sm font-semibold rail:hidden'>{status.hostname ?? "—"}</span>
            <span class='font-mono text-[10px] font-semibold tracking-[0.08em] text-acs-ink-muted'>
              MINER CONSOLE
            </span>
          </div>
          <button
            type='button'
            aria-label='Close menu'
            onClick={onClose}
            class='ml-auto flex size-11 items-center justify-center rounded-lg text-acs-ink-soft hover:bg-acs-surface-hover hover:text-acs-ink focus-visible:outline-2 focus-visible:outline-acs-accent rail:hidden'
          >
            <X class='size-5' strokeWidth={ICON_STROKE} aria-hidden='true' />
          </button>
        </div>

        <nav aria-label='Main' class='flex-1 px-2 py-2'>
          {NAV_GROUPS.map((group) => {
            const labelId = `nav-group-${group.label.toLowerCase()}`;
            return (
              <div key={group.label}>
                <p
                  id={labelId}
                  class='px-3 pb-1 pt-4 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-acs-ink-muted'
                >
                  {group.label}
                </p>
                <ul aria-labelledby={labelId} class='flex flex-col gap-0.5'>
                  {group.links.map((link) => {
                    const Icon = ICONS[link.href];
                    const active = isActivePath(path, link.href);
                    return (
                      <li key={link.href}>
                        <a
                          href={link.href}
                          aria-current={active ? "page" : undefined}
                          onClick={onClose}
                          class={`${LINK_BASE} ${
                            active
                              ? "bg-acs-accent-tint font-semibold text-acs-accent shadow-[inset_2px_0_0_var(--color-acs-accent)]"
                              : "text-acs-ink-soft hover:bg-acs-surface-hover hover:text-acs-ink"
                          }`}
                        >
                          <Icon
                            class='size-[17px] shrink-0'
                            strokeWidth={ICON_STROKE}
                            aria-hidden='true'
                          />
                          {link.label}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        <div class='flex flex-col gap-1 border-t border-acs-hairline px-4 pb-3 pt-4 text-sm'>
          <p class='flex items-center gap-2 text-acs-ink-soft'>
            <WifiIcon
              class={`size-4 shrink-0 ${status.wifiConnected ? "text-acs-success" : "text-acs-ink-muted"}`}
              strokeWidth={ICON_STROKE}
              aria-hidden='true'
            />
            <span class='min-w-0 truncate'>{wifiLabel(status)}</span>
          </p>
          <p class='font-mono text-[11px] text-acs-ink-muted'>Firmware {status.version ?? "—"}</p>
          <a
            href={SUPPORT_URL}
            target='_blank'
            rel='noopener noreferrer'
            class='-mx-1 flex h-11 items-center gap-1.5 self-start rounded px-1 text-acs-accent hover:underline focus-visible:outline-2 focus-visible:outline-acs-accent rail:h-10'
          >
            Support
            <ArrowUpRight class='size-3.5' strokeWidth={ICON_STROKE} aria-hidden='true' />
            <span class='sr-only'>(opens in a new tab)</span>
          </a>
        </div>
      </aside>
    </>
  );
}

/**
 * While the drawer is open: focus moves in, Tab stays inside, Esc closes, and the page behind
 * stops scrolling. On close, focus goes back to the menu button that opened it.
 */
function useDrawerFocus(
  open: boolean,
  panelRef: RefObject<HTMLElement>,
  returnFocusRef: RefObject<HTMLButtonElement>,
  onClose: () => void
): void {
  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;

    const returnTo = returnFocusRef.current;
    panel.querySelector<HTMLElement>(FOCUSABLE)?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;

      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      returnTo?.focus();
    };
  }, [open, panelRef, returnFocusRef, onClose]);
}
