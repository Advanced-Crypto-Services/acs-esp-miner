import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import { SUPPORT_URL } from "../../components/navigation";
import {
  fetchCriticalLogs,
  fetchErrorLogs,
  fetchRecentLogs,
  getSystemInfo,
  restartSystem,
  type SystemInfo,
} from "../../utils/api";
import { logger } from "../../utils/logger";
import {
  activePool,
  efficiencyJPerTH,
  formatFixed,
  percentOfExpected,
  poolAddress,
  truncateMiddle,
} from "../Home/overviewMetrics";
import {
  RESET_LABELS,
  FAULT_REASONS,
  asicErrorTotal,
  buildSupportFile,
  fetchDiagnostics,
  formatDuration,
  formatHours,
  faultSummary,
  reliabilityHealth,
  supportFileName,
  supportSummary,
  type Diagnostics,
  type Health,
} from "./diagnostics";
import { HistorySection } from "./HistorySection";

const INFO_POLL_MS = 10_000;
const DIAG_POLL_MS = 60_000;
const EMPTY = "—";
const CARD = "min-w-0 rounded-xl border border-acs-hairline bg-acs-panel";

type Tone = "success" | "warning" | "danger" | "muted";

const DOT: Record<Tone, string> = {
  success: "bg-acs-success",
  warning: "bg-acs-warning",
  danger: "bg-acs-danger",
  muted: "bg-acs-ink-muted",
};

const TEXT: Record<Tone, string> = {
  success: "text-acs-success",
  warning: "text-acs-warning",
  danger: "text-acs-danger",
  muted: "text-acs-ink-muted",
};

const HEALTH_TONE: Record<Health, Tone> = { good: "success", watch: "warning", fault: "danger" };

function usePoll<T>(load: () => Promise<T>, everyMs: number, label: string) {
  const [state, setState] = useState<{ data: T | null; failed: boolean; loaded: boolean }>({
    data: null,
    failed: false,
    loaded: false,
  });
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const data = await load();
        if (!cancelled) setState({ data, failed: false, loaded: true });
      } catch (error) {
        logger.error(`Failed to load ${label}:`, error);
        if (!cancelled) setState((prev) => ({ ...prev, failed: true, loaded: true }));
      }
    };
    void run();
    const interval = setInterval(() => void run(), everyMs);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
    // Poll for the life of the page; the callers pass module-level functions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return state;
}

export function Miners() {
  const { data: info, failed } = usePoll(getSystemInfo, INFO_POLL_MS, "system information");
  const { data: diag, loaded: diagLoaded } = usePoll(fetchDiagnostics, DIAG_POLL_MS, "diagnostics");

  return (
    <div class='flex max-w-6xl flex-col gap-3 pb-8 text-left text-acs-ink md:gap-4'>
      <header class='flex flex-col gap-1'>
        <h1 class='text-[27px] font-semibold leading-[1.1] tracking-[-0.035em] md:text-[32px]'>
          Miner
        </h1>
        <p class='text-[13px] text-acs-ink-muted'>
          Health by part, support details, reliability and history.
        </p>
      </header>
      <div class='grid items-start gap-3 md:gap-4 lg:grid-cols-[300px_minmax(0,1fr)] rail:grid-cols-[320px_minmax(0,1fr)]'>
        <Profile info={info} diag={diag} failed={failed} />
        <div class='flex min-w-0 flex-col gap-3 md:gap-4'>
          <div class='grid gap-3 md:grid-cols-2 md:gap-4'>
            <ThermalCard info={info} diag={diag} />
            <ChipCard info={info} />
            <PowerCard info={info} />
            <PoolCard info={info} />
          </div>
          <ReliabilityCard info={info} diag={diag} loaded={diagLoaded} />
        </div>
      </div>
      <div id='history' class='scroll-mt-20'>
        <HistorySection info={info} diag={diag ?? null} />
      </div>
    </div>
  );
}

interface Props {
  info: SystemInfo | null;
  diag?: Diagnostics | null;
}

function Chip({ tone, children }: { tone: Tone; children: ComponentChildren }) {
  return (
    <span
      class={`inline-flex h-6 items-center gap-1.5 rounded-full border border-acs-hairline px-2.5 text-xs ${TEXT[tone]}`}
    >
      <span class={`size-1.5 rounded-full ${DOT[tone]}`} aria-hidden='true' />
      {children}
    </span>
  );
}

interface Row {
  label: string;
  value: ComponentChildren;
  title?: string;
  tone?: Tone;
}

function Rows({ rows }: { rows: Row[] }) {
  return (
    <dl class='divide-y divide-acs-hairline'>
      {rows.map((row) => (
        <div key={row.label} class='flex min-h-9 items-center justify-between gap-3 py-1.5'>
          <dt class='shrink-0 text-[13px] text-acs-ink-muted'>{row.label}</dt>
          <dd
            title={row.title}
            class={`min-w-0 truncate text-right font-mono text-[13px] ${row.tone ? TEXT[row.tone] : "text-acs-ink-soft"}`}
          >
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const LINK =
  "text-[13px] text-acs-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-acs-accent";

function PartCard({
  title,
  tone,
  verdict,
  rows,
  link,
}: {
  title: string;
  tone?: Tone;
  verdict?: string;
  rows: Row[];
  link?: { href: string; label: string; external?: boolean };
}) {
  return (
    <section aria-label={title} class={`${CARD} flex flex-col px-3.5 pb-2.5 md:px-4 md:pb-3`}>
      <div class='flex h-12 items-center justify-between gap-3'>
        <h2 class='text-sm font-semibold'>{title}</h2>
        {verdict && tone && <Chip tone={tone}>{verdict}</Chip>}
      </div>
      <Rows rows={rows} />
      {link && (
        <a
          href={link.href}
          class={`${LINK} mt-2 self-start`}
          {...(link.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        >
          {link.label}
        </a>
      )}
    </section>
  );
}

function Profile({ info, diag, failed }: Props & { failed: boolean }) {
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<"restart" | "file" | null>(null);

  const percent = info ? percentOfExpected(info.hashRate, info.expectedHashrate) : null;
  const mining = (info?.hashRate ?? 0) > 0;
  const status: { tone: Tone; text: string } = !info
    ? { tone: failed ? "danger" : "muted", text: failed ? "Not responding" : "Connecting" }
    : failed
      ? { tone: "danger", text: "Not responding" }
      : info.overheat_mode
        ? { tone: "danger", text: "Overheat stop" }
        : mining
          ? { tone: "success", text: "Mining" }
          : { tone: "warning", text: "Not mining" };

  const serial = diag?.device.serialNumber || info?.serialnumber || "";
  const display = diag?.device;

  const copyDetails = async () => {
    try {
      await window.navigator.clipboard.writeText(supportSummary(info, diag ?? null));
      setNotice("Support details copied.");
    } catch (error) {
      logger.error("Copy failed:", error);
      setNotice("Copy failed. Select the details and copy them by hand.");
    }
  };

  const restart = async () => {
    if (!window.confirm("Restart the miner? Mining stops for about a minute.")) return;
    setBusy("restart");
    try {
      await restartSystem();
      setNotice("The miner is restarting. This page reconnects on its own.");
    } catch {
      setNotice("The restart did not start. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const download = async () => {
    setBusy("file");
    try {
      await downloadSupportFile(serial || info?.macAddr || "");
      setNotice("Support file saved. Attach it to your support request.");
    } catch (error) {
      logger.error("Support file failed:", error);
      setNotice("The support file could not be made. Check the connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  const rows: Row[] = [
    {
      label: "Serial number",
      value: serial || "Not set",
      tone: serial ? undefined : "warning",
    },
    {
      label: "Model",
      value: display
        ? `${display.deviceModel || EMPTY} · board ${display.boardVersion}`
        : info
          ? `board ${info.boardVersion}`
          : EMPTY,
    },
    { label: "ASIC", value: info ? `${info.ASICModel} × ${info.asicCount}` : EMPTY },
    { label: "Built", value: display?.buildDate || EMPTY },
    { label: "MAC", value: info?.macAddr || display?.macAddr || EMPTY },
    {
      label: "IP address",
      value: typeof window !== "undefined" ? window.location.hostname : EMPTY,
    },
    { label: "Firmware", value: info?.version || EMPTY, title: info?.version },
    { label: "Uptime", value: info ? formatDuration(info.uptimeSeconds) : EMPTY },
  ];

  const BUTTON =
    "flex h-10 items-center justify-center rounded-lg border border-acs-hairline px-3 text-[13px] font-medium text-acs-ink hover:bg-acs-surface-hover focus-visible:outline-2 focus-visible:outline-acs-accent disabled:opacity-60";

  return (
    <section
      aria-label='This miner'
      class={`${CARD} flex flex-col gap-4 p-4 md:p-5 lg:sticky lg:top-4`}
    >
      <div class='flex flex-col gap-2'>
        <div class='flex items-center justify-between gap-3'>
          <h2 class='min-w-0 truncate text-lg font-semibold'>{info?.hostname || "Miner"}</h2>
          <Chip tone={status.tone}>{status.text}</Chip>
        </div>
        <p class='font-mono text-[40px] font-semibold leading-none tracking-[-0.03em]'>
          {info ? formatFixed(info.hashRate, 1) : EMPTY}
          <span class='ml-1.5 font-sans text-sm font-medium tracking-normal text-acs-ink-muted'>
            GH/s
          </span>
        </p>
        <p class='text-xs text-acs-ink-muted'>
          {info && percent != null
            ? `${percent}% of ${formatFixed(info.expectedHashrate, 0)} GH/s expected`
            : "Expected hashrate not reported"}
        </p>
        {percent != null && (
          <div aria-hidden='true' class='h-1 overflow-hidden rounded-full bg-acs-hairline'>
            <span class='block h-1 bg-acs-accent' style={{ width: `${Math.min(percent, 100)}%` }} />
          </div>
        )}
      </div>

      <div>
        <h3 class='mb-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-acs-ink-muted'>
          Support details
        </h3>
        <Rows rows={rows} />
      </div>

      <div class='grid grid-cols-2 gap-2'>
        <a
          href='/settings'
          class='col-span-2 flex h-10 items-center justify-center rounded-lg bg-acs-action px-3 text-[13px] font-medium text-white hover:opacity-90 focus-visible:outline-2 focus-visible:outline-acs-accent'
        >
          Tune in Settings
        </a>
        <button
          type='button'
          class={BUTTON}
          onClick={() => void restart()}
          disabled={busy !== null}
        >
          {busy === "restart" ? "Restarting…" : "Restart"}
        </button>
        <button type='button' class={BUTTON} onClick={() => void copyDetails()}>
          Copy details
        </button>
        <button
          type='button'
          class={`${BUTTON} col-span-2`}
          onClick={() => void download()}
          disabled={busy !== null || !info}
        >
          {busy === "file" ? "Making support file…" : "Download support file"}
        </button>
      </div>
      {notice && (
        <p role='status' class='text-xs text-acs-ink-soft'>
          {notice}
        </p>
      )}
      <a href={SUPPORT_URL} target='_blank' rel='noopener noreferrer' class={LINK}>
        Get support or start an RMA ↗
      </a>
      <p class='text-[11px] leading-4 text-acs-ink-muted'>
        The support file holds settings, logs, history and diagnostics. It never holds passwords or
        your Wi-Fi name.
      </p>
    </section>
  );
}

async function getJson(url: string): Promise<unknown> {
  try {
    const response = await fetch(url);
    if (!response.ok) return { error: `HTTP ${response.status}` };
    return await response.json();
  } catch (error) {
    return { error: String(error) };
  }
}

async function downloadSupportFile(id: string) {
  const [info, diagnostics, statistics, previousHour, logsRecent, logsErrors, logsCritical] =
    await Promise.all([
      getJson("/api/system/info"),
      getJson("/api/system/diagnostics"),
      getJson("/api/system/statistics"),
      getJson("/api/system/statistics/previous"),
      fetchRecentLogs(100).catch((e: unknown) => ({ error: String(e) })),
      fetchErrorLogs().catch((e: unknown) => ({ error: String(e) })),
      fetchCriticalLogs().catch((e: unknown) => ({ error: String(e) })),
    ]);
  const now = new Date();
  const file = buildSupportFile(
    { info, diagnostics, statistics, previousHour, logsRecent, logsErrors, logsCritical },
    now,
    import.meta.env.MODE
  );
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = supportFileName(id, now);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ThermalCard({ info, diag }: Props) {
  const stalled = diag?.session?.fanStalled ?? false;
  const tone: Tone = !info ? "muted" : info.overheat_mode || stalled ? "danger" : "success";
  const verdict = !info
    ? EMPTY
    : info.overheat_mode
      ? "Overheat stop"
      : stalled
        ? "Fan stalled"
        : "Normal";
  return (
    <PartCard
      title='Thermal'
      tone={tone}
      verdict={verdict}
      rows={[
        { label: "ASIC", value: info ? `${formatFixed(info.temp, 1)} °C` : EMPTY },
        { label: "Regulator", value: info ? `${formatFixed(info.vrTemp, 0)} °C` : EMPTY },
        {
          label: "Fan",
          value: info ? `${info.fanspeed}% · ${info.fanrpm.toLocaleString("en-US")} rpm` : EMPTY,
          tone: stalled ? "danger" : undefined,
        },
        {
          label: "Fan control",
          value: info ? (info.autofanspeed ? "Automatic" : "Manual") : EMPTY,
        },
      ]}
    />
  );
}

function ChipCard({ info }: Props) {
  const percent = info ? percentOfExpected(info.hashRate, info.expectedHashrate) : null;
  const low = percent != null && percent < 80;
  return (
    <PartCard
      title='Chip'
      tone={!info ? "muted" : low ? "warning" : "success"}
      verdict={!info ? EMPTY : low ? "Below expected" : "Normal"}
      rows={[
        {
          label: "Hashrate",
          value: info ? `${formatFixed(info.hashRate, 1)} GH/s` : EMPTY,
          tone: low ? "warning" : undefined,
        },
        { label: "Frequency", value: info ? `${info.frequency} MHz` : EMPTY },
        {
          label: "Core voltage",
          value: info
            ? `${info.coreVoltageActual.toLocaleString("en-US")} mV · set ${info.coreVoltage.toLocaleString("en-US")}`
            : EMPTY,
        },
        { label: "Best difficulty", value: info?.bestDiff || EMPTY },
      ]}
      link={{ href: "/settings", label: "Tune in Settings" }}
    />
  );
}

function PowerCard({ info }: Props) {
  const efficiency = info ? efficiencyJPerTH(info.power, info.hashRate) : null;
  return (
    <PartCard
      title='Power'
      rows={[
        { label: "Power", value: info ? `${formatFixed(info.power, 1)} W` : EMPTY },
        {
          label: "Efficiency",
          value: efficiency != null ? `${formatFixed(efficiency, 1)} J/TH` : EMPTY,
        },
        {
          label: "Input voltage",
          value: info ? `${formatFixed(info.voltage / 1000, 2)} V` : EMPTY,
        },
        { label: "Current", value: info ? `${formatFixed(info.current / 1000, 2)} A` : EMPTY },
      ]}
    />
  );
}

function PoolCard({ info }: Props) {
  const pool = info ? activePool(info) : null;
  const total = info ? info.sharesAccepted + info.sharesRejected : 0;
  const rejectPercent = total > 0 && info ? (info.sharesRejected / total) * 100 : 0;
  const tone: Tone = !info
    ? "muted"
    : pool?.usingFallback || rejectPercent > 1
      ? "warning"
      : "success";
  const verdict = !info
    ? EMPTY
    : pool?.usingFallback
      ? "On fallback"
      : rejectPercent > 1
        ? "Rejects high"
        : "Connected";
  const worker = info ? (pool?.usingFallback ? info.fallbackStratumUser : info.stratumUser) : "";
  const fallbackReady = info
    ? poolAddress(info.fallbackStratumURL, info.fallbackStratumPort)
    : null;
  return (
    <PartCard
      title='Pool and shares'
      tone={tone}
      verdict={verdict}
      rows={[
        {
          label: "Active pool",
          value: pool?.address ?? (info ? "No pool set" : EMPTY),
          title: pool?.address ?? undefined,
        },
        {
          label: "Using",
          value: !info
            ? EMPTY
            : pool?.usingFallback
              ? "Fallback"
              : fallbackReady
                ? "Primary · fallback ready"
                : "Primary · no fallback",
        },
        {
          label: "Worker",
          value: worker ? truncateMiddle(worker, 8, 10) : EMPTY,
          title: worker || undefined,
        },
        {
          label: "Shares",
          value: info
            ? `${info.sharesAccepted.toLocaleString("en-US")} · ${info.sharesRejected.toLocaleString("en-US")} rejected`
            : EMPTY,
          tone: rejectPercent > 1 ? "warning" : undefined,
        },
      ]}
      link={{ href: "/pools", label: "Manage pools" }}
    />
  );
}

function Stat({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail?: string;
  tone?: Tone;
}) {
  return (
    <div class='flex min-w-0 flex-col gap-1 rounded-lg border border-acs-hairline px-3 py-2.5'>
      <dt class='font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-acs-ink-muted'>
        {label}
      </dt>
      <dd class={`font-mono text-xl font-semibold ${tone && tone !== "success" ? TEXT[tone] : ""}`}>
        {value}
      </dd>
      {detail && <dd class='truncate text-[11px] text-acs-ink-muted'>{detail}</dd>}
    </div>
  );
}

function ReliabilityCard({ info, diag, loaded }: Props & { loaded: boolean }) {
  const health = reliabilityHealth(diag ?? null, info);
  const tone = HEALTH_TONE[health];
  const verdict = health === "good" ? "No faults" : health === "watch" ? "Watch" : "Needs a look";

  if (loaded && (!diag || !diag.available || !diag.lifetime)) {
    return (
      <section aria-label='Reliability' class={`${CARD} flex flex-col gap-2 p-4`}>
        <h2 class='text-sm font-semibold'>Reliability</h2>
        <p class='text-[13px] text-acs-ink-muted'>
          This firmware does not report restart and error history. Update the firmware to see it.
        </p>
        <a href='/updates' class={`${LINK} self-start`}>
          Check for updates
        </a>
      </section>
    );
  }

  const life = diag?.lifetime;
  const sessionErrors = asicErrorTotal(diag?.session?.asicErrors);
  const faults = life ? FAULT_REASONS.reduce((sum, r) => sum + life.resetReasons[r], 0) : 0;

  return (
    <section
      aria-label='Reliability'
      class={`${CARD} flex flex-col gap-3 px-3.5 pb-3.5 md:px-4 md:pb-4`}
    >
      <div class='flex h-12 items-center justify-between gap-3'>
        <h2 class='text-sm font-semibold'>Reliability</h2>
        <Chip tone={life ? tone : "muted"}>{life ? verdict : "Loading"}</Chip>
      </div>
      <dl class='grid grid-cols-2 gap-2 md:grid-cols-3 rail:grid-cols-5'>
        <Stat
          label='Restarts 24 h'
          value={diag?.restarts24h == null ? EMPTY : String(diag.restarts24h)}
          detail={
            diag && diag.restarts24h == null
              ? "Clock not set yet"
              : life
                ? `${life.boots.toLocaleString("en-US")} boots in all`
                : undefined
          }
          tone={(diag?.restarts24h ?? 0) >= 3 ? "warning" : undefined}
        />
        <Stat
          label='Crashes and dips'
          value={life ? String(faults) : EMPTY}
          detail={life ? faultSummary(life.resetReasons) : undefined}
          tone={faults > 0 ? "warning" : undefined}
        />
        <Stat
          label='ASIC errors'
          value={life ? asicErrorTotal(life.asicErrors).toLocaleString("en-US") : EMPTY}
          detail={
            life ? `${sessionErrors.toLocaleString("en-US")} since the last start` : undefined
          }
          tone={sessionErrors > 0 ? "warning" : undefined}
        />
        <Stat
          label='Overheat and fan'
          value={life ? `${life.overheatEvents} · ${life.fanStalls}` : EMPTY}
          detail='Overheat · fan stalls'
          tone={life && (life.overheatEvents > 0 || life.fanStalls > 0) ? "warning" : undefined}
        />
        <Stat
          label='Run time'
          value={life ? formatHours(life.runSeconds) : EMPTY}
          detail='Lifetime'
        />
      </dl>

      {diag?.restarts && diag.restarts.length > 0 && (
        <div>
          <h3 class='mb-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-acs-ink-muted'>
            Recent starts
          </h3>
          <ul class='divide-y divide-acs-hairline'>
            {diag.restarts.map((r, i) => {
              const fault = FAULT_REASONS.includes(r.reason);
              return (
                <li
                  key={i}
                  class='flex min-h-9 items-center justify-between gap-3 py-1.5 text-[13px]'
                >
                  <span
                    class={`flex items-center gap-2 ${fault ? "text-acs-warning" : "text-acs-ink-soft"}`}
                  >
                    <span
                      class={`size-1.5 rounded-full ${fault ? DOT.warning : DOT.muted}`}
                      aria-hidden='true'
                    />
                    {RESET_LABELS[r.reason] ?? r.reason}
                    {i === 0 && <span class='text-acs-ink-muted'>(this start)</span>}
                  </span>
                  <span class='min-w-0 truncate text-right font-mono text-acs-ink-muted'>
                    {r.at ? new Date(r.at * 1000).toLocaleString() : "Time unknown"}
                    <span class='hidden md:inline'>
                      {" "}
                      · ran {formatDuration(r.previousRunSeconds)} before · {r.firmware}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {diag?.lastCrash && (
        <p class='rounded-lg border border-acs-hairline px-3 py-2 text-[13px] text-acs-ink-soft'>
          Last crash in task <span class='font-mono'>{diag.lastCrash.task}</span> at{" "}
          <span class='font-mono'>{diag.lastCrash.pc}</span>. The support file holds the full trace.
        </p>
      )}

      <div class='flex flex-wrap gap-x-4 gap-y-1'>
        <a href='/logs' class={LINK}>
          View error log
        </a>
        <button
          type='button'
          class={LINK}
          onClick={() =>
            document.getElementById("history")?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
        >
          View history
        </button>
      </div>
    </section>
  );
}
