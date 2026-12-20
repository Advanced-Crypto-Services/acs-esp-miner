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

/** Size of the www partition (partitions.csv). www.bin is always built at this size. */
export const WWW_SIZE = 0x200000;

/** Bytes to read from the start of a file before install: image header plus app description. */
export const HEADER_BYTES = 256;

const ESP_IMAGE_MAGIC = 0xe9;
const ESP32S3_CHIP_ID = 9;
const APP_DESC_OFFSET = 32; // 24-byte image header + 8-byte first segment header
const APP_DESC_MAGIC = 0xabcd5432;
const MINER_PROJECT = "esp-miner";
const DISPLAY_PROJECT = "ESP32_Bitaxe_Display";

export interface ImageCheck {
  /** Why the file must not be installed, or null when it is the right file. */
  error: string | null;
  /** Firmware version stored in the file, when it is a miner firmware image. */
  version?: string;
}

function cString(bytes: Uint8Array, start: number, length: number): string {
  const slice = bytes.subarray(start, start + length);
  const end = slice.indexOf(0);
  return new TextDecoder().decode(end === -1 ? slice : slice.subarray(0, end));
}

/**
 * Checks the file's contents, not its name, so a renamed display or old file is caught
 * before the upload. The firmware checks the same things again before it boots a new image.
 */
export function checkImage(target: Target, header: Uint8Array, size: number): ImageCheck {
  const isApp = header.length >= 16 && header[0] === ESP_IMAGE_MAGIC;
  if (target === "webapp") {
    if (isApp || size !== WWW_SIZE) {
      return { error: "This is not the web app file. Choose www.bin from the same release." };
    }
    return { error: null };
  }

  if (!isApp || header.length < APP_DESC_OFFSET + 80) {
    return { error: "This is not a firmware file. Choose esp-miner.bin." };
  }
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (view.getUint16(12, true) !== ESP32S3_CHIP_ID) {
    return { error: "This firmware is for a different chip. Choose esp-miner.bin for this miner." };
  }
  if (view.getUint32(APP_DESC_OFFSET, true) !== APP_DESC_MAGIC) {
    return { error: "This looks like a full factory image. Choose esp-miner.bin, not the merged file." };
  }
  const project = cString(header, APP_DESC_OFFSET + 48, 32);
  const version = cString(header, APP_DESC_OFFSET + 16, 32);
  if (project === DISPLAY_PROJECT) {
    return { error: "This is display (Touch screen) firmware. Install it on the display's own update page." };
  }
  if (project !== MINER_PROJECT) {
    return { error: "This is not miner firmware. Choose esp-miner.bin." };
  }
  return { error: null, version };
}
