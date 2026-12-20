/**
 * Firmware page (design F1 with F3's progress): the release for this miner, install from
 * a file, and a step list with progress while an install runs.
 */
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { Check, ExternalLink, Upload, X } from "lucide-preact";
import {
  FIRMWARE_LATEST_URL,
  WEBAPP_LATEST_URL,
  fetchLatestRelease,
  getSystemInfo,
  isNewerVersion,
  waitForFirmwareUpdate,
  type GitHubRelease,
  type SystemInfo,
} from "../../utils/api";
import { logger } from "../../utils/logger";
import { BUTTON, CARD, Card, Dot, KICKER, LINK, PageHeader, PRIMARY, Rows, Status } from "../../components/ui";
import {
  checkImage,
  ENDPOINT,
  FILE_NAME,
  fileError,
  HEADER_BYTES,
  releaseBullets,
  stepsFor,
  uploadWithProgress,
  type ImageCheck,
  type Phase,
  type Target,
} from "./update";

const EMPTY = "—";

interface Job {
  target: Target;
  fileName: string;
  phase: Phase;
  failedAt?: Phase;
  progress: number;
  message?: string;
}

export function UpdatesPage() {
  const [info, setInfo] = useState<SystemInfo | null>(null);
  const [release, setRelease] = useState<GitHubRelease | null>(null);
  const [releaseError, setReleaseError] = useState(false);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [checking, setChecking] = useState(false);
  const [job, setJob] = useState<Job | null>(null);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      setInfo(await getSystemInfo());
    } catch (error) {
      logger.error("Failed to load system info:", error);
    }
    try {
      setRelease(await fetchLatestRelease());
      setReleaseError(false);
    } catch {
      setReleaseError(true);
    }
    setCheckedAt(new Date());
    setChecking(false);
  }, []);

  useEffect(() => {
    check();
  }, [check]);

  const install = async (target: Target, file: File) => {
    setJob({ target, fileName: file.name, phase: "upload", progress: 0 });
    try {
      await uploadWithProgress(ENDPOINT[target], file, (share) =>
        setJob((j) => (j ? { ...j, progress: share, phase: share >= 1 ? "install" : "upload" } : j))
      );
      if (target === "webapp") {
        setJob((j) => (j ? { ...j, phase: "check" } : j));
        window.setTimeout(() => window.location.reload(), 1500);
        return;
      }
      setJob((j) => (j ? { ...j, phase: "restart" } : j));
      await new Promise((r) => window.setTimeout(r, 3000));
      setJob((j) => (j ? { ...j, phase: "check" } : j));
      const result = await waitForFirmwareUpdate();
      if (!result.success) throw new Error(result.message);
      setJob((j) => (j ? { ...j, phase: "done", message: `The miner runs ${result.currentVersion}.` } : j));
      await check();
    } catch (error) {
      setJob((j) =>
        j
          ? {
              ...j,
              failedAt: j.phase,
              phase: "failed",
              message: error instanceof Error ? error.message : "The install stopped.",
            }
          : j
      );
    }
  };

  const busy = job !== null && job.phase !== "done" && job.phase !== "failed";

  return (
    <div class='flex max-w-6xl flex-col gap-3 pb-8 text-left text-acs-ink md:gap-4'>
      <PageHeader title='Firmware' subtitle='Keep the miner and its web app up to date.' />
      <div class='grid items-start gap-3 md:gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]'>
        {job ? (
          <ProgressCard job={job} onClose={busy ? undefined : () => setJob(null)} />
        ) : (
          <ReleaseCard
            info={info}
            release={release}
            failed={releaseError}
            checkedAt={checkedAt}
            checking={checking}
            onCheck={check}
          />
        )}
        <div class='flex min-w-0 flex-col gap-3 md:gap-4'>
          <FileCard disabled={busy} onInstall={install} />
          <Card title='Touch display'>
            <p class='text-[13px] text-acs-ink-muted'>
              The display has its own firmware. It checks for updates and installs them from
              its own settings, on the display.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}

function ReleaseCard({
  info,
  release,
  failed,
  checkedAt,
  checking,
  onCheck,
}: {
  info: SystemInfo | null;
  release: GitHubRelease | null;
  failed: boolean;
  checkedAt: Date | null;
  checking: boolean;
  onCheck: () => void;
}) {
  const current = info?.version ?? null;
  const latest = release?.tag_name ?? null;
  const hasUpdate = !!(current && latest && isNewerVersion(current, latest));
  const bullets = hasUpdate ? releaseBullets(release?.body) : [];

  const title = !checkedAt
    ? "Checking for updates"
    : failed
      ? "Could not check for updates"
      : hasUpdate
        ? `Update available: ${latest}`
        : `Up to date: ${current ?? EMPTY}`;

  return (
    <Card label='Firmware release'>
      <Status tone={!checkedAt ? "muted" : failed ? "warning" : hasUpdate ? "accent" : "success"}>{title}</Status>
      {failed && (
        <p class='mt-1 text-[13px] text-acs-ink-muted'>
          This page asks GitHub for the latest release. Check that this computer can reach the internet.
        </p>
      )}
      {bullets.length > 0 && (
        <ul class='mt-3 list-disc space-y-1 pl-5 text-[13px] text-acs-ink-soft'>
          {bullets.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      )}
      {release?.html_url && (
        <a href={release.html_url} target='_blank' rel='noopener noreferrer' class={`${LINK} mt-2 inline-flex items-center gap-1 self-start`}>
          Full release notes
          <ExternalLink size={12} aria-hidden='true' />
        </a>
      )}
      <div class='mt-3'>
        <Rows
          rows={[
            { label: "Installed", value: current ?? EMPTY },
            { label: "Latest", value: latest ?? EMPTY },
            {
              label: "Released",
              value: release?.published_at
                ? new Date(release.published_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
                : EMPTY,
            },
            { label: "Last checked", value: checkedAt ? checkedAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : EMPTY },
          ]}
        />
      </div>
      {hasUpdate ? (
        <div class='mt-3 flex flex-col gap-2'>
          <p class='text-[13px] text-acs-ink-soft'>
            1. Download both files. 2. Install each one with "Install from a file".
          </p>
          <div class='flex flex-wrap gap-2'>
            <a href={FIRMWARE_LATEST_URL} download='esp-miner.bin' class={PRIMARY}>
              Download firmware
            </a>
            <a href={WEBAPP_LATEST_URL} download='www.bin' class={BUTTON}>
              Download web app
            </a>
          </div>
        </div>
      ) : (
        <button type='button' class={`${BUTTON} mt-3 self-start`} onClick={onCheck} disabled={checking}>
          {checking ? "Checking..." : "Check again"}
        </button>
      )}
    </Card>
  );
}

function FileCard({ disabled, onInstall }: { disabled: boolean; onInstall: (target: Target, file: File) => void }) {
  return (
    <Card title='Install from a file'>
      <p class='mb-3 text-[13px] text-acs-ink-muted'>For updates, support or offline installs. Each release has both files.</p>
      <div class='grid gap-2 sm:grid-cols-2 lg:grid-cols-1 rail:grid-cols-2'>
        <FilePick target='firmware' title='Miner firmware' disabled={disabled} onInstall={onInstall} />
        <FilePick target='webapp' title='Web app' disabled={disabled} onInstall={onInstall} />
      </div>
    </Card>
  );
}

function FilePick({
  target,
  title,
  disabled,
  onInstall,
}: {
  target: Target;
  title: string;
  disabled: boolean;
  onInstall: (target: Target, file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<ImageCheck | null>(null);
  const choose = (next: File | null) => {
    setFile(next);
    setCheck(null);
    if (!next) return;
    next
      .slice(0, HEADER_BYTES)
      .arrayBuffer()
      .then((buf) => setCheck(checkImage(target, new Uint8Array(buf), next.size)))
      .catch(() => setCheck({ error: "This file could not be read. Choose it again." }));
  };
  const error = file ? (fileError(target, file) ?? check?.error ?? null) : null;
  const ready = file !== null && check !== null && error === null;
  return (
    <div class='flex min-w-0 flex-col gap-2 rounded-lg border border-dashed border-acs-hairline p-3'>
      <p class='flex items-center gap-2 text-[13px] font-semibold'>
        <Upload size={14} aria-hidden='true' />
        {title}
      </p>
      <p class='truncate font-mono text-[12px] text-acs-ink-muted'>{file ? file.name : FILE_NAME[target]}</p>
      {ready && check?.version && (
        <p class='text-[12px] text-acs-ink-soft'>
          Miner firmware <span class='font-mono'>{check.version}</span>
        </p>
      )}
      {error && (
        <p class='flex items-start gap-1.5 text-[12px] text-acs-ink-soft'>
          <Dot tone='danger' class='mt-1 size-1.5' />
          {error}
        </p>
      )}
      <input
        ref={input}
        type='file'
        accept='.bin'
        class='sr-only'
        aria-label={`Choose the ${title.toLowerCase()} file`}
        onChange={(e) => choose((e.target as HTMLInputElement).files?.[0] ?? null)}
      />
      <div class='flex flex-wrap gap-2'>
        <button type='button' class={BUTTON} onClick={() => input.current?.click()} disabled={disabled}>
          {file ? "Change file" : "Choose file"}
        </button>
        {ready && (
          <button type='button' class={PRIMARY} onClick={() => onInstall(target, file)} disabled={disabled}>
            Install
          </button>
        )}
      </div>
    </div>
  );
}

function ProgressCard({ job, onClose }: { job: Job; onClose?: () => void }) {
  const steps = stepsFor(job.target, job.phase, job.failedAt);
  const heading =
    job.phase === "done"
      ? "Update finished"
      : job.phase === "failed"
        ? "Update stopped"
        : `Installing ${job.target === "firmware" ? "firmware" : "web app"}`;
  return (
    <section aria-label='Update progress' aria-live='polite' class={`${CARD} flex flex-col px-3.5 pb-3.5 md:px-4 md:pb-4`}>
      <div class='flex min-h-12 items-center justify-between gap-3'>
        <h2 class='text-sm font-semibold'>{heading}</h2>
        <span class='truncate font-mono text-[12px] text-acs-ink-muted'>{job.fileName}</span>
      </div>
      <ol class='flex flex-col divide-y divide-acs-hairline'>
        {steps.map((s, i) => (
          <li key={s.label} class='flex flex-col gap-2 py-2.5'>
            <div class='flex items-center gap-3 text-[13px]'>
              <span
                class={`flex size-6 shrink-0 items-center justify-center rounded-full border font-mono text-[11px] ${s.state === "done" ? "border-acs-success" : s.state === "active" ? "border-acs-accent" : s.state === "failed" ? "border-acs-danger" : "border-acs-hairline text-acs-ink-muted"}`}
                aria-hidden='true'
              >
                {s.state === "done" ? <Check size={12} /> : s.state === "failed" ? <X size={12} /> : i + 1}
              </span>
              <span class={`flex-1 ${s.state === "waiting" ? "text-acs-ink-muted" : ""}`}>{s.label}</span>
              {i === 0 && s.state === "active" && (
                <span class='font-mono text-[12px] text-acs-ink-soft'>{Math.round(job.progress * 100)} %</span>
              )}
              <span class='sr-only'>{s.state}</span>
            </div>
            {i === 0 && s.state === "active" && (
              <div class='ml-9 h-1 overflow-hidden rounded-full bg-acs-hairline'>
                <div class='h-full rounded-full bg-acs-accent' style={{ width: `${Math.round(job.progress * 100)}%` }} />
              </div>
            )}
          </li>
        ))}
      </ol>
      {job.message && <p class='mt-2 text-[13px] text-acs-ink-soft'>{job.message}</p>}
      {job.phase !== "done" && job.phase !== "failed" ? (
        <p class='mt-3 flex items-center gap-2 border-l-2 border-acs-warning pl-3 text-[12px] text-acs-ink-soft'>
          Keep the miner plugged in and this page open.
          {job.target === "firmware" ? " Mining pauses until the miner restarts." : ""}
        </p>
      ) : (
        onClose && (
          <button type='button' class={`${BUTTON} mt-3 self-start`} onClick={onClose}>
            {job.phase === "failed" ? "Back" : "Done"}
          </button>
        )
      )}
      <p class={`${KICKER} sr-only`}>Step {steps.findIndex((s) => s.state === "active") + 1} of {steps.length}</p>
    </section>
  );
}
