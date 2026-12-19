/**
 * Settings page (design S1): performance modes up front with manual tuning folded below,
 * fan, display, and restart or reset. Every change applies within seconds, with no restart.
 */
import { useCallback, useEffect, useState } from "preact/hooks";
import { ChevronDown, ChevronRight } from "lucide-preact";
import { getSystemInfo, patchSystem, restartSystem, type SystemInfo } from "../../utils/api";
import { logger } from "../../utils/logger";
import { useToast } from "../../context/ToastContext";
import { Switch } from "../../components/Switch";
import { BUTTON, Card, Dot, FOCUS, LINK, PageHeader, PRIMARY, SaveBar } from "../../components/ui";
import {
  MODES,
  changedFields,
  currentMode,
  describeChanges,
  draftFromInfo,
  type Mode,
  type SettingsDraft,
} from "./settings";

export function Settings() {
  const { showToast } = useToast();
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [tuningOpen, setTuningOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await getSystemInfo();
      setInfo(next);
      setDraft(draftFromInfo(next));
    } catch (error) {
      logger.error("Failed to load settings:", error);
      showToast("Could not load the settings. Check the connection and reload.", "error");
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const base = info ? draftFromInfo(info) : null;
  const changes = base && draft ? changedFields(base, draft) : {};
  const dirty = Object.keys(changes).length > 0;
  const set = (patch: Partial<SettingsDraft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const save = async () => {
    setSaving(true);
    try {
      await patchSystem(changes);
      showToast("Settings saved.", "success");
      // A mode sets frequency, voltage and fan, so read them back from the miner.
      await load();
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Could not save the settings", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class='flex max-w-6xl flex-col gap-3 pb-8 text-left text-acs-ink md:gap-4'>
      <PageHeader title='Settings' subtitle='Performance, fan, display and device.' />
      <div class='grid items-start gap-3 md:gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]'>
        <div class='flex min-w-0 flex-col gap-3 md:gap-4'>
          <PerformanceCard draft={draft} set={set} open={tuningOpen} setOpen={setTuningOpen} />
          <FanCard draft={draft} info={info} set={set} />
        </div>
        <div class='flex min-w-0 flex-col gap-3 md:gap-4'>
          <DisplayCard />
          <DeviceCard />
        </div>
      </div>
      {dirty && draft && base && (
        <div class='sticky bottom-3 z-10'>
          <SaveBar
            text={`Unsaved: ${describeChanges(base, draft)}. Changes apply within seconds, no restart.`}
            onDiscard={() => setDraft(base)}
            onSave={save}
            saving={saving}
            saveLabel='Save'
          />
        </div>
      )}
    </div>
  );
}

type SetDraft = (patch: Partial<SettingsDraft>) => void;

function PerformanceCard({
  draft,
  set,
  open,
  setOpen,
}: {
  draft: SettingsDraft | null;
  set: SetDraft;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const mode = draft ? currentMode(draft) : null;
  return (
    <Card title='Performance'>
      <div role='radiogroup' aria-label='Performance mode' class='grid gap-2 sm:grid-cols-3'>
        {MODES.map((m) => {
          const selected = mode === m.id;
          return (
            <button
              key={m.id}
              type='button'
              role='radio'
              aria-checked={selected}
              disabled={!draft}
              onClick={() => set({ preset: m.id as Mode })}
              class={`flex min-h-16 flex-col items-start gap-1 rounded-lg border p-3 text-left ${selected ? "border-acs-accent bg-acs-accent-tint" : "border-acs-hairline hover:bg-acs-surface-hover"} ${FOCUS}`}
            >
              <span class='flex items-center gap-2 text-[13px] font-semibold'>
                <span
                  class={`flex size-4 items-center justify-center rounded-full border ${selected ? "border-acs-accent" : "border-acs-ink-muted"}`}
                  aria-hidden='true'
                >
                  {selected && <span class='size-2 rounded-full bg-acs-accent' />}
                </span>
                {m.title}
              </span>
              <span class='text-[12px] leading-snug text-acs-ink-muted'>{m.text}</span>
            </button>
          );
        })}
      </div>
      {mode === null && draft && (
        <p class='mt-2 text-[12px] text-acs-ink-muted'>Manual tuning is in use. Pick a mode to go back to a tested setting.</p>
      )}

      <button
        type='button'
        class={`mt-3 flex min-h-11 items-center gap-1.5 self-start text-[13px] text-acs-ink-soft hover:text-acs-ink rail:min-h-8 ${FOCUS}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? <ChevronDown size={14} aria-hidden='true' /> : <ChevronRight size={14} aria-hidden='true' />}
        Manual tuning (frequency, core voltage, autotune)
      </button>
      {open && draft && (
        <div class='mt-2 flex flex-col gap-4 border-t border-acs-hairline pt-3'>
          <p class='flex items-start gap-2 text-[12px] text-acs-ink-muted'>
            <Dot tone='warning' class='mt-1 size-1.5' />
            More frequency and voltage means more heat. Too much can damage the chip. Change in
            small steps and watch the chip temperature on Overview.
          </p>
          <Range
            id='frequency'
            label='Frequency'
            unit='MHz'
            min={200}
            max={800}
            step={25}
            value={draft.frequency}
            onChange={(v) => set({ frequency: v, preset: null })}
          />
          <Range
            id='voltage'
            label='Core voltage'
            unit='mV'
            min={1000}
            max={1400}
            step={10}
            value={draft.coreVoltage}
            onChange={(v) => set({ coreVoltage: v, preset: null })}
          />
          <Toggle
            id='autotune'
            label='Autotune'
            text='Adjusts frequency to hold the chip near 60 °C.'
            checked={draft.autotune}
            onChange={(v) => set({ autotune: v })}
          />
        </div>
      )}
    </Card>
  );
}

function FanCard({ draft, info, set }: { draft: SettingsDraft | null; info: SystemInfo | null; set: SetDraft }) {
  return (
    <Card title='Fan' aside={info && <span class='font-mono text-[12px] text-acs-ink-muted'>{info.fanrpm.toLocaleString("en-US")} rpm</span>}>
      {draft ? (
        <div class='flex flex-col gap-3'>
          <Toggle
            id='autofan'
            label='Automatic fan'
            text='Speeds up to hold the chip temperature.'
            checked={draft.autoFan}
            onChange={(v) => set({ autoFan: v })}
          />
          {!draft.autoFan && (
            <Range id='fanspeed' label='Fan speed' unit='%' min={0} max={100} step={5} value={draft.fanSpeed} onChange={(v) => set({ fanSpeed: v })} />
          )}
          {!draft.autoFan && draft.fanSpeed < 25 && (
            <p class='flex items-center gap-2 text-[12px] text-acs-ink-muted'>
              <Dot tone='warning' class='size-1.5' />
              A low fixed speed can let the chip get too hot. The miner protects itself, but mining stops.
            </p>
          )}
        </div>
      ) : (
        <p class='text-[13px] text-acs-ink-muted'>Loading</p>
      )}
    </Card>
  );
}

function DisplayCard() {
  return (
    <Card title='Display'>
      <a href='/theme' class={`flex min-h-11 items-center justify-between gap-3 rounded-lg text-[13px] hover:text-acs-ink ${FOCUS}`}>
        <span>Theme</span>
        <span class='flex items-center gap-1 text-acs-ink-muted'>
          Colors for this page and the Touch
          <ChevronRight size={14} aria-hidden='true' />
        </span>
      </a>
    </Card>
  );
}

function DeviceCard() {
  const { showToast } = useToast();
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState<"restart" | "reset" | null>(null);

  const restart = async () => {
    setBusy("restart");
    try {
      await restartSystem();
      showToast("The miner is restarting. It is back in about 30 seconds.", "info");
    } catch {
      showToast("Could not restart the miner.", "error");
    } finally {
      setBusy(null);
    }
  };

  const reset = async () => {
    setBusy("reset");
    try {
      const response = await fetch("/api/system/factory-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "factory-reset" }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      showToast("Settings cleared. The miner restarts into setup.", "info");
      setConfirmReset(false);
    } catch {
      showToast("Could not reset the miner.", "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card title='Restart and reset'>
      <div class='flex flex-col divide-y divide-acs-hairline'>
        <div class='flex items-center justify-between gap-3 py-2'>
          <div>
            <p class='text-[13px]'>Restart miner</p>
            <p class='text-[12px] text-acs-ink-muted'>Back in about 30 seconds. Settings stay.</p>
          </div>
          <button type='button' class={BUTTON} onClick={restart} disabled={busy !== null}>
            {busy === "restart" ? "Restarting..." : "Restart"}
          </button>
        </div>
        <div class='flex flex-col gap-2 py-2'>
          <div class='flex items-center justify-between gap-3'>
            <div>
              <p class='text-[13px]'>Factory reset</p>
              <p class='text-[12px] text-acs-ink-muted'>Clears Wi-Fi, pools, address and settings. The Touch display resets too.</p>
            </div>
            {!confirmReset && (
              <button type='button' class={`${BUTTON} whitespace-nowrap`} onClick={() => setConfirmReset(true)} disabled={busy !== null}>
                Factory reset...
              </button>
            )}
          </div>
          {confirmReset && (
            <div class='flex flex-col gap-2 rounded-lg border border-acs-hairline p-3'>
              <p class='flex items-start gap-2 text-[12px] text-acs-ink-soft'>
                <Dot tone='danger' class='mt-1 size-1.5' />
                The miner forgets this Wi-Fi and leaves the network. Set it up again on the Touch
                screen. Lifetime health records stay for support.
              </p>
              <div class='flex gap-2'>
                <button type='button' class={BUTTON} onClick={() => setConfirmReset(false)}>
                  Cancel
                </button>
                <button type='button' class={PRIMARY} onClick={reset} disabled={busy !== null}>
                  {busy === "reset" ? "Resetting..." : "Erase and restart"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      <p class='mt-2'>
        <a href='/miners' class={LINK}>
          Support details on the Miner page
        </a>
      </p>
    </Card>
  );
}

function Range({
  id,
  label,
  unit,
  min,
  max,
  step,
  value,
  onChange,
}: {
  id: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div class='flex flex-col gap-1.5'>
      <div class='flex items-center justify-between'>
        <label htmlFor={id} class='text-[13px]'>
          {label}
        </label>
        <span class='font-mono text-[13px] text-acs-ink-soft'>
          {value.toLocaleString("en-US")} {unit}
        </span>
      </div>
      <input
        id={id}
        type='range'
        min={min}
        max={max}
        step={step}
        value={value}
        onInput={(e) => onChange(Number((e.target as HTMLInputElement).value))}
        class={`h-6 w-full accent-acs-accent ${FOCUS}`}
      />
    </div>
  );
}

function Toggle({
  id,
  label,
  text,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  text: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div class='flex min-h-11 items-center justify-between gap-3'>
      <div>
        <p id={`${id}-label`} class='text-[13px]'>
          {label}
        </p>
        <p class='text-[12px] text-acs-ink-muted'>{text}</p>
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} aria-labelledby={`${id}-label`} />
    </div>
  );
}
