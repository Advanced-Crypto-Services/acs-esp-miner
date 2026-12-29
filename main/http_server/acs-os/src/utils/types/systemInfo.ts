export interface SystemInfo {
  power: number;
  voltage: number;
  current: number;
  temp: number;
  vrTemp: number;
  expectedHashrate: number;
  hashRate: number;
  bestDiff: string;
  bestSessionDiff: string;
  stratumDiff: number;
  isUsingFallbackStratum: number;
  /** 1 from the first line the pool sends until the connection closes. Missing on older firmware. */
  poolConnected?: number;
  isPSRAMAvailable: number;
  /** History the miner keeps for /api/system/statistics, in seconds. Absent on older firmware. */
  statsWindowSeconds?: number;
  freeHeap: number;
  coreVoltage: number;
  coreVoltageActual: number;
  frequency: number;
  ssid: string;
  macAddr: string;
  hostname: string;
  wifiStatus: string;
  apEnabled: number;
  sharesAccepted: number;
  sharesRejected: number;
  uptimeSeconds: number;
  asicCount: number;
  smallCoreCount: number;
  ASICModel: string;
  stratumURL: string;
  fallbackStratumURL: string;
  stratumPort: number;
  fallbackStratumPort: number;
  stratumUser: string;
  fallbackStratumUser: string;
  stratumPassword?: string;
  fallbackStratumPassword?: string;
  version: string;
  /** Factory serial number from NVS. Empty when the factory config did not set one. */
  serialnumber?: string;
  idfVersion: string;
  boardVersion: string;
  runningPartition: string;
  flipscreen: number;
  overheat_mode: number;
  invertscreen: number;
  invertfanpolarity: number;
  autofanspeed: number;
  fanspeed: number;
  fanrpm: number;
  autotune?: number;
  autotune_preset?: string;
  status?: "online" | "offline" | "warning";
  ipAddress?: string;
  /** Signal of the joined Wi-Fi network in dBm. Absent on older firmware or when not joined. */
  wifiRSSI?: number;
  /** IP address on the Wi-Fi network. Absent on older firmware or when it has none. */
  ipv4?: string;
}
