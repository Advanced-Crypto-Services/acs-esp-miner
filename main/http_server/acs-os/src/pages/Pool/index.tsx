/**
 * Pool page (design P2): status first, then the primary and fallback pools with Edit.
 * Edit opens the pool tiles (design P3) for one pool. Saving restarts the miner.
 */
import { useCallback, useEffect, useState } from "preact/hooks";
import { ExternalLink } from "lucide-preact";
import { getSystemInfo, restartSystem, updatePoolInfo, type SystemInfo } from "../../utils/api";
import { logger } from "../../utils/logger";
import { useToast } from "../../context/ToastContext";
import {
  BUTTON,
  Card,
  Dot,
  INPUT,
  KICKER,
  LABEL,
  LINK,
  PageHeader,
  Rows,
  SaveBar,
  Status,
  FOCUS,
} from "../../components/ui";
import { CLOCK_IS_SET, formatUptime, fetchLogData, rowTime, type LogEntry } from "../Logs/events";
import {
  DEFAULT_POOL,
  OTHER_POOL,
  POOL_PRESETS,
  addressError,
  findPreset,
  savedPoolLink,
  splitStratumUser,
} from "./pools";
import { draftFromSaved, poolLabel, poolEvents, validateDraft, type PoolDraft, type SavedPool } from "./poolDraft";

const POLL_MS = 10_000;
const EMPTY = "—";

type Which = "primary" | "fallback";

function savedPools(info: SystemInfo): Record<Which, SavedPool> {
  return {
    primary: {
      url: info.stratumURL || "",
      port: info.stratumPort || 0,
      user: info.stratumUser || "",
      password: info.stratumPassword || "",
    },
    fallback: {
      url: info.fallbackStratumURL || "",
      port: info.fallbackStratumPort || 0,
      user: info.fallbackStratumUser || "",
      password: info.fallbackStratumPassword || "",
    },
  };
}

export function PoolsPage() {
  const { showToast } = useToast();
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [events, setEvents] = useState<LogEntry[] | null>(null);
  const [editing, setEditing] = useState<Which | null>(null);

  const load = useCallback(async () => {
    try {
      setInfo(await getSystemInfo());
    } catch (error) {
      logger.error("Failed to load pool settings:", error);
    }
  }, []);

  useEffect(() => {
    load();
    const id = window.setInterval(load, POLL_MS);
    fetchLogData()
      .then((data) => setEvents(poolEvents(data.entries).slice(0, 5)))
      .catch(() => setEvents([]));
    return () => window.clearInterval(id);
  }, [load]);

  const pools = info ? savedPools(info) : null;
  const link = info ? savedPoolLink(info.stratumURL, info.stratumUser) : null;

  return (
    <div class='flex max-w-6xl flex-col gap-3 pb-8 text-left text-acs-ink md:gap-4'>
      <PageHeader
        title='Pool'
        subtitle='Where this miner sends its work, and where rewards go.'
        action={
          link && (
            <a href={link.url} target='_blank' rel='noopener noreferrer' class={BUTTON}>
              Pool dashboard
              <ExternalLink size={14} aria-hidden='true' />
            </a>
          )
        }
      />

      <StatusCard info={info} />

      {editing && pools ? (
        <PoolEditor
          which={editing}
          pools={pools}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            showToast("Pool saved. The miner is restarting.", "success");
          }}
          onError={(message) => showToast(message, "error")}
        />
      ) : (
        <div class='grid gap-3 md:grid-cols-2 md:gap-4'>
          <PoolCard which='primary' info={info} onEdit={() => setEditing("primary")} />
          <PoolCard which='fallback' info={info} onEdit={() => setEditing("fallback")} />
        </div>
      )}

      <EventsCard events={events} />
    </div>
  );
}

function StatusCard({ info }: { info: SystemInfo | null }) {
  if (!info) {
    return (
      <Card label='Pool status'>
        <Status tone='muted'>Loading pool status</Status>
      </Card>
    );
  }
  const fallback = info.isUsingFallbackStratum === 1;
  const url = fallback ? info.fallbackStratumURL : info.stratumURL;
  const port = fallback ? info.fallbackStratumPort : info.stratumPort;
  const mining = info.hashRate > 0 && !!url;
  const total = info.sharesAccepted + info.sharesRejected;
  const rejected = total > 0 ? (info.sharesRejected / total) * 100 : 0;
  const tone = !url ? "danger" : !mining ? "warning" : fallback ? "warning" : "success";
  const title = !url
    ? "No pool set"
    : mining
      ? `Mining on ${poolLabel(url)}`
      : `Connecting to ${poolLabel(url)}`;

  return (
    <Card label='Pool status'>
      <div class='flex flex-col gap-1'>
        <Status tone={tone}>{title}</Status>
        {url && (
          <p class='font-mono text-[12px] text-acs-ink-muted'>
            {fallback ? "fallback" : "primary"} · up {formatUptime(info.uptimeSeconds)}
          </p>
        )}
        {url && (
          <p class='truncate font-mono text-[12px] text-acs-ink-muted' title={`stratum+tcp://${url}:${port}`}>
            stratum+tcp://{url}:{port}
          </p>
        )}
      </div>
      <dl class='mt-3 grid grid-cols-2 gap-3 md:grid-cols-4'>
        <Stat label='Shares accepted' value={info.sharesAccepted.toLocaleString("en-US")} />
        <Stat
          label='Rejected'
          value={`${info.sharesRejected.toLocaleString("en-US")} · ${rejected.toFixed(1)}%`}
          tone={rejected > 1 ? "warning" : undefined}
        />
        <Stat label='Pool difficulty' value={info.stratumDiff ? info.stratumDiff.toLocaleString("en-US") : EMPTY} />
        <Stat label='Best share' value={info.bestDiff || EMPTY} />
      </dl>
    </Card>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warning" }) {
  return (
    <div class='flex min-w-0 flex-col gap-1'>
      <dt class={`${KICKER} flex items-center gap-1.5`}>
        {tone && <Dot tone={tone} class='size-1.5' />}
        {label}
      </dt>
      <dd class='truncate font-mono text-lg font-semibold'>{value}</dd>
    </div>
  );
}

function PoolCard({ which, info, onEdit }: { which: Which; info: SystemInfo | null; onEdit: () => void }) {
  const saved = info ? savedPools(info)[which] : null;
  const inUse = info ? (info.isUsingFallbackStratum === 1) === (which === "fallback") : false;
  const preset = saved ? findPreset(saved.url) : undefined;
  const { address, worker } = splitStratumUser(saved?.user ?? "");
  const title = which === "primary" ? "Primary" : "Fallback";

  return (
    <Card
      title={title}
      aside={
        <button type='button' class={BUTTON} onClick={onEdit} disabled={!info} aria-label={`Edit ${title.toLowerCase()} pool`}>
          Edit
        </button>
      }
    >
      {saved && !saved.url ? (
        <p class='py-2 text-[13px] text-acs-ink-muted'>
          {which === "fallback"
            ? "No fallback set. Add one so the miner keeps working when the primary pool does not answer."
            : "No pool set. Choose a pool to start mining."}
        </p>
      ) : (
        <>
          <p class='mb-1 flex items-center gap-2 text-[13px] font-semibold'>
            <Dot tone={inUse ? "success" : "muted"} />
            {saved ? poolLabel(saved.url) : EMPTY}
            <span class='font-normal text-acs-ink-muted'>{inUse ? "in use" : "standby"}</span>
          </p>
          <Rows
            rows={[
              preset
                ? { label: "Payout address", value: address ? truncate(address) : EMPTY, title: address }
                : { label: "Account", value: address || EMPTY },
              { label: "Worker", value: worker || EMPTY },
              {
                label: preset ? "Network" : "Address",
                value: preset ? preset.network : saved ? `${saved.url}:${saved.port}` : EMPTY,
              },
            ]}
          />
        </>
      )}
    </Card>
  );
}

/** "Dec 17 14:41" for a clocked event, else the time since boot. */
function eventWhen(e: LogEntry): string {
  if (e.time < CLOCK_IS_SET) return rowTime(e);
  const d = new Date(e.time * 1000);
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} ${rowTime(e).slice(0, 5)}`;
}

function truncate(text: string): string {
  return text.length > 20 ? `${text.slice(0, 8)}…${text.slice(-6)}` : text;
}

function EventsCard({ events }: { events: LogEntry[] | null }) {
  return (
    <Card title='Recent pool events' aside={<a href='/logs' class={LINK}>All events in Logs</a>}>
      {events === null ? (
        <p class='text-[13px] text-acs-ink-muted'>Loading events</p>
      ) : events.length === 0 ? (
        <p class='text-[13px] text-acs-ink-muted'>
          No pool events yet. Connections and moves to the fallback show here.
        </p>
      ) : (
        <ul class='divide-y divide-acs-hairline'>
          {events.map((e) => (
            <li key={e.id} class='flex items-center gap-3 py-2 text-[13px]'>
              <span
                class={`h-4 w-[3px] shrink-0 rounded-full ${e.level === "warning" ? "bg-acs-warning" : e.level === "error" || e.level === "critical" ? "bg-acs-danger" : "bg-acs-hairline"}`}
                aria-hidden='true'
              />
              <span class='w-24 shrink-0 font-mono sm:w-36 text-[12px] text-acs-ink-muted'>{eventWhen(e)}</span>
              <span class='min-w-0 flex-1 text-acs-ink-soft sm:truncate'>{e.message}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function PoolEditor({
  which,
  pools,
  onCancel,
  onSaved,
  onError,
}: {
  which: Which;
  pools: Record<Which, SavedPool>;
  onCancel: () => void;
  onSaved: () => void;
  onError: (message: string) => void;
}) {
  const [draft, setDraft] = useState<PoolDraft>(() =>
    draftFromSaved(pools[which], which === "primary" ? DEFAULT_POOL.url : "")
  );
  const [saving, setSaving] = useState(false);
  const preset = findPreset(draft.option);
  const set = (patch: Partial<PoolDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const addressProblem = preset && draft.address.trim() ? addressError(preset, draft.address) : null;

  const save = async () => {
    const err = validateDraft(draft);
    if (err) {
      onError(err);
      return;
    }
    setSaving(true);
    try {
      const next = { ...pools, [which]: draftToSaved(draft) };
      await updatePoolInfo(
        next.primary.url,
        next.primary.port,
        next.primary.password || undefined,
        next.primary.user || undefined,
        next.fallback.url || undefined,
        next.fallback.port || null,
        next.fallback.password || undefined,
        next.fallback.user || undefined
      );
      await restartSystem();
      onSaved();
    } catch (error) {
      logger.error("Failed to save pool:", error);
      onError(error instanceof Error ? error.message : "Could not save the pool");
    } finally {
      setSaving(false);
    }
  };

  const tiles = [
    ...POOL_PRESETS.map((p) => ({ value: p.url, title: p.label, text: tileText(p.url) })),
    {
      value: OTHER_POOL,
      title: "Other pool",
      text: "Any Stratum V1 pool by host and port. For steady payouts, use a pool that pays for shares, such as Luxor.",
    },
  ];

  return (
    <div class='flex flex-col gap-3 md:gap-4'>
      <div class='grid gap-3 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] md:gap-4'>
        <Card title={`1 · ${which === "primary" ? "Primary" : "Fallback"} pool`}>
          <div role='radiogroup' aria-label='Pool' class='grid gap-2 sm:grid-cols-2'>
            {tiles.map((t) => {
              const selected = draft.option === t.value;
              return (
                <button
                  key={t.value}
                  type='button'
                  role='radio'
                  aria-checked={selected}
                  onClick={() => set({ option: t.value, host: "", port: "" })}
                  class={`flex min-h-16 flex-col items-start gap-1 rounded-lg border p-3 text-left ${selected ? "border-acs-accent bg-acs-accent-tint" : "border-acs-hairline hover:bg-acs-surface-hover"} ${FOCUS}`}
                >
                  <span class='flex items-center gap-2 text-[13px] font-semibold'>
                    <span
                      class={`flex size-4 items-center justify-center rounded-full border ${selected ? "border-acs-accent" : "border-acs-ink-muted"}`}
                      aria-hidden='true'
                    >
                      {selected && <span class='size-2 rounded-full bg-acs-accent' />}
                    </span>
                    {t.title}
                  </span>
                  <span class='text-[12px] leading-snug text-acs-ink-muted'>{t.text}</span>
                </button>
              );
            })}
          </div>
        </Card>

        <Card title={preset ? "2 · Your Bitcoin address" : "2 · Pool and account"}>
          <div class='flex flex-col gap-3'>
            {!preset && (
              <div class='grid grid-cols-[minmax(0,1fr)_6rem] gap-2'>
                <Field label='Host' id='pool-host'>
                  <input id='pool-host' class={INPUT} value={draft.host} placeholder='btc.global.luxor.tech' onInput={(e) => set({ host: (e.target as HTMLInputElement).value })} />
                </Field>
                <Field label='Port' id='pool-port'>
                  <input id='pool-port' class={INPUT} inputMode='numeric' value={draft.port} placeholder='3333' onInput={(e) => set({ port: (e.target as HTMLInputElement).value })} />
                </Field>
              </div>
            )}
            <Field label={preset ? "Address" : "Account"} id='pool-address'>
              <input
                id='pool-address'
                class={INPUT}
                value={draft.address}
                placeholder={preset ? (preset.network === "testnet4" ? "tb1..." : "bc1...") : "account name"}
                autoComplete='off'
                onInput={(e) => set({ address: (e.target as HTMLInputElement).value })}
              />
              {preset && (
                <p class='mt-1 flex items-start gap-1.5 text-[12px] text-acs-ink-muted'>
                  <Dot tone={addressProblem ? "danger" : draft.address.trim() ? "success" : "muted"} class='mt-1.5 size-1.5' />
                  {addressProblem ?? (draft.address.trim() ? `Valid ${preset.network} address. Rewards go here.` : preset.note ?? "Rewards go to this address.")}
                </p>
              )}
            </Field>
            <Field label='Worker name' id='pool-worker'>
              <input id='pool-worker' class={INPUT} value={draft.worker} placeholder='touch-office' onInput={(e) => set({ worker: (e.target as HTMLInputElement).value })} />
              <p class='mt-1 text-[12px] text-acs-ink-muted'>
                {preset ? "Optional. Shows this miner on the pool dashboard." : "Required by most pools."}
              </p>
            </Field>
            {!preset && (
              <Field label='Password' id='pool-password'>
                <input id='pool-password' type='password' class={INPUT} value={draft.password} placeholder='optional' autoComplete='off' onInput={(e) => set({ password: (e.target as HTMLInputElement).value })} />
              </Field>
            )}
          </div>
        </Card>
      </div>
      <SaveBar
        text='Saving restarts the miner. It is back in about 30 seconds.'
        onDiscard={onCancel}
        onSave={save}
        saving={saving}
        saveLabel='Save and restart'
      />
    </div>
  );
}

function tileText(url: string): string {
  const p = findPreset(url);
  if (p && p === POOL_PRESETS[0]) return "Solo. If this miner finds a block, the Bitcoin network pays your address directly.";
  if (url === "public-pool.io") return "Solo, run by the open-source community.";
  if (url === "solo.ckpool.org") return "Solo, one of the longest-running solo pools.";
  return "";
}

function Field({ label, id, children }: { label: string; id: string; children: preact.ComponentChildren }) {
  return (
    <div class='flex min-w-0 flex-col gap-1'>
      <label htmlFor={id} class={LABEL}>
        {label}
      </label>
      {children}
    </div>
  );
}

function draftToSaved(draft: PoolDraft): SavedPool {
  const preset = findPreset(draft.option);
  const address = draft.address.trim();
  const worker = draft.worker.trim();
  const user = worker ? `${address}.${worker}` : address;
  if (preset) return { url: preset.url, port: preset.port, user, password: "" };
  return { url: draft.host.trim(), port: parseInt(draft.port, 10) || 0, user, password: draft.password };
}
