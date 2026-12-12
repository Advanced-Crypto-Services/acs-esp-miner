# Spec: `GET /api/system/statistics`

Contract for plan `statistics-history.md`. Stories US-4, US-6 and US-7 test against this file.

## Request

```
GET /api/system/statistics
GET /api/system/statistics?columns=hashRate,temp
```

- `columns` is optional. It is a comma-separated list of column names from the table below.
- With no `columns`, the response holds every column.
- The handler ignores an unknown name. It always adds `timestamp` as the last column.

## Response

`200 OK`, `Content-Type: application/json`, sent in chunks.

```json
{
  "currentTimestamp": 5400000,
  "labels": ["hashRate", "temp", "vrTemp", "power", "fanrpm", "timestamp"],
  "statistics": [
    [1021.4, 58.2, 61.0, 18.9, 4320, 60000],
    [1018.7, 58.4, 61.2, 18.9, 4335, 120000]
  ]
}
```

- `currentTimestamp`: milliseconds since boot when the handler ran.
- `statistics`: one array per row, oldest first. The values follow the order of `labels`.
- An empty buffer returns `"statistics": []`.

## Columns

| Name | Unit | Source |
|------|------|--------|
| `hashRate` | GH/s | `SYSTEM_MODULE.current_hashrate` |
| `temp` | °C | `POWER_MANAGEMENT_MODULE.chip_temp_avg` |
| `vrTemp` | °C | `POWER_MANAGEMENT_MODULE.vr_temp` |
| `power` | W | `POWER_MANAGEMENT_MODULE.power` |
| `fanrpm` | RPM | `POWER_MANAGEMENT_MODULE.fan_rpm` |
| `timestamp` | ms since boot | sample time |

The names match the keys in `/api/system/info`, and upstream ESP-Miner where upstream has the same value.

## Additions to `/api/system/info`

| Key | Type | Meaning |
|-----|------|---------|
| `isPSRAMAvailable` | 0 or 1 | `esp_psram_is_initialized()` |
| `statsWindowSeconds` | number | Rows the buffer holds × 60. 86400 with PSRAM, 7200 without. |

## Browser conversion

```
rowUnixSeconds = floor((Date.now() - currentTimestamp + row.timestamp) / 1000)
```

The browser drops a row whose value is not a finite number.

## Last hour on flash

Approved by James on 2026-12-12, for remote support. The 24 h history stays in RAM. A copy of the newest 60 rows goes to the data partition (`/data`, or `/www/data` on the old layout).

| File | Written | Kept until |
|------|---------|------------|
| `statsLastHour.bin` | Software restart, overheat stop, and every 10 minutes | The next save |
| `statsOverheat.bin` | Overheat stop | The next overheat stop |

Rules:

- A restart or periodic save needs 10 rows or more. A restart loop then cannot replace a long file with a short one. An overheat save has no minimum.
- A restart save and an overheat save add one row at that moment.
- In the hour after an overheat stop, each save keeps the reason `overheat`.
- A separate task (`statistics save`) writes the files. `statistics_save_last_hour()` waits for it for 3 s at most.
- The file holds a header (magic `STH1`, version, row size, reason, uptime, Unix time, row count), the rows, and a Fletcher-32 check value (`components/statistics/statistics_store.c`). A file that fails a check is ignored.
- SPIFFS does not replace a file on rename. The task writes `*.tmp`, removes the old file and renames. The reader falls back to `*.tmp`.
- Flash wear: one write of about 1.5 KB per 10 minutes, about 220 KB per day on a 1 MB partition with wear levelling.
- A panic or a power loss runs no save. The 10 minute save covers both.

### `GET /api/system/statistics/previous`

```json
{
  "labels": ["hashRate", "temp", "vrTemp", "power", "fanrpm", "timestamp"],
  "previous": {
    "reason": "restart",
    "savedUptimeSeconds": 5100,
    "savedAt": 1797100000,
    "statistics": [[1021.4, 58.2, 61.0, 18.9, 4320, 1560000]]
  },
  "lastOverheat": null
}
```

- `previous`: `statsLastHour.bin` as it was when this session started. `null` when there was none.
- `lastOverheat`: `statsOverheat.bin`. `null` when there is none.
- `savedAt`: Unix seconds, or `null` when the clock was not set.
- `timestamp` in a row is milliseconds since the boot of the session that wrote the file.
- No `columns` parameter. The response holds every column.

## Credit

The endpoint path and shape follow bitaxeorg/ESP-Miner (PR #898, GPL-3.0).
