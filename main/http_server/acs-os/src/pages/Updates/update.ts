/** Firmware page helpers: upload with progress, update steps, and release-note bullets. */

export type Target = "firmware" | "webapp";

export const ENDPOINT: Record<Target, string> = {
  firmware: "/api/system/OTA",
  webapp: "/api/system/OTAWWW",
};

export const FILE_NAME: Record<Target, string> = {
  firmware: "esp-miner.bin",
  webapp: "www.bin",
};

export type StepState = "done" | "active" | "waiting" | "failed";

export interface Step {
  label: string;
  state: StepState;
}

/** Phases of an install, in order. Firmware restarts the miner; the web app does not. */
export type Phase = "upload" | "install" | "restart" | "check" | "done" | "failed";

export function stepsFor(target: Target, phase: Phase, failedAt?: Phase): Step[] {
  const order: Phase[] =
    target === "firmware" ? ["upload", "install", "restart", "check"] : ["upload", "install", "check"];
  const label: Record<Phase, string> = {
    upload: "Send the file",
    install: target === "firmware" ? "Install firmware" : "Install web app",
    restart: "Restart the miner",
    check: target === "firmware" ? "Check the new version" : "Reload this page",
    done: "",
    failed: "",
  };
  const at = phase === "failed" ? (failedAt ?? "upload") : phase;
  const index = at === "done" ? order.length : order.indexOf(at);
  return order.map((p, i) => ({
    label: label[p],
    state:
      i < index ? "done" : i === index ? (phase === "failed" ? "failed" : "active") : "waiting",
  }));
}

/** POST a file as octet-stream and report the share sent, 0 to 1. Resolves on HTTP 2xx. */
export function uploadWithProgress(
  url: string,
  file: Blob,
  onProgress: (share: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(xhr.responseText?.trim() || `The miner refused the file (HTTP ${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("The upload stopped. Check the connection and try again."));
    xhr.send(file);
  });
}

/** Up to `max` bullet lines from a GitHub release body (markdown). */
export function releaseBullets(body: string | null | undefined, max = 5): string[] {
  if (!body) return [];
  return body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+/.test(line))
    .map((line) =>
      line
        .replace(/^[-*]\s+/, "")
        .replace(/\*\*|__|`/g, "")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .trim()
    )
    .filter(Boolean)
    .slice(0, max);
}

/** Wrong-file check before sending: name and size. Returns error text or null. */
export function fileError(target: Target, file: { name: string; size: number }): string | null {
  if (!file.name.toLowerCase().endsWith(".bin")) return `Choose the ${FILE_NAME[target]} file.`;
  if (target === "webapp" && !/www/i.test(file.name)) {
    return "This looks like a firmware file. Choose www.bin for the web app.";
  }
  if (target === "firmware" && /www/i.test(file.name)) {
    return "This looks like the web app file. Choose esp-miner.bin for the firmware.";
  }
  if (file.size === 0) return "The file is empty.";
  return null;
}
