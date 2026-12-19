/** Settings page helpers with no UI: the draft, what changed, and the PATCH body. */
import type { SystemInfo } from "../../utils/api";

export type Mode = "quiet" | "balanced" | "turbo";

export const MODES: { id: Mode; title: string; text: string }[] = [
  { id: "quiet", title: "Quiet", text: "Lower power, cooler and quieter. Good for a bedroom or office." },
  { id: "balanced", title: "Balanced", text: "The default. Steady hashrate at a safe temperature." },
  { id: "turbo", title: "Turbo", text: "More hashrate for more power and heat. Needs good airflow." },
];

export interface SettingsDraft {
  /** The picked mode, or null after a manual frequency or voltage change. */
  preset: Mode | null;
  frequency: number;
  coreVoltage: number;
  autotune: boolean;
  autoFan: boolean;
  fanSpeed: number;
}

function modeOf(value: unknown): Mode | null {
  const v = typeof value === "string" ? value.toLowerCase() : "";
  return v === "quiet" || v === "balanced" || v === "turbo" ? v : null;
}

export function draftFromInfo(info: SystemInfo): SettingsDraft {
  return {
    preset: modeOf(info.autotune_preset),
    frequency: info.frequency,
    coreVoltage: info.coreVoltage,
    autotune: (info.autotune ?? 1) === 1,
    autoFan: info.autofanspeed === 1,
    fanSpeed: info.fanspeed,
  };
}

export function currentMode(draft: SettingsDraft): Mode | null {
  return draft.preset;
}

/**
 * PATCH /api/system body for the changes from `base` to `draft`. A new mode sends only
 * presetName: the firmware then sets frequency, voltage and fan itself.
 */
export function changedFields(base: SettingsDraft, draft: SettingsDraft): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  if (draft.autotune !== base.autotune) out.autotune = draft.autotune ? 1 : 0;
  const tuned = draft.frequency !== base.frequency || draft.coreVoltage !== base.coreVoltage;
  if (draft.preset && (draft.preset !== base.preset || tuned)) {
    out.presetName = draft.preset;
    return out;
  }
  if (draft.frequency !== base.frequency) out.frequency = draft.frequency;
  if (draft.coreVoltage !== base.coreVoltage) out.coreVoltage = draft.coreVoltage;
  if (draft.autoFan !== base.autoFan) out.autofanspeed = draft.autoFan ? 1 : 0;
  if (!draft.autoFan && draft.fanSpeed !== base.fanSpeed) out.fanspeed = draft.fanSpeed;
  return out;
}

/** Short list of the changes for the save bar, such as "mode Turbo, fan auto". */
export function describeChanges(base: SettingsDraft, draft: SettingsDraft): string {
  const body = changedFields(base, draft);
  const parts: string[] = [];
  if (body.presetName) parts.push(`mode ${MODES.find((m) => m.id === body.presetName)?.title}`);
  if (body.frequency !== undefined) parts.push(`frequency ${base.frequency} → ${body.frequency} MHz`);
  if (body.coreVoltage !== undefined) parts.push(`core voltage ${base.coreVoltage} → ${body.coreVoltage} mV`);
  if (body.autotune !== undefined) parts.push(`autotune ${body.autotune ? "on" : "off"}`);
  if (body.autofanspeed !== undefined) parts.push(`fan ${body.autofanspeed ? "automatic" : "fixed"}`);
  if (body.fanspeed !== undefined) parts.push(`fan speed ${body.fanspeed}%`);
  return parts.join(", ");
}
