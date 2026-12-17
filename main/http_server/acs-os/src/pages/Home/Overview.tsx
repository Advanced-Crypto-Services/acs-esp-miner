import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { ChartCard } from "../../components/Chart/ChartCard";
import {
  RETENTION_SECONDS,
  appendReading,
  loadReadings,
  mergeReadings,
  nowSeconds,
  parseStatistics,
  saveReadings,
  type ChartRangeKey,
  type Reading,
} from "../../components/Chart/history";
import { getStatistics, getSystemInfo, type SystemInfo } from "../../utils/api";
import { formatUptime } from "../../utils/formatters";
import { logger } from "../../utils/logger";
import {
  activePool,
  efficiencyJPerTH,
  formatFixed,
  percentOfExpected,
  poolAddress,
  truncateMiddle,
} from "./overviewMetrics";

const POLL_MS = 10_000;
const DEFAULT_RANGE: ChartRangeKey = "6h";
const HISTORY_KEY = "overview_hashrate_history";
/** Where the old chart kept its history. Removed once, to free the space. */
const LEGACY_HISTORY_KEY = "chart_data_hashRate";
const EMPTY = "—";

const CARD = "min-w-0 rounded-xl border border-acs-hairline bg-acs-panel";

interface SystemInfoState {
  info: SystemInfo | null;
  /** The last request failed. info then holds the last values that arrived, if any. */
  failed: boolean;
}

function useSystemInfo(): SystemInfoState {
  const [state, setState] = useState<SystemInfoState>({ info: null, failed: false });

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const info = await getSystemInfo();
        if (!cancelled) setState({ info, failed: false });
      } catch (error) {
        logger.error("Failed to load system information for Overview:", error);
        if (!cancelled) setState((prev) => ({ ...prev, failed: true }));
      }
    };
    void load();
    const interval = setInterval(() => void load(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  return state;
}

/**
 * Records the hashrate from each poll, so the chart needs no polling of its own. On mount it also
 * merges in the history the miner keeps, so a fresh browser shows the full range at once.
 */
function useHashrateHistory(info: SystemInfo | null): Reading[] {
  const [history, setHistory] = useState<Reading[]>(() =>
    loadReadings(HISTORY_KEY, nowSeconds(), RETENTION_SECONDS)
  );

  useEffect(() => {
    try {
      window.localStorage.removeItem(LEGACY_HISTORY_KEY);
    } catch (error) {
      logger.warn("Failed to remove the old chart history:", error);
    }
  }, []);

  // Firmware that keeps history reports statsWindowSeconds. The backfill waits for that, and a
  // failed fetch tries again on the next poll, so a miner that was briefly unreachable at page
  // load still fills the chart.
  const backfill = useRef<"idle" | "loading" | "done">("idle");
  const keepsHistory = info?.statsWindowSeconds !== undefined;
  useEffect(() => {
    if (!keepsHistory || backfill.current !== "idle") return;
    backfill.current = "loading";
    getStatistics()
      .then((json) => {
        backfill.current = "done";
        const device = parseStatistics(json, Date.now());
        const cutoff = nowSeconds() - RETENTION_SECONDS;
        setHistory((prev) => mergeReadings(prev, device).filter((r) => r.time > cutoff));
      })
      .catch((error: unknown) => {
        backfill.current = "idle";
        logger.info("Miner history is not available yet; will retry on the next poll:", error);
      });
  }, [info, keepsHistory]);

  // A failed poll keeps the same info object, so each reading is recorded once.
  useEffect(() => {
    if (!info) return;
    const reading = { time: nowSeconds(), value: Math.round(info.hashRate * 100) / 100 };
    setHistory((prev) => appendReading(prev, reading, RETENTION_SECONDS));
  }, [info]);

  useEffect(() => {
    if (history.length > 0) saveReadings(HISTORY_KEY, history);
  }, [history]);

  return history;
}

export function Overview() {
  const { info, failed } = useSystemInfo();
  const history = useHashrateHistory(info);
  const [rangeKey, setRangeKey] = useState<ChartRangeKey>(DEFAULT_RANGE);

  const subtitle = info
    ? `${info.ASICModel} · board ${info.boardVersion} · up ${formatUptime(info.uptimeSeconds)}`
    : EMPTY;

  return (
    <div class='flex max-w-6xl flex-col gap-3 pb-8 text-left text-acs-ink md:gap-4 rail:gap-5'>
      {/* On wide screens the status strip sits beside the title, so the charts start higher. */}
      <header class='flex flex-col gap-3 md:gap-4 rail:gap-5 wide:flex-row wide:items-center wide:gap-6'>
        <div class='flex shrink-0 flex-col gap-1'>
          <h1 class='text-[27px] font-semibold leading-[1.1] tracking-[-0.035em] md:text-[32px]'>
            Overview
          </h1>
          <p class='font-mono text-[11px] text-acs-ink-muted md:text-xs'>{subtitle}</p>
        </div>
        <div class='min-w-0 wide:flex-1'>
          <StatusStrip info={info} failed={failed} />
        </div>
      </header>
      <Numbers info={info} />
      <ChartCard
        title='Hashrate'
        history={history}
        rangeKey={rangeKey}
        onRangeChange={setRangeKey}
        referenceValue={info?.expectedHashrate || undefined}
        referenceLabel='Expected'
        deviceWindowSeconds={info?.statsWindowSeconds}
      />
      <div class='grid gap-3 md:grid-cols-2'>
        <PoolCard info={info} />
        <DeviceCard info={info} />
      </div>
    </div>
  );
}

interface InfoProps {
  info: SystemInfo | null;
}

type Tone = "success" | "warning" | "danger";

const DOT: Record<Tone, string> = {
  success: "bg-acs-success",
  warning: "bg-acs-warning",
  danger: "bg-acs-danger",
};

const TEXT: Record<Tone, string> = {
  success: "text-acs-ink",
  warning: "text-acs-warning",
  danger: "text-acs-danger",
};

function StatusStrip({ info, failed }: InfoProps & { failed: boolean }) {
  if (!info) {
    const tone: Tone = failed ? "danger" : "warning";
    return (
      <div
        role='status'
        class={`${CARD} flex items-center gap-2 px-3.5 py-3 text-sm ${TEXT[tone]}`}
      >
        <span class={`size-2 shrink-0 rounded-full ${DOT[tone]}`} aria-hidden='true' />
        {failed
          ? "The miner is not responding. Overview tries again every 10 seconds."
          : "Connecting to the miner…"}
      </div>
    );
  }

  const pool = activePool(info);
  const mining = info.hashRate > 0;
  const lead: Tone = failed ? "danger" : mining ? "success" : "warning";
  const items: { text: string; tone?: Tone }[] = [
    pool.usingFallback
      ? { text: "Fallback pool in use", tone: "warning" }
      : { text: "Primary pool in use" },
    info.overheat_mode ? { text: "Overheat mode on", tone: "danger" } : { text: "No overheat" },
    {
      text: `Shares ${info.sharesAccepted.toLocaleString("en-US")} accepted · ${info.sharesRejected.toLocaleString("en-US")} rejected`,
    },
  ];

  // From the rail breakpoint the strip is one line: the shares and pool facts never wrap, and the
  // pool address truncates first. The Pool card below always shows the full address.
  return (
    <div
      role='status'
      class={`${CARD} flex flex-col gap-1 px-3.5 py-3 text-[13px] leading-[18px] md:gap-2 md:px-[18px] md:py-3.5 md:text-sm md:leading-5 rail:flex-row rail:items-center rail:gap-0`}
    >
      <p class={`flex min-w-0 items-center gap-2 ${TEXT[lead]} rail:pr-3 wide:pr-[18px]`}>
        <span class={`size-2 shrink-0 rounded-full ${DOT[lead]}`} aria-hidden='true' />
        <span class='min-w-0 truncate' title={pool.address ?? undefined}>
          {failed
            ? "No reply from the miner. Last pool "
            : mining
              ? "Mining on "
              : "Not mining on "}
          <span class='font-mono'>{pool.address ?? "no pool set"}</span>
        </span>
      </p>
      <ul class='flex flex-col gap-1 pl-4 text-acs-ink-soft md:flex-row md:flex-wrap md:divide-x md:divide-acs-hairline md:pl-0 rail:shrink-0 rail:flex-nowrap rail:whitespace-nowrap rail:border-l rail:border-acs-hairline'>
        {items.map((item) => (
          <li
            key={item.text}
            class={`md:px-3.5 md:first:pl-0 rail:px-3 rail:first:pl-3 wide:px-[18px] wide:first:pl-[18px] ${item.tone ? TEXT[item.tone] : ""}`}
          >
            {item.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface TileProps {
  label: string;
  value: string;
  unit?: string;
  detail?: ComponentChildren;
  /** Share of a bar to fill, 0 to 100. */
  progress?: number | null;
  class?: string;
  valueClass?: string;
  detailClass?: string;
}

function Tile({
  label,
  value,
  unit,
  detail,
  progress,
  class: className = "",
  valueClass = "text-[22px] md:text-3xl",
  detailClass = "",
}: TileProps) {
  return (
    <div class={`${CARD} flex flex-col gap-1.5 px-3.5 py-3 md:p-[18px] ${className}`}>
      <dt class='font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-acs-ink-muted'>
        {label}
      </dt>
      <dd class={`font-mono font-semibold tracking-[-0.02em] ${valueClass}`}>
        {value}
        {unit && (
          <span class='ml-1.5 font-sans text-xs font-medium tracking-normal text-acs-ink-muted'>
            {unit}
          </span>
        )}
      </dd>
      {detail && <dd class={`text-xs text-acs-ink-muted ${detailClass}`}>{detail}</dd>}
      {progress != null && (
        <dd aria-hidden='true' class='mt-0.5 h-1 overflow-hidden rounded-full bg-acs-hairline'>
          <span class='block h-1 bg-acs-accent' style={{ width: `${Math.min(progress, 100)}%` }} />
        </dd>
      )}
    </div>
  );
}

function Numbers({ info }: InfoProps) {
  const percent = info ? percentOfExpected(info.hashRate, info.expectedHashrate) : null;
  const efficiency = info ? efficiencyJPerTH(info.power, info.hashRate) : null;

  const hashrateDetail =
    info && percent != null
      ? `${percent}% of ${formatFixed(info.expectedHashrate, 0)} GH/s expected`
      : "Expected hashrate not reported";

  return (
    <dl class='grid grid-cols-2 gap-2 md:gap-3 rail:grid-cols-4'>
      <Tile
        label='Hashrate'
        value={info ? formatFixed(info.hashRate, 1) : EMPTY}
        unit='GH/s'
        detail={info ? hashrateDetail : null}
        progress={percent}
        class='col-span-2 md:col-span-1'
        valueClass='text-[32px] md:text-3xl'
      />
      <Tile
        label='ASIC temp'
        value={info ? formatFixed(info.temp, 1) : EMPTY}
        unit='°C'
        detail={
          info && (
            <>
              <span class='md:hidden'>Regulator</span>
              <span class='hidden md:inline'>Voltage regulator</span> {formatFixed(info.vrTemp, 0)}{" "}
              °C
            </>
          )
        }
      />
      <Tile
        label='Power'
        value={info ? formatFixed(info.power, 1) : EMPTY}
        unit='W'
        detail={
          info && (
            <>
              {efficiency != null ? `${formatFixed(efficiency, 1)} J/TH` : "J/TH —"}
              <span class='hidden md:inline'> · {formatFixed(info.voltage / 1000, 2)} V in</span>
            </>
          )
        }
      />
      {/* On a phone this tile is one row, so the four numbers fit above the fold. */}
      <Tile
        label='Best difficulty'
        value={info?.bestDiff || EMPTY}
        detail={info?.bestSessionDiff ? `This session ${info.bestSessionDiff}` : null}
        class='col-span-2 flex-row items-center justify-between md:col-span-1 md:flex-col md:items-stretch md:justify-start'
        valueClass='text-[15px] md:text-3xl'
        detailClass='hidden md:block'
      />
    </dl>
  );
}

interface DetailRow {
  label: string;
  value: ComponentChildren;
  /** The full value, for a hover title when the shown value is shortened. */
  title?: string;
  class?: string;
}

function DetailCard({
  title,
  href,
  linkLabel,
  rows,
}: {
  title: string;
  href: string;
  linkLabel: string;
  rows: DetailRow[];
}) {
  return (
    <section aria-label={title} class={`${CARD} flex flex-col px-3.5 pb-2.5 md:px-4 md:pb-3`}>
      <div class='flex h-11 items-center justify-between'>
        <h2 class='text-sm font-semibold'>{title}</h2>
        <a
          href={href}
          class='-mr-1 flex h-11 items-center px-1 text-[13px] text-acs-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-acs-accent'
        >
          {linkLabel}
        </a>
      </div>
      <dl class='divide-y divide-acs-hairline'>
        {rows.map((row) => (
          <div
            key={row.label}
            class={`flex h-9 items-center justify-between gap-3 ${row.class ?? ""}`}
          >
            <dt class='shrink-0 text-[13px] text-acs-ink-muted'>{row.label}</dt>
            <dd title={row.title} class='min-w-0 truncate font-mono text-[13px] text-acs-ink-soft'>
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function PoolCard({ info }: InfoProps) {
  const worker = info?.stratumUser ?? "";
  return (
    <DetailCard
      title='Pool'
      href='/pools'
      linkLabel='Edit pool'
      rows={[
        {
          label: "Pool",
          value: info ? (poolAddress(info.stratumURL, info.stratumPort) ?? EMPTY) : EMPTY,
        },
        {
          label: "Worker",
          value: worker ? truncateMiddle(worker, 8, 12) : EMPTY,
          title: worker || undefined,
        },
        {
          label: "Fallback",
          value: info
            ? (poolAddress(info.fallbackStratumURL, info.fallbackStratumPort) ?? EMPTY)
            : EMPTY,
        },
        {
          label: "Pool difficulty",
          value: info ? info.stratumDiff.toLocaleString("en-US") : EMPTY,
        },
      ]}
    />
  );
}

function DeviceCard({ info }: InfoProps) {
  const volts = (millivolts: number) => `${formatFixed(millivolts / 1000, 2)} V`;
  return (
    <DetailCard
      title='Device'
      href='/settings'
      linkLabel='Settings'
      rows={[
        { label: "ASIC", value: info ? `${info.ASICModel} × ${info.asicCount}` : EMPTY },
        { label: "Frequency", value: info ? `${info.frequency} MHz` : EMPTY },
        {
          label: "Core voltage",
          value: info ? (
            <>
              {info.coreVoltageActual.toLocaleString("en-US")} mV
              <span class='hidden rail:inline'>
                {" "}
                · set {info.coreVoltage.toLocaleString("en-US")}
              </span>
            </>
          ) : (
            EMPTY
          ),
        },
        // The power tile shows input voltage from tablet width up; a phone shows it here.
        { label: "Input voltage", value: info ? volts(info.voltage) : EMPTY, class: "md:hidden" },
        {
          label: "Fan",
          value: info ? `${info.fanspeed}% · ${info.fanrpm.toLocaleString("en-US")} rpm` : EMPTY,
        },
      ]}
    />
  );
}
