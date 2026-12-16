import type { RefObject } from "preact";
import { Menu } from "lucide-preact";
import { MAIN_MENU_ID, MINING_STATE_LABEL, type MinerStatus, type MiningState } from "./navigation";

interface TopBarProps {
  status: MinerStatus;
  menuOpen: boolean;
  onOpenMenu: () => void;
  menuButtonRef: RefObject<HTMLButtonElement>;
}

// Health is carried by the label; color only reinforces it.
const CHIP_STYLE: Record<MiningState, string> = {
  loading: "bg-acs-surface-hover text-acs-ink-soft",
  mining: "bg-acs-success-soft text-acs-success",
  idle: "bg-acs-warning-soft text-acs-warning",
  offline: "bg-acs-danger-soft text-acs-danger",
};

export function TopBar({ status, menuOpen, onOpenMenu, menuButtonRef }: TopBarProps) {
  return (
    <header class='sticky top-0 z-30 flex h-[52px] items-center gap-2 border-b border-acs-hairline bg-acs-panel pl-1 pr-3 text-acs-ink md:h-14 md:pr-4 rail:px-6'>
      <button
        ref={menuButtonRef}
        type='button'
        aria-label='Open menu'
        aria-expanded={menuOpen}
        aria-controls={MAIN_MENU_ID}
        onClick={onOpenMenu}
        class='flex size-11 shrink-0 items-center justify-center rounded-lg text-acs-ink-soft hover:bg-acs-surface-hover hover:text-acs-ink focus-visible:outline-2 focus-visible:outline-acs-accent rail:hidden'
      >
        <Menu class='size-5' strokeWidth={1.6} aria-hidden='true' />
      </button>
      <span class='min-w-0 truncate text-sm font-semibold'>{status.hostname ?? "—"}</span>
      <span
        role='status'
        class={`ml-auto flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${CHIP_STYLE[status.state]}`}
      >
        <span class='size-1.5 rounded-full bg-current' aria-hidden='true' />
        {MINING_STATE_LABEL[status.state]}
      </span>
    </header>
  );
}
