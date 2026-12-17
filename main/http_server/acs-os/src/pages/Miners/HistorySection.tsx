import { ChevronDown } from "lucide-preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { Chart } from "../../components/Chart/Chart";
import { hideGaps, nowSeconds, toSeries } from "../../components/Chart/history";
import { logger } from "../../utils/logger";
import type { SystemInfo } from "../../utils/types/systemInfo";
import { RESET_LABELS, type Diagnostics } from "./diagnostics";
import {
  METRICS,
  csvFileName,
  eventsBetween,
  fetchLiveTable,
  fetchSavedHistory,
  readingsFor,
  summarize,
  toCsv,
  type EventKind,
  type SavedHistory,
  type SavedHour,
  type Table,
} from "./history";

const LIVE_POLL_MS = 60_000;
const HOUR = 3600;

const RANGES = [
  { key: "1h", label: "1 h", seconds: HOUR },
  { key: "6h", label: "6 h", seconds: 6 * HOUR },
  { key: "24h", label: "24 h", seconds: 24 * HOUR },
] as const;

type RangeKey = (typeof RANGES)[number]["key"];
type ViewKey = "live" | "previous" | "overheat";

const SAVED_LABEL: Record<SavedHour["reason"], string> = {
  restart: "the restart",
  overheat: "the overheat stop",
  periodic: "the miner stopped without warning (crash or power loss)",
};

const EVENT_DOT: Record<EventKind, string> = {
  restart: "bg-acs-ink-muted",
  crash: "bg-acs-warning",
  overheat: "bg-acs-danger",
};

const SEGMENT =
  "min-h-11 rounded-md px-3 text-[13px] transition-colors duration-[120ms] motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-acs-accent rail:min-h-8";

function Segmented<K extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
}) {
  return (
    <div
      role='group'
      aria-label={label}
      class='flex gap-0.5 rounded-lg border border-acs-hairline p-0.5'
    >
      {options.map((option) => {
        const active = option.key === value;
        return (
          <button
            key={option.key}
            type='button'
            aria-pressed={active}
            onClick={() => onChange(option.key)}
            class={`${SEGMENT} ${
              active
                ? "bg-acs-hairline font-semibold text-acs-ink"
                : "text-acs-ink-muted hover:text-acs-ink"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function format(value: number, digits: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatClock(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function useLiveTable(): { table: Table | null; failed: boolean } {
  const [state, setState] = useState<{ table: Table | null; failed: boolean }>({
    table: null,
    failed: false,
  });
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const table = await fetchLiveTable();
        if (!cancelled) setState({ table, failed: false });
      } catch (error) {
        logger.warn("Miner history is not available:", error);
        if (!cancelled) setState((prev) => ({ ...prev, failed: true }));
      }
    };
    void run();
    const interval = setInterval(() => void run(), LIVE_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);
  return state;
}

function useSavedHistory(): SavedHistory | null {
  const [saved, setSaved] = useState<SavedHistory | null>(null);
  useEffect(() => {
    fetchSavedHistory()
      .then(setSaved)
      .catch((error) => logger.warn("Saved history is not available:", error));
  }, []);
  return saved;
}

export function HistorySection({
  info,
  diag,
}: {
  info: SystemInfo | null;
  diag: Diagnostics | null;
}) {
  const { table: live, failed } = useLiveTable();
  const saved = useSavedHistory();
  const [view, setView] = useState<ViewKey>("live");
  const [rangeKey, setRangeKey] = useState<RangeKey>("6h");
  const [metricKey, setMetricKey] = useState("hashRate");

  const savedHour =
    view === "previous" ? saved?.previous : view === "overheat" ? saved?.lastOverheat : null;
  const table = view === "live" ? live : (savedHour ?? null);
  const metric = METRICS.find((m) => m.key === metricKey) ?? METRICS[0];
  const clockSet = view === "live" ? true : savedHour?.savedAt != null;

  const range = RANGES.find((r) => r.key === rangeKey) ?? RANGES[1];
  const lastTime = table?.rows.length ? table.rows[table.rows.length - 1].time : nowSeconds();
  const end = view === "live" ? nowSeconds() : lastTime;
  const span = view === "live" ? range.seconds : HOUR;
  const start = end - span;

  const readings = useMemo(() => readingsFor(table, metric.key), [table, metric.key]);
  const series = useMemo(() => hideGaps(toSeries(readings, end, span, 60)), [readings, end, span]);
  const summary = summarize(readings, start);
  // A saved hour ends just before the restart it records, so look a few minutes past its end.
  const eventsEnd = view === "live" ? end : end + 5 * 60;
  const events = clockSet
    ? eventsBetween(diag?.restarts, saved, start, eventsEnd, RESET_LABELS)
    : [];

  const views: { key: ViewKey; label: string }[] = [{ key: "live", label: "Since restart" }];
  if (saved?.previous) views.push({ key: "previous", label: "Before last restart" });
  if (saved?.lastOverheat) views.push({ key: "overheat", label: "Before overheat" });

  const keepsHours = info?.statsWindowSeconds ? Math.round(info.statsWindowSeconds / HOUR) : null;
  const serial = diag?.device.serialNumber || info?.serialnumber || "";
  const errorMetric = metric.key === "asicErrors";

  const stats = summary
    ? errorMetric
      ? [
          { label: "In view", value: format(summary.total, 0) },
          { label: "Worst minute", value: format(summary.max, 0) },
        ]
      : [
          { label: "Latest", value: format(summary.latest, metric.digits) },
          { label: "Average", value: format(summary.average, metric.digits) },
          { label: "Low", value: format(summary.min, metric.digits) },
          { label: "High", value: format(summary.max, metric.digits) },
        ]
    : [];

  if (failed && !live && !saved?.previous && !saved?.lastOverheat) {
    return (
      <section
        aria-label='History'
        class='flex flex-col gap-2 rounded-xl border border-acs-hairline bg-acs-panel p-4'
      >
        <h2 class='text-sm font-semibold'>History</h2>
        <p class='text-[13px] text-acs-ink-muted'>
          This firmware does not keep history. Update the firmware to see charts here.
        </p>
      </section>
    );
  }

  return (
    <section
      aria-labelledby='history-title'
      class='flex min-w-0 flex-col gap-3 rounded-xl border border-acs-hairline bg-acs-panel p-3.5 md:p-[18px]'
    >
      <div class='flex flex-wrap items-center justify-between gap-x-4 gap-y-2'>
        <h2 id='history-title' class='text-sm font-semibold'>
          History
        </h2>
        <div class='flex flex-wrap items-center gap-2'>
          {views.length > 1 && (
            <Segmented<ViewKey>
              label='History source'
              options={views}
              value={view}
              onChange={setView}
            />
          )}
          {view === "live" && (
            <Segmented<RangeKey>
              label='Time range'
              options={RANGES.map((r) => ({ key: r.key, label: r.label }))}
              value={rangeKey}
              onChange={setRangeKey}
            />
          )}
        </div>
      </div>

      <div class='flex flex-wrap items-center justify-between gap-x-4 gap-y-2'>
        <label class='relative md:hidden'>
          <span class='sr-only'>Reading</span>
          <select
            value={metric.key}
            onChange={(event) => setMetricKey(event.currentTarget.value)}
            class='h-11 appearance-none rounded-lg border border-acs-hairline bg-acs-panel pl-3 pr-9 text-[13px] text-acs-ink focus-visible:outline-2 focus-visible:outline-acs-accent'
          >
            {METRICS.filter((m) => !table || table.columns.includes(m.key)).map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden='true'
            class='pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-acs-ink-muted'
          />
        </label>
        <div class='hidden md:block'>
          <Segmented
            label='Reading'
            options={METRICS.filter((m) => !table || table.columns.includes(m.key))}
            value={metric.key}
            onChange={setMetricKey}
          />
        </div>
        <span class='text-xs text-acs-ink-muted'>{metric.unit}</span>
      </div>

      {stats.length > 0 && (
        <dl class='grid grid-cols-2 gap-x-4 gap-y-2 md:grid-cols-4'>
          {stats.map((stat) => (
            <div key={stat.label} class='min-w-0'>
              <dt class='text-xs text-acs-ink-muted'>{stat.label}</dt>
              <dd class='font-mono text-[17px] font-semibold tabular-nums'>{stat.value}</dd>
            </div>
          ))}
        </dl>
      )}

      <div class='relative'>
        <Chart data={series} class='h-44 md:h-56 rail:h-64' />
        {!summary && (
          <p class='absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-acs-ink-muted'>
            {view === "live" && !live
              ? "Loading history…"
              : "No readings in this range yet. The first one arrives a minute after a restart."}
          </p>
        )}
      </div>

      {view !== "live" && savedHour && (
        <p class='text-[13px] text-acs-ink-soft'>
          The hour before {SAVED_LABEL[savedHour.reason]}
          {savedHour.savedAt != null ? `, saved ${formatClock(savedHour.savedAt)}` : ""}.
          {!clockSet && " The clock was not set, so times count from the first reading."}
        </p>
      )}

      <div class='flex flex-col gap-1'>
        <h3 class='text-xs font-semibold uppercase tracking-[0.06em] text-acs-ink-muted'>
          What happened
        </h3>
        {events.length === 0 ? (
          <p class='text-[13px] text-acs-ink-muted'>No restarts or overheat stops in this view.</p>
        ) : (
          <ul class='divide-y divide-acs-hairline'>
            {events.map((event) => (
              <li
                key={`${event.kind}-${event.time}`}
                class='flex min-h-9 items-center justify-between gap-3 py-1.5 text-[13px]'
              >
                <span class='flex items-center gap-2 text-acs-ink-soft'>
                  <span
                    class={`size-1.5 rounded-full ${EVENT_DOT[event.kind]}`}
                    aria-hidden='true'
                  />
                  {event.label}
                </span>
                <span class='font-mono text-acs-ink-muted'>{formatClock(event.time)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div class='flex flex-wrap items-center justify-between gap-x-4 gap-y-2'>
        <p class='text-xs text-acs-ink-muted'>
          {keepsHours
            ? `This miner keeps the last ${keepsHours} hours in memory. A restart clears it, so it saves the last hour to flash first.`
            : "A restart clears the live history. The miner saves the last hour to flash first."}
        </p>
        <button
          type='button'
          disabled={!table || table.rows.length === 0}
          onClick={() =>
            table && download(csvFileName(serial, view, Date.now()), toCsv(table, clockSet))
          }
          class='min-h-11 rounded-lg border border-acs-hairline px-3.5 text-[13px] font-medium text-acs-ink hover:bg-acs-hairline focus-visible:outline-2 focus-visible:outline-acs-accent disabled:opacity-40 rail:min-h-9'
        >
          Download CSV
        </button>
      </div>
    </section>
  );
}
