import { ChevronDown, Copy, Download, Link2, X } from "lucide-preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { logger } from "../../utils/logger";
import {
  AREA_LABEL,
  LEVELS,
  LEVEL_LABEL,
  LEVEL_MARK,
  around,
  bucketByHour,
  countBy,
  describe,
  eventJson,
  fetchLogData,
  isProblem,
  markOf,
  matches,
  needsAttention,
  parseConsoleLine,
  parseMark,
  rowDay,
  rowTime,
  type ConsoleLine,
  type Filters,
  type Level,
  type LogData,
  type LogEntry,
  type SeenMark,
} from "./events";

const POLL_MS = 10_000;
const SEEN_KEY = "acs.logs.seen";
const CONSOLE_MAX_LINES = 1000;
const HISTOGRAM_HOURS = 24;

const CARD = "min-w-0 rounded-xl border border-acs-hairline bg-acs-panel";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-acs-accent";
const SEGMENT = `min-h-11 rounded-md px-3 text-[13px] transition-colors duration-[120ms] motion-reduce:transition-none rail:min-h-8 ${FOCUS}`;
const SMALL_BUTTON = `inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-acs-hairline px-3 text-[13px] text-acs-ink-soft hover:bg-acs-surface-hover hover:text-acs-ink rail:min-h-8 ${FOCUS}`;
const HEADING = "text-xs font-semibold uppercase tracking-[0.06em] text-acs-ink-muted";

type TabKey = "events" | "console";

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
    <div role='group' aria-label={label} class='flex gap-0.5 rounded-lg border border-acs-hairline p-0.5'>
      {options.map((option) => {
        const active = option.key === value;
        return (
          <button
            key={option.key}
            type='button'
            aria-pressed={active}
            onClick={() => onChange(option.key)}
            class={`${SEGMENT} ${
              active ? "bg-acs-hairline font-semibold text-acs-ink" : "text-acs-ink-muted hover:text-acs-ink"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function Mark({ level, class: extra = "" }: { level: Level; class?: string }) {
  return <span aria-hidden='true' class={`w-[3px] shrink-0 self-stretch rounded-full ${LEVEL_MARK[level]} ${extra}`} />;
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

async function copy(text: string): Promise<boolean> {
  try {
    await window.navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function stamp(): string {
  return new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
}

function readSeen(): SeenMark | null {
  try {
    return parseMark(window.localStorage.getItem(SEEN_KEY));
  } catch {
    return null;
  }
}

function writeSeen(mark: SeenMark) {
  try {
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(mark));
  } catch {
    // Private mode: the card comes back on the next visit.
  }
}

function eventFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get("event");
}

function linkFor(entry: LogEntry): string {
  return `${window.location.origin}/logs?event=${encodeURIComponent(entry.id)}`;
}

/* ---------------------------------------------------------------- data */

function useLogData() {
  const [state, setState] = useState<{ data: LogData | null; failed: boolean }>({ data: null, failed: false });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const data = await fetchLogData();
        if (!cancelled) setState({ data, failed: false });
      } catch (error) {
        logger.warn("Event log is not available:", error);
        if (!cancelled) setState((prev) => ({ ...prev, failed: true }));
      }
    };
    void run();
    const interval = setInterval(() => void run(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [tick]);
  return { ...state, refresh: () => setTick((t) => t + 1) };
}

/* ------------------------------------------------------ needs attention */

function NeedsAttention({
  entries,
  onOpen,
  onSeen,
}: {
  entries: LogEntry[];
  onOpen: (entry: LogEntry) => void;
  onSeen: () => void;
}) {
  if (entries.length === 0) {
    return (
      <section aria-label='Needs attention' class={`${CARD} flex items-center gap-3 px-3.5 py-3 md:px-4`}>
        <span aria-hidden='true' class='size-1.5 rounded-full bg-acs-success' />
        <p class='text-[13px] text-acs-ink-soft'>Nothing new needs attention.</p>
      </section>
    );
  }
  const shown = entries.slice(0, 4);
  return (
    <section aria-labelledby='attention-title' class={`${CARD} flex flex-col gap-2 px-3.5 pb-2 pt-1 md:px-4`}>
      <div class='flex min-h-12 items-center justify-between gap-3'>
        <h2 id='attention-title' class='text-sm font-semibold'>
          Needs attention <span class='font-normal text-acs-ink-muted'>({entries.length} new)</span>
        </h2>
        <button type='button' onClick={onSeen} class={SMALL_BUTTON}>
          Mark all as seen
        </button>
      </div>
      <ul class='divide-y divide-acs-hairline'>
        {shown.map((entry) => (
          <li key={entry.id}>
            <button
              type='button'
              onClick={() => onOpen(entry)}
              class={`flex min-h-11 w-full items-center gap-3 py-1.5 text-left text-[13px] hover:bg-acs-surface-hover ${FOCUS}`}
            >
              <Mark level={entry.level} class='min-h-5' />
              <span class='min-w-0 flex-1 truncate text-acs-ink'>{entry.message}</span>
              <span class='hidden font-mono text-xs text-acs-ink-muted sm:inline'>
                {LEVEL_LABEL[entry.level]} · {AREA_LABEL[entry.area] ?? entry.area}
              </span>
              <span class='font-mono text-xs text-acs-ink-muted'>{rowTime(entry)}</span>
            </button>
          </li>
        ))}
      </ul>
      {entries.length > shown.length && (
        <p class='pb-1 text-xs text-acs-ink-muted'>
          {entries.length - shown.length} more in the list below.
        </p>
      )}
    </section>
  );
}

/* ---------------------------------------------------------- histogram */

function Histogram({ entries, now }: { entries: LogEntry[]; now: number }) {
  const buckets = useMemo(() => bucketByHour(entries, now, HISTOGRAM_HOURS), [entries, now]);
  const max = Math.max(1, ...buckets.map((b) => b.count));
  const total = buckets.reduce((sum, b) => sum + b.count, 0);
  const label = (start: number) =>
    new Date(start * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return (
    <figure class='flex flex-col gap-1.5'>
      <figcaption class='flex items-baseline justify-between text-xs text-acs-ink-muted'>
        <span>Events per hour, last 24 h</span>
        <span class='font-mono'>{total}</span>
      </figcaption>
      <div class='flex h-12 items-end gap-[3px]' role='img' aria-label={`${total} events in the last 24 hours`}>
        {buckets.map((bucket) => (
          <span
            key={bucket.start}
            title={`${label(bucket.start)}: ${bucket.count}`}
            class={`flex-1 rounded-t-[2px] ${
              bucket.count === 0
                ? "bg-acs-hairline"
                : bucket.worst && isProblem(bucket.worst)
                  ? LEVEL_MARK[bucket.worst]
                  : "bg-acs-ink-muted/50"
            }`}
            style={{ height: `${bucket.count === 0 ? 2 : Math.max(4, (bucket.count / max) * 48)}px` }}
          />
        ))}
      </div>
      <div class='flex justify-between font-mono text-[11px] text-acs-ink-muted'>
        <span>{label(buckets[0].start)}</span>
        <span class='hidden sm:inline'>{label(buckets[12].start)}</span>
        <span>now</span>
      </div>
    </figure>
  );
}

/* ------------------------------------------------------------ filters */

function toggle<T>(set: Set<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

function FilterList<K extends string>({
  title,
  items,
  selected,
  onToggle,
  mark,
}: {
  title: string;
  items: { key: K; label: string; count: number }[];
  selected: Set<K>;
  onToggle: (key: K) => void;
  mark?: (key: K) => string;
}) {
  return (
    <fieldset class='flex flex-col gap-0.5'>
      <legend class={`${HEADING} mb-1`}>{title}</legend>
      {items.map((item) => {
        const active = selected.has(item.key);
        return (
          <button
            key={item.key}
            type='button'
            aria-pressed={active}
            onClick={() => onToggle(item.key)}
            class={`flex min-h-8 items-center gap-2 rounded-md px-2 text-left text-[13px] ${FOCUS} ${
              active ? "bg-acs-hairline text-acs-ink" : "text-acs-ink-soft hover:bg-acs-surface-hover"
            }`}
          >
            {mark && <span aria-hidden='true' class={`h-3 w-[3px] rounded-full ${mark(item.key)}`} />}
            <span class='flex-1'>{item.label}</span>
            <span class='font-mono text-xs text-acs-ink-muted'>{item.count}</span>
          </button>
        );
      })}
    </fieldset>
  );
}

function SelectFilter({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { key: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <label class='relative min-w-0 flex-1'>
      <span class='sr-only'>{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        class={`h-11 w-full appearance-none rounded-lg border border-acs-hairline bg-acs-panel pl-3 pr-9 text-[13px] text-acs-ink ${FOCUS}`}
      >
        {options.map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden='true'
        class='pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-acs-ink-muted'
      />
    </label>
  );
}

/* ------------------------------------------------------------ details */

function Details({
  entry,
  all,
  onSelect,
  onClose,
}: {
  entry: LogEntry;
  all: LogEntry[];
  onSelect: (entry: LogEntry) => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const flash = (what: string) => {
    setCopied(what);
    setTimeout(() => setCopied(null), 1500);
  };
  const nearby = around(all, entry);
  return (
    <aside aria-label='Event details' class='flex min-w-0 flex-col gap-3 text-[13px]'>
      <div class='flex items-start gap-2'>
        <Mark level={entry.level} class='min-h-6' />
        <p class='min-w-0 flex-1 font-medium text-acs-ink'>{entry.message || "(no message)"}</p>
        <button
          type='button'
          onClick={onClose}
          aria-label='Close details'
          class={`-mr-2 -mt-2 flex size-11 items-center justify-center rounded-md text-acs-ink-muted hover:text-acs-ink rail:size-8 ${FOCUS}`}
        >
          <X class='size-4' aria-hidden='true' />
        </button>
      </div>
      <div class='flex flex-wrap gap-2'>
        <button type='button' class={SMALL_BUTTON} onClick={() => void copy(eventJson(entry)).then((ok) => ok && flash("event"))}>
          <Copy class='size-3.5' aria-hidden='true' />
          {copied === "event" ? "Copied" : "Copy event"}
        </button>
        <button type='button' class={SMALL_BUTTON} onClick={() => void copy(linkFor(entry)).then((ok) => ok && flash("link"))}>
          <Link2 class='size-3.5' aria-hidden='true' />
          {copied === "link" ? "Copied" : "Copy link"}
        </button>
      </div>
      {describe(entry).map((group) => (
        <section key={group.group} class='flex flex-col gap-1'>
          <h3 class={HEADING}>{group.group}</h3>
          <dl class='grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-x-3 gap-y-1'>
            {group.rows.map(([k, v]) => (
              <div key={k} class='contents'>
                <dt class='truncate text-acs-ink-muted'>{k}</dt>
                <dd class='break-words font-mono text-acs-ink-soft'>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      {!entry.ctx && (
        <p class='text-xs text-acs-ink-muted'>
          Older firmware saved this event without the miner's state.
        </p>
      )}
      {nearby.length > 1 && (
        <section class='flex flex-col gap-1'>
          <h3 class={HEADING}>Around this event</h3>
          <ul class='flex flex-col'>
            {nearby.map((e) => (
              <li key={e.id}>
                <button
                  type='button'
                  onClick={() => onSelect(e)}
                  aria-current={e.id === entry.id}
                  class={`flex min-h-8 w-full items-center gap-2 rounded-md px-1 text-left text-xs ${FOCUS} ${
                    e.id === entry.id ? "bg-acs-hairline" : "hover:bg-acs-surface-hover"
                  }`}
                >
                  <Mark level={e.level} class='min-h-4' />
                  <span class='font-mono text-acs-ink-muted'>{rowTime(e)}</span>
                  <span class='min-w-0 flex-1 truncate text-acs-ink-soft'>{e.message}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}

/* --------------------------------------------------------------- list */

function EventRow({
  entry,
  selected,
  onSelect,
}: {
  entry: LogEntry;
  selected: boolean;
  onSelect: (entry: LogEntry) => void;
}) {
  return (
    <button
      type='button'
      id={`event-${entry.id}`}
      onClick={() => onSelect(entry)}
      aria-expanded={selected}
      class={`grid w-full grid-cols-[3px_64px_minmax(0,1fr)] items-start gap-x-2.5 px-2 py-1.5 text-left font-mono text-[12.5px] leading-5 md:grid-cols-[3px_64px_64px_68px_minmax(0,1fr)] ${FOCUS} ${
        selected ? "bg-acs-hairline" : "hover:bg-acs-surface-hover"
      }`}
    >
      <span aria-hidden='true' class={`h-5 rounded-full ${LEVEL_MARK[entry.level]}`} />
      <span class='text-acs-ink-muted'>{rowTime(entry)}</span>
      <span class='hidden uppercase text-acs-ink-muted md:inline'>{entry.level === "critical" ? "crit" : entry.level === "warning" ? "warn" : entry.level}</span>
      <span class='hidden truncate text-acs-ink-muted md:inline'>{entry.area}</span>
      <span class='min-w-0'>
        <span class='block truncate font-sans text-[13px] text-acs-ink'>{entry.message}</span>
        <span class='block font-mono text-[11px] uppercase text-acs-ink-muted md:hidden'>
          {LEVEL_LABEL[entry.level]} · {entry.area}
        </span>
      </span>
    </button>
  );
}

function EventList({
  entries,
  all,
  selectedId,
  onSelect,
  onClose,
  inlineDetails,
}: {
  entries: LogEntry[];
  all: LogEntry[];
  selectedId: string | null;
  onSelect: (entry: LogEntry) => void;
  onClose: () => void;
  inlineDetails: boolean;
}) {
  const rows: preact.JSX.Element[] = [];
  let day = "";
  for (const entry of entries) {
    const thisDay = rowDay(entry);
    if (thisDay !== day) {
      day = thisDay;
      rows.push(
        <li key={`day-${entry.id}`} class='sticky top-0 z-[1] border-b border-acs-hairline bg-acs-panel px-2 pb-1 pt-3 text-xs font-semibold text-acs-ink-muted'>
          {day}
        </li>,
      );
    }
    const selected = entry.id === selectedId;
    rows.push(
      <li key={entry.id} class='border-b border-acs-hairline/60'>
        <EventRow entry={entry} selected={selected} onSelect={onSelect} />
        {selected && inlineDetails && (
          <div class='border-t border-acs-hairline px-3 py-3'>
            <Details entry={entry} all={all} onSelect={onSelect} onClose={onClose} />
          </div>
        )}
      </li>,
    );
  }
  return <ul class='flex flex-col'>{rows}</ul>;
}

/* --------------------------------------------------------- events tab */

function useWide(): boolean {
  const query = "(min-width: 68.75rem)"; // the rail breakpoint in style.css
  const [wide, setWide] = useState(() => window.matchMedia?.(query).matches ?? true);
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const onChange = () => setWide(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return wide;
}

function EventsView() {
  const { data, failed, refresh } = useLogData();
  const wide = useWide();
  const [filters, setFilters] = useState<Filters>({ levels: new Set(), areas: new Set(), text: "" });
  const [selectedId, setSelectedId] = useState<string | null>(eventFromUrl);
  const [seen, setSeen] = useState<SeenMark | null>(readSeen);

  const all = useMemo(() => data?.entries ?? [], [data]);
  const shown = useMemo(() => all.filter((e) => matches(e, filters)), [all, filters]);
  const attention = useMemo(() => needsAttention(all, seen), [all, seen]);
  const levelCounts = useMemo(() => countBy(all, (e) => e.level), [all]);
  const areaCounts = useMemo(() => countBy(all, (e) => e.area), [all]);
  const selected = all.find((e) => e.id === selectedId) ?? null;
  const now = Math.floor(Date.now() / 1000);

  // Scroll a linked event into view once it has loaded.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!scrolled.current && selected) {
      scrolled.current = true;
      document.getElementById(`event-${selected.id}`)?.scrollIntoView({ block: "center" });
    }
  }, [selected]);

  const select = (entry: LogEntry) => {
    setSelectedId((current) => (current === entry.id ? null : entry.id));
    window.history.replaceState(null, "", `/logs?event=${encodeURIComponent(entry.id)}`);
  };
  const close = () => {
    setSelectedId(null);
    window.history.replaceState(null, "", "/logs");
  };
  const open = (entry: LogEntry) => {
    setFilters({ levels: new Set(), areas: new Set(), text: "" });
    setSelectedId(entry.id);
    window.history.replaceState(null, "", `/logs?event=${encodeURIComponent(entry.id)}`);
    setTimeout(() => document.getElementById(`event-${entry.id}`)?.scrollIntoView({ block: "center" }), 0);
  };
  const markSeen = () => {
    if (all[0]) {
      const mark = markOf(all[0]);
      writeSeen(mark);
      setSeen(mark);
    }
  };

  const levelItems = LEVELS.filter((l) => levelCounts.has(l)).map((l) => ({
    key: l,
    label: LEVEL_LABEL[l],
    count: levelCounts.get(l) ?? 0,
  }));
  const areaItems = [...areaCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => ({ key, label: AREA_LABEL[key] ?? key, count }));

  if (!data) {
    return (
      <section class={`${CARD} p-4 text-[13px] text-acs-ink-muted`}>
        {failed ? "The miner did not send its event log. Check the connection and try again." : "Loading events…"}
      </section>
    );
  }

  const filtersActive = filters.levels.size > 0 || filters.areas.size > 0 || filters.text.trim() !== "";

  return (
    <div class='flex flex-col gap-3 md:gap-4'>
      <NeedsAttention entries={attention} onOpen={open} onSeen={markSeen} />

      <section aria-label='Events' class={`${CARD} flex min-w-0 flex-col gap-3 p-3 md:p-4`}>
        <div class='flex flex-wrap items-center gap-2'>
          <label class='min-w-0 flex-1 basis-56'>
            <span class='sr-only'>Search events</span>
            <input
              type='search'
              value={filters.text}
              placeholder='Search messages and fields'
              onInput={(event) => setFilters({ ...filters, text: event.currentTarget.value })}
              class={`h-11 w-full rounded-lg border border-acs-hairline bg-acs-panel px-3 text-[13px] text-acs-ink placeholder:text-acs-ink-muted rail:h-8 ${FOCUS}`}
            />
          </label>
          <button type='button' class={SMALL_BUTTON} onClick={refresh}>
            Refresh
          </button>
          <button
            type='button'
            class={SMALL_BUTTON}
            onClick={() =>
              download(`miner-events-${stamp()}.json`, JSON.stringify(all.map((e) => JSON.parse(eventJson(e))), null, 2), "application/json")
            }
          >
            <Download class='size-3.5' aria-hidden='true' />
            Download
          </button>
        </div>

        {!wide && (
          <div class='flex gap-2'>
            <SelectFilter
              label='Level'
              value={filters.levels.size === 1 ? [...filters.levels][0] : ""}
              options={[{ key: "", label: "All levels" }, ...levelItems.map((i) => ({ key: i.key, label: `${i.label} (${i.count})` }))]}
              onChange={(v) => setFilters({ ...filters, levels: v ? new Set([v as Level]) : new Set() })}
            />
            <SelectFilter
              label='Area'
              value={filters.areas.size === 1 ? [...filters.areas][0] : ""}
              options={[{ key: "", label: "All areas" }, ...areaItems.map((i) => ({ key: i.key, label: `${i.label} (${i.count})` }))]}
              onChange={(v) => setFilters({ ...filters, areas: v ? new Set([v]) : new Set() })}
            />
          </div>
        )}

        <Histogram entries={all} now={now} />

        <div class={wide ? "grid grid-cols-[150px_minmax(0,1fr)_300px] gap-4" : "flex flex-col"}>
          {wide && (
            <div class='flex flex-col gap-4'>
              <FilterList<Level>
                title='Level'
                items={levelItems}
                selected={filters.levels}
                onToggle={(k) => setFilters({ ...filters, levels: toggle(filters.levels, k) })}
                mark={(k) => LEVEL_MARK[k]}
              />
              <FilterList<string>
                title='Area'
                items={areaItems}
                selected={filters.areas}
                onToggle={(k) => setFilters({ ...filters, areas: toggle(filters.areas, k) })}
              />
              {filtersActive && (
                <button
                  type='button'
                  onClick={() => setFilters({ levels: new Set(), areas: new Set(), text: "" })}
                  class={`min-h-8 rounded-md px-2 text-left text-[13px] text-acs-accent hover:underline ${FOCUS}`}
                >
                  Clear filters
                </button>
              )}
            </div>
          )}

          <div class='min-w-0'>
            <p class='px-2 pb-1 text-xs text-acs-ink-muted'>
              {shown.length === all.length ? `${all.length} events` : `${shown.length} of ${all.length} events`}
              {data.totalErrors != null && ` · ${data.totalErrors} errors since the log was cleared`}
            </p>
            {shown.length === 0 ? (
              <p class='px-2 py-6 text-center text-[13px] text-acs-ink-muted'>
                {all.length === 0 ? "No events yet." : "No events match these filters."}
              </p>
            ) : (
              <div class={wide ? "max-h-[640px] overflow-y-auto" : ""}>
                <EventList
                  entries={shown}
                  all={all}
                  selectedId={selectedId}
                  onSelect={select}
                  onClose={close}
                  inlineDetails={!wide}
                />
              </div>
            )}
          </div>

          {wide && (
            <div class='min-w-0 border-l border-acs-hairline pl-4'>
              {selected ? (
                <Details entry={selected} all={all} onSelect={select} onClose={close} />
              ) : (
                <p class='pt-1 text-[13px] text-acs-ink-muted'>
                  Pick an event to see every field, the miner's state at that moment and what happened around it.
                </p>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

/* -------------------------------------------------------- console tab */

type ConsoleState = "connecting" | "live" | "closed";

function ConsoleView() {
  const [lines, setLines] = useState<ConsoleLine[]>([]);
  const [state, setState] = useState<ConsoleState>("connecting");
  const [paused, setPaused] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const pausedRef = useRef(false);
  const buffer = useRef<ConsoleLine[]>([]);
  const box = useRef<HTMLDivElement>(null);
  pausedRef.current = paused;

  useEffect(() => {
    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    let socket: WebSocket;
    try {
      socket = new WebSocket(`${protocol}://${window.location.host}/api/ws`);
    } catch {
      setState("closed");
      return;
    }
    setState("connecting");
    socket.onopen = () => setState("live");
    socket.onclose = () => setState("closed");
    socket.onerror = () => setState("closed");
    socket.onmessage = (message) => {
      if (typeof message.data !== "string") return;
      const parsed = message.data.split("\n").filter((l) => l.trim() !== "").map(parseConsoleLine);
      buffer.current.push(...parsed);
      // Keep only what the view can show, also while paused.
      if (buffer.current.length > CONSOLE_MAX_LINES) buffer.current = buffer.current.slice(-CONSOLE_MAX_LINES);
    };
    // Batch new lines so a busy log does not redraw the page for every line.
    const flush = setInterval(() => {
      if (pausedRef.current || buffer.current.length === 0) return;
      const add = buffer.current;
      buffer.current = [];
      setLines((prev) => [...prev, ...add].slice(-CONSOLE_MAX_LINES));
    }, 250);
    return () => {
      clearInterval(flush);
      socket.close();
    };
  }, [attempt]);

  useEffect(() => {
    const el = box.current;
    if (el && !paused) el.scrollTop = el.scrollHeight;
  }, [lines, paused]);

  const status =
    state === "live" ? (paused ? "Paused" : "Live") : state === "connecting" ? "Connecting…" : "Disconnected";

  return (
    <section aria-label='Live console' class={`${CARD} flex min-w-0 flex-col gap-3 p-3 md:p-4`}>
      <div class='flex flex-wrap items-center justify-between gap-2'>
        <p class='flex items-center gap-2 text-[13px] text-acs-ink-soft'>
          <span
            aria-hidden='true'
            class={`size-1.5 rounded-full ${state === "live" && !paused ? "bg-acs-success" : state === "closed" ? "bg-acs-danger" : "bg-acs-ink-muted"}`}
          />
          {status}
          <span class='text-acs-ink-muted'>· {lines.length} lines</span>
        </p>
        <div class='flex flex-wrap gap-2'>
          {state === "closed" ? (
            <button type='button' class={SMALL_BUTTON} onClick={() => setAttempt((a) => a + 1)}>
              Reconnect
            </button>
          ) : (
            <button type='button' class={SMALL_BUTTON} onClick={() => setPaused((p) => !p)}>
              {paused ? "Resume" : "Pause"}
            </button>
          )}
          <button type='button' class={SMALL_BUTTON} onClick={() => setLines([])}>
            Clear
          </button>
          <button
            type='button'
            class={SMALL_BUTTON}
            onClick={() => download(`miner-console-${stamp()}.txt`, lines.map((l) => l.text).join("\n"), "text/plain")}
          >
            <Download class='size-3.5' aria-hidden='true' />
            Download
          </button>
        </div>
      </div>
      <div
        ref={box}
        role='log'
        aria-live='off'
        class='h-[60vh] min-h-72 overflow-auto rounded-lg border border-acs-hairline bg-acs-panel p-2 font-mono text-[12px] leading-5'
      >
        {lines.length === 0 ? (
          <p class='p-2 text-acs-ink-muted'>
            {state === "closed"
              ? "The console is closed. Only one browser can watch it at a time."
              : "Waiting for the miner's log output…"}
          </p>
        ) : (
          lines.map((line, i) => (
            <div key={i} class='flex gap-2'>
              <span
                aria-hidden='true'
                class={`w-[3px] shrink-0 rounded-full ${isProblem(line.level) ? LEVEL_MARK[line.level] : "bg-transparent"}`}
              />
              <span class='whitespace-pre-wrap break-all text-acs-ink-soft'>{line.text}</span>
            </div>
          ))
        )}
      </div>
      <p class='text-xs text-acs-ink-muted'>
        The raw log from the firmware, as it runs. Pool users and passwords are hidden. Only one browser can watch at a
        time.
      </p>
    </section>
  );
}

/* --------------------------------------------------------------- page */

export function LogsPage() {
  const [tab, setTab] = useState<TabKey>("events");
  return (
    <div class='flex max-w-7xl flex-col gap-3 pb-8 text-left text-acs-ink md:gap-4'>
      <header class='flex flex-wrap items-end justify-between gap-3'>
        <div class='flex flex-col gap-1'>
          <h1 class='text-[27px] font-semibold leading-[1.1] tracking-[-0.035em] md:text-[32px]'>Logs</h1>
          <p class='text-[13px] text-acs-ink-muted'>
            Every event with the miner's state at that moment. Kept across restarts.
          </p>
        </div>
        <Segmented<TabKey>
          label='Log view'
          options={[
            { key: "events", label: "Events" },
            { key: "console", label: "Live console" },
          ]}
          value={tab}
          onChange={setTab}
        />
      </header>
      {tab === "events" ? <EventsView /> : <ConsoleView />}
    </div>
  );
}
