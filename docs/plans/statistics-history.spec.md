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

## Credit

The endpoint path and shape follow bitaxeorg/ESP-Miner (PR #898, GPL-3.0).
