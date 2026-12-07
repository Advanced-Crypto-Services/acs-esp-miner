import type { ComponentChildren } from "preact";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { INITIAL_MINER_STATUS, toMinerStatus, type MinerStatus } from "./navigation";
import { getSystemInfo } from "../utils/api";
import { logger } from "../utils/logger";

interface LayoutProps {
  children: ComponentChildren;
}

/** Keep in step with --breakpoint-rail in style.css. */
const RAIL_QUERY = "(min-width: 1100px)";

// The ESP32 serves every request itself, so the shell polls gently.
const STATUS_POLL_MS = 30_000;

export function Layout({ children }: LayoutProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const status = useMinerStatus();

  const openMenu = useCallback(() => setMenuOpen(true), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  // Widening to the rail breakpoint shows the rail, so a drawer left open must close
  // to release the scroll lock and focus trap.
  useEffect(() => {
    const query = window.matchMedia(RAIL_QUERY);
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setMenuOpen(false);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  return (
    <div class='min-h-screen overflow-x-clip' style={{ backgroundColor: "#121319" }}>
      <Sidebar status={status} open={menuOpen} onClose={closeMenu} returnFocusRef={menuButtonRef} />
      <div class='rail:pl-[220px]'>
        <TopBar
          status={status}
          menuOpen={menuOpen}
          onOpenMenu={openMenu}
          menuButtonRef={menuButtonRef}
        />
        <main>
          <div class='w-full px-3 pt-4 md:px-4 rail:px-6'>{children}</div>
        </main>
      </div>
    </div>
  );
}

function useMinerStatus(): MinerStatus {
  const [status, setStatus] = useState<MinerStatus>(INITIAL_MINER_STATUS);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const info = await getSystemInfo();
        if (!cancelled) setStatus(toMinerStatus(info));
      } catch (error) {
        logger.error("Failed to fetch miner status for the nav:", error);
        if (!cancelled) setStatus(toMinerStatus(null));
      }
    };

    void load();
    const interval = setInterval(() => void load(), STATUS_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  return status;
}
