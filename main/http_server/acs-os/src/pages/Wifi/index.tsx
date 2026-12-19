/**
 * Network page (design N2): the current connection in one line, the networks nearby
 * with join, and how to find this miner (device name, address, MAC).
 */
import { useCallback, useEffect, useState } from "preact/hooks";
import { Lock, RefreshCw } from "lucide-preact";
import {
  getSystemInfo,
  patchSystem,
  restartSystem,
  scanWifiNetworks,
  setSSID,
  type SystemInfo,
  type WifiNetwork,
} from "../../utils/api";
import { logger } from "../../utils/logger";
import { useToast } from "../../context/ToastContext";
import {
  BUTTON,
  CARD,
  Card,
  Dot,
  FOCUS,
  INPUT,
  KICKER,
  LABEL,
  LINK,
  PageHeader,
  PRIMARY,
  Rows,
  SignalBars,
} from "../../components/ui";
import { hostnameError, isConnected, nearbyNetworks } from "./network";

const POLL_MS = 15_000;
const EMPTY = "—";

export function WifiPage() {
  const [info, setInfo] = useState<SystemInfo | null>(null);

  const load = useCallback(async () => {
    try {
      setInfo(await getSystemInfo());
    } catch (error) {
      logger.error("Failed to load network status:", error);
    }
  }, []);

  useEffect(() => {
    load();
    const id = window.setInterval(load, POLL_MS);
    return () => window.clearInterval(id);
  }, [load]);

  return (
    <div class='flex max-w-6xl flex-col gap-3 pb-8 text-left text-acs-ink md:gap-4'>
      <PageHeader title='Network' subtitle='Wi-Fi connection and how to find this miner.' />
      <ConnectionLine info={info} />
      <div class='grid items-start gap-3 md:gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]'>
        <NearbyCard info={info} />
        <FindCard info={info} onSaved={load} />
      </div>
    </div>
  );
}

function ConnectionLine({ info }: { info: SystemInfo | null }) {
  const connected = info ? isConnected(info) : false;
  return (
    <section
      aria-label='Connection'
      class={`${CARD} flex flex-wrap items-center gap-x-5 gap-y-1 px-3.5 py-3 md:px-4`}
    >
      <span class='flex items-center gap-2 text-sm font-semibold'>
        <Dot tone={!info ? "muted" : connected ? "success" : "danger"} />
        {!info ? "Loading" : connected ? info.ssid || "Connected" : "Not connected"}
      </span>
      {info?.wifiRSSI != null && (
        <span class='flex items-center gap-2 font-mono text-[12px] text-acs-ink-soft'>
          <span class={KICKER}>Signal</span>
          <SignalBars rssi={info.wifiRSSI} />
          {info.wifiRSSI} dBm
        </span>
      )}
      {info?.ipv4 && (
        <span class='flex items-center gap-2 font-mono text-[12px] text-acs-ink-soft'>
          <span class={KICKER}>IP</span>
          {info.ipv4}
        </span>
      )}
      {info?.hostname && (
        <span class='flex items-center gap-2 font-mono text-[12px] text-acs-ink-soft'>
          <span class={KICKER}>Name</span>
          {info.hostname}
        </span>
      )}
    </section>
  );
}

function NearbyCard({ info }: { info: SystemInfo | null }) {
  const { showToast } = useToast();
  const [networks, setNetworks] = useState<WifiNetwork[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [joining, setJoining] = useState(false);

  const scan = useCallback(async () => {
    setScanning(true);
    const result = await scanWifiNetworks();
    setScanning(false);
    if (result.success) {
      setNetworks(result.networks);
    } else {
      setNetworks([]);
      showToast("Could not scan for networks. Try again.", "error");
    }
  }, [showToast]);

  useEffect(() => {
    scan();
  }, [scan]);

  const current = info?.ssid ?? "";
  const list = networks ? nearbyNetworks(networks, current) : [];

  const pick = (name: string) => {
    setHidden(false);
    setSelected(selected === name ? null : name);
    setSsid(name);
    setPassword("");
  };

  const join = async () => {
    const name = ssid.trim();
    if (!name) {
      showToast("Enter the network name.", "error");
      return;
    }
    setJoining(true);
    try {
      const result = await setSSID(name, password);
      if (!result.success) throw new Error(result.message);
      await restartSystem();
      showToast(`Saved. The miner is restarting to join ${name}.`, "success");
      setSelected(null);
      setHidden(false);
      setPassword("");
    } catch (error) {
      logger.error("Failed to join network:", error);
      showToast(error instanceof Error ? error.message : "Could not save the network", "error");
    } finally {
      setJoining(false);
    }
  };

  const joinForm = (
    <div class='flex flex-col gap-2 px-3 pb-3'>
      {hidden && (
        <>
          <label htmlFor='wifi-ssid' class={LABEL}>
            Network name
          </label>
          <input id='wifi-ssid' class={INPUT} value={ssid} onInput={(e) => setSsid((e.target as HTMLInputElement).value)} autoComplete='off' />
        </>
      )}
      <label htmlFor='wifi-pass' class={LABEL}>
        Password for {ssid || "this network"}
      </label>
      <div class='flex gap-2'>
        <input
          id='wifi-pass'
          type='password'
          class={INPUT}
          value={password}
          autoComplete='off'
          onInput={(e) => setPassword((e.target as HTMLInputElement).value)}
          onKeyDown={(e) => e.key === "Enter" && join()}
        />
        <button type='button' class={PRIMARY} onClick={join} disabled={joining}>
          {joining ? "Joining..." : "Join"}
        </button>
      </div>
      <p class='text-[12px] text-acs-ink-muted'>
        Joining restarts the miner. If it cannot join, set Wi-Fi again on the Touch screen.
      </p>
    </div>
  );

  return (
    <Card
      title='Networks nearby'
      aside={
        <button type='button' class={BUTTON} onClick={scan} disabled={scanning} aria-label='Scan again'>
          <RefreshCw size={14} class={scanning ? "animate-spin motion-reduce:animate-none" : ""} aria-hidden='true' />
          <span class='hidden sm:inline'>{scanning ? "Scanning" : "Scan"}</span>
        </button>
      }
    >
      {networks === null ? (
        <p class='py-2 text-[13px] text-acs-ink-muted'>Scanning for networks</p>
      ) : list.length === 0 ? (
        <p class='py-2 text-[13px] text-acs-ink-muted'>No 2.4 GHz networks found. The miner uses 2.4 GHz only.</p>
      ) : (
        <ul class='flex flex-col gap-1'>
          {list.map((n) => {
            const isCurrent = n.ssid === current;
            const open = selected === n.ssid && !hidden;
            return (
              <li key={n.ssid} class={open ? "rounded-lg border border-acs-hairline" : ""}>
                <button
                  type='button'
                  onClick={() => !isCurrent && pick(n.ssid)}
                  aria-expanded={open}
                  disabled={isCurrent}
                  class={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-[13px] ${isCurrent ? "cursor-default" : "hover:bg-acs-surface-hover"} ${FOCUS}`}
                >
                  <span class='min-w-0 flex-1 truncate'>{n.ssid}</span>
                  {isCurrent && <span class={KICKER}>Connected</span>}
                  {n.authmode !== 0 && <Lock size={12} class='text-acs-ink-muted' aria-label='Needs a password' />}
                  <SignalBars rssi={n.rssi} />
                </button>
                {open && joinForm}
              </li>
            );
          })}
        </ul>
      )}
      <div class='mt-2'>
        {hidden ? (
          <div class='rounded-lg border border-acs-hairline pt-3'>{joinForm}</div>
        ) : (
          <button
            type='button'
            class={LINK}
            onClick={() => {
              setHidden(true);
              setSelected(null);
              setSsid("");
              setPassword("");
            }}
          >
            Join a hidden network
          </button>
        )}
      </div>
    </Card>
  );
}

function FindCard({ info, onSaved }: { info: SystemInfo | null; onSaved: () => void }) {
  const { showToast } = useToast();
  const [name, setName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const value = name ?? info?.hostname ?? "";
  const changed = info != null && name != null && name !== info.hostname;
  const error = changed ? hostnameError(value) : null;

  const save = async () => {
    if (error) return;
    setSaving(true);
    try {
      await patchSystem({ hostname: value.trim() });
      await restartSystem();
      showToast("Name saved. The miner is restarting.", "success");
      setName(null);
      onSaved();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save the name", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title='Find this miner'>
      <div class='flex flex-col gap-1'>
        <label htmlFor='device-name' class={LABEL}>
          Device name
        </label>
        <div class='flex gap-2'>
          <input
            id='device-name'
            class={INPUT}
            value={value}
            maxLength={32}
            autoComplete='off'
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
          />
          {changed && (
            <button type='button' class={PRIMARY} onClick={save} disabled={saving || !!error}>
              {saving ? "Saving..." : "Save"}
            </button>
          )}
        </div>
        <p class='flex items-center gap-1.5 text-[12px] text-acs-ink-muted'>
          {error && <Dot tone='danger' class='size-1.5' />}
          {error ?? (changed ? "Saving restarts the miner." : "Letters, numbers and dashes. Other devices on your network see this name.")}
        </p>
      </div>
      <div class='mt-2'>
        <Rows
          rows={[
            {
              label: "Open in a browser",
              value: info?.ipv4 ? (
                <a href={`http://${info.ipv4}`} class={LINK}>
                  http://{info.ipv4}
                </a>
              ) : (
                EMPTY
              ),
            },
            { label: "MAC address", value: info?.macAddr || EMPTY },
          ]}
        />
      </div>
    </Card>
  );
}
