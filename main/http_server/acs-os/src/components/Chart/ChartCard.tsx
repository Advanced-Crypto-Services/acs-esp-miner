import { ChevronDown } from "lucide-preact";
import { useMemo } from "preact/hooks";
import { Chart } from "./Chart";
import {
  CHART_RANGES,
  RETENTION_SECONDS,
  hideGaps,
  nowSeconds,
  toSeries,
  type ChartRangeKey,
  type Reading,
} from "./history";

interface ChartCardProps {
  title: string;
  history: Reading[];
  rangeKey: ChartRangeKey;
  onRangeChange: (key: ChartRangeKey) => void;
  /** Drawn as a dashed line, such as the hashrate the chip should reach. */
  referenceValue?: number;
  referenceLabel?: string;
  /** History the miner keeps, in seconds. Missing or 0 means only this browser records it. */
  deviceWindowSeconds?: number;
}

const RANGE_BUTTON =
  "h-11 rounded-md px-3.5 text-[13px] transition-colors duration-[120ms] motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-acs-accent rail:h-8 rail:px-3 rail:text-xs";

function isRangeKey(key: string): key is ChartRangeKey {
  return CHART_RANGES.some((range) => range.key === key);
}

export function ChartCard({
  title,
  history,
  rangeKey,
  onRangeChange,
  referenceValue,
  referenceLabel,
  deviceWindowSeconds,
}: ChartCardProps) {
  const range = CHART_RANGES.find((option) => option.key === rangeKey) ?? CHART_RANGES[0];
  // history changes with every poll, so "now" moves forward with it.
  const series = useMemo(
    () => hideGaps(toSeries(history, nowSeconds(), range.seconds)),
    [history, range]
  );
  const empty = !series.some((point) => "value" in point);

  return (
    <section
      aria-labelledby='chart-title'
      class='flex min-w-0 flex-col gap-2 rounded-xl border border-acs-hairline bg-acs-panel p-3.5 md:gap-3 md:p-[18px]'
    >
      <div class='flex flex-wrap items-center justify-between gap-x-4 gap-y-2'>
        <div class='flex flex-wrap items-center gap-x-5 gap-y-1'>
          <h2 id='chart-title' class='text-sm font-semibold'>
            {title}
          </h2>
          {referenceValue ? (
            <span class='flex items-center gap-3.5 text-xs text-acs-ink-muted'>
              <span class='flex items-center gap-1.5'>
                <span class='h-0.5 w-3.5 bg-acs-accent' aria-hidden='true' />
                Measured
              </span>
              <span class='flex items-center gap-1.5'>
                <span
                  class='w-3.5 border-t border-dashed border-acs-ink-muted'
                  aria-hidden='true'
                />
                {referenceLabel}
              </span>
            </span>
          ) : null}
        </div>

        <label class='relative md:hidden'>
          <span class='sr-only'>Chart range</span>
          <select
            value={rangeKey}
            onChange={(event) => {
              const key = event.currentTarget.value;
              if (isRangeKey(key)) onRangeChange(key);
            }}
            class='h-11 appearance-none rounded-lg border border-acs-hairline bg-acs-panel pl-3 pr-9 text-[13px] text-acs-ink focus-visible:outline-2 focus-visible:outline-acs-accent'
          >
            {CHART_RANGES.map((option) => (
              <option key={option.key} value={option.key}>
                Last {option.label}
              </option>
            ))}
          </select>
          {/* The native arrow sits at a browser-chosen spot; this one matches the left padding. */}
          <ChevronDown
            aria-hidden='true'
            class='pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-acs-ink-muted'
          />
        </label>

        <div
          role='group'
          aria-label='Chart range'
          class='hidden gap-0.5 rounded-lg border border-acs-hairline p-0.5 md:flex'
        >
          {CHART_RANGES.map((option) => {
            const active = option.key === rangeKey;
            return (
              <button
                key={option.key}
                type='button'
                aria-pressed={active}
                onClick={() => onRangeChange(option.key)}
                class={`${RANGE_BUTTON} ${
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
      </div>

      <div class='relative'>
        <Chart data={series} referenceValue={referenceValue} class='h-40 md:h-56 rail:h-60' />
        {empty && (
          <p class='absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-acs-ink-muted'>
            No readings in this range yet.
          </p>
        )}
      </div>

      <p class='text-xs text-acs-ink-muted'>
        {deviceWindowSeconds ? (
          <>
            This miner keeps the last {Math.round(deviceWindowSeconds / 3600)}&nbsp;hours. While
            Overview is open, this browser adds a reading every 10&nbsp;seconds.
          </>
        ) : (
          <>
            This browser records the chart while Overview is open, and keeps the last{" "}
            {RETENTION_SECONDS / 3600}&nbsp;hours.
          </>
        )}
      </p>
    </section>
  );
}
