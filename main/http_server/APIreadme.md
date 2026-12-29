# ESP32 Miner HTTP API Documentation

This document describes the REST API endpoints available in the ESP32 miner HTTP server. The API provides access to system information, configuration, themes, logging, and firmware updates.

## Base URL

All API endpoints are relative to the device's IP address:
- **Development**: `http://192.168.1.100` (example)
- **AP Mode**: `http://192.168.4.1` (default AP IP)

## Authentication & CORS

### Network Access Control
- API requests are restricted to private IP ranges when in STA mode
- All requests are allowed when in AP mode
- CORS headers are automatically added to responses

### CORS Headers
```
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS
Access-Control-Allow-Headers: Content-Type
```

## API Endpoints

### System Information

#### GET `/api/system/info`
Get comprehensive system information including mining stats, hardware info, and configuration.

**Key Response Fields:**
- `hashRate`: Current actual hashrate in GH/s
- `expectedHashrate`: Theoretical maximum hashrate in GH/s based on current frequency and hardware configuration
- `temp`: ASIC temperature in Celsius
- `power`: Current power consumption in watts
- `voltage`: Input voltage in volts
- `frequency`: Current ASIC frequency in MHz
- `coreVoltage`: Target core voltage in millivolts
- `asicCount`: Number of ASIC chips
- `smallCoreCount`: Number of small cores per ASIC
- `wifiRSSI`: Signal strength of the joined Wi-Fi network in dBm. Absent when not joined
- `ipv4`: The miner's IP address on the Wi-Fi network. Absent when it has none
- `isPSRAMAvailable`: `1` when the board has working PSRAM, else `0`
- `statsWindowSeconds`: How much history `/api/system/statistics` can hold, in seconds. `86400` (24 h) with PSRAM, `7200` (2 h) without, `0` when history is off

**Response Example:**
```json
{
  "power": 45.2,
  "voltage": 12.1,
  "current": 3.7,
  "temp": 65,
  "vrTemp": 58,
  "hashRate": 120.5,
  "expectedHashrate": 134.4,
  "bestDiff": "1.2K",
  "bestSessionDiff": "2.1K", 
  "stratumDiff": 16.0,
  "isUsingFallbackStratum": 0,
  "poolConnected": 1,
  "freeHeap": 180000,
  "coreVoltage": 1200,
  "coreVoltageActual": 1198,
  "frequency": 500,
  "ssid": "MyWiFi",
  "macAddr": "AA:BB:CC:DD:EE:FF",
  "hostname": "esp-miner",
  "wifiStatus": "Connected",
  "wifiRSSI": -58,
  "ipv4": "192.168.1.42",
  "sharesAccepted": 150,
  "sharesRejected": 2,
  "uptimeSeconds": 3600,
  "asicCount": 1,
  "smallCoreCount": 672,
  "ASICModel": "BM1368",
  "stratumURL": "stratum+tcp://pool.example.com",
  "fallbackStratumURL": "stratum+tcp://backup.example.com",
  "stratumPort": 4334,
  "fallbackStratumPort": 4334,
  "stratumUser": "username.worker",
  "fallbackStratumUser": "username.worker2",
  "version": "1.0.0",
  "idfVersion": "v5.1.1",
  "boardVersion": "v1.0",
  "runningPartition": "factory",
  "flipscreen": 1,
  "overheat_mode": 0,
  "invertscreen": 0,
  "invertfanpolarity": 1,
  "autofanspeed": 1,
  "fanspeed": 50,
  "fanrpm": 3000,
  "autotune": 1,
  "autotune_preset": "balance",
  "serialnumber": "ACS240001",
  "isPSRAMAvailable": 1,
  "statsWindowSeconds": 86400
}
```

#### GET `/api/system/statistics`
Get the miner's recent history: one row per minute since boot, oldest first. The firmware keeps 24 hours with PSRAM and 2 hours without (see `statsWindowSeconds`). History lives in RAM, so a reboot clears it. The first row arrives 60 seconds after boot.

**Query Parameters:**
- `columns` (optional): A comma-separated list of column names, for example `?columns=hashRate,temp`. The response then holds only those columns, plus `timestamp`. The firmware ignores unknown names. Without `columns`, the response holds every column.

**Columns** (always in this order):

| Name | Unit | Meaning |
|------|------|---------|
| `hashRate` | GH/s | Hashrate, as in `/api/system/info` |
| `temp` | °C | Average ASIC temperature |
| `vrTemp` | °C | Voltage regulator temperature |
| `power` | W | Power use |
| `fanrpm` | RPM | Fan speed |
| `asicErrors` | count | ASIC errors in the minute before the sample (see `/api/system/diagnostics`) |
| `timestamp` | ms since boot | When the firmware took the sample. Always the last column |

A value that the sensor could not read is `null`.

**Response Example:**
```json
{
  "currentTimestamp": 5400000,
  "labels": ["hashRate", "temp", "vrTemp", "power", "fanrpm", "asicErrors", "timestamp"],
  "statistics": [
    [1021.40, 58.2, 61.0, 18.90, 4320, 0, 60000],
    [1018.70, 58.4, 61.2, 18.90, 4335, 2, 120000]
  ]
}
```

- `currentTimestamp`: Milliseconds since boot when the miner answered. To get the wall-clock time of a row, use `Date.now() - currentTimestamp + row timestamp`.
- An empty history returns `"statistics": []`.
- The response is sent in chunks. 24 hours of rows is about 60 KB.
- The path and shape follow bitaxeorg/ESP-Miner. Our column names match the keys in `/api/system/info`.

#### GET `/api/system/statistics/previous`
Get the last hour of history that the miner saved to flash. Support uses it to see what happened before a restart or an overheat stop. The live history above is in RAM, and a reboot clears it.

The miner saves the newest 60 rows to its data partition:
- before each software restart (`reason` is `restart`),
- at an overheat stop (`reason` is `overheat`), and
- every 10 minutes (`reason` is `periodic`), so a crash or a power loss loses 10 minutes at most.

A restart or periodic save needs 10 rows or more. A shorter session keeps the older file.

**Response Example:**
```json
{
  "labels": ["hashRate", "temp", "vrTemp", "power", "fanrpm", "timestamp"],
  "previous": {
    "reason": "restart",
    "savedUptimeSeconds": 5100,
    "savedAt": 1797100000,
    "statistics": [
      [1021.40, 58.2, 61.0, 18.90, 4320, 1560000],
      [1018.70, 58.4, 61.2, 18.90, 4335, 1620000]
    ]
  },
  "lastOverheat": null
}
```

- `previous`: The file as it was when this session started, so it describes an earlier session. `null` when there is none.
- `lastOverheat`: The hour before the most recent overheat stop. The miner keeps it until the next overheat stop. `null` when there is none.
- `reason`: `restart`, `overheat` or `periodic`. A save in the hour after an overheat stop keeps the reason `overheat`.
- `savedUptimeSeconds`: Seconds since boot, in that session, when the miner wrote the file.
- `savedAt`: Unix time in seconds when the miner wrote the file. `null` when the clock was not set.
- `statistics`: At most 60 rows, oldest first, always with every column. `timestamp` is milliseconds since the boot of that session. Wall-clock time of a row: `savedAt - savedUptimeSeconds + timestamp / 1000`.
- Before a restart and at an overheat stop, the miner adds one more row at that moment.
- On the old partition layout (no `data` partition), the files are in the `www` partition and a web UI update erases them.

#### GET `/api/system/diagnostics`
Support and maintenance data that survives restarts and factory resets (NVS namespace `diag`). It holds no password, Wi-Fi name or pool user.

**Response Example:**
```json
{
  "device": {"serialNumber": "...", "buildDate": "06052025", "boardVersion": "601", "deviceModel": "gamma", "asicModel": "BM1370", "asicCount": 1, "macAddr": "7C:DF:A1:00:00:00"},
  "available": true,
  "firmware": "v2.6.0",
  "idfVersion": "v5.4",
  "uptimeSeconds": 5400,
  "clockSet": true,
  "restarts24h": 2,
  "lifetime": {
    "boots": 41,
    "runSeconds": 1296000,
    "resetReasons": {"unknown": 0, "powerOn": 30, "software": 9, "crash": 1, "watchdog": 0, "brownout": 1, "other": 0},
    "fanStalls": 0,
    "overheatEvents": 0,
    "asicErrors": {"lowDiff": 12, "invalidJob": 0, "rxInvalid": 3, "uartError": 0}
  },
  "session": {"asicErrors": {"lowDiff": 1, "invalidJob": 0, "rxInvalid": 0, "uartError": 0}, "fanStalled": false},
  "restarts": [
    {"reason": "software", "at": 1797460000, "previousRunSeconds": 86400, "firmware": "v2.6.0"}
  ],
  "lastCrash": {"task": "asic", "pc": "0x4201a2b4", "backtrace": ["0x4201a2b4", "0x42019f10"], "backtraceCorrupted": false, "elfSha256": "1a2b3c4d5e6f7a8b"}
}
```

- `restarts24h`: boots in the last 24 hours, counted from the newest 8 starts the miner keeps. So 8 means 8 or more. `null` until the clock is set (SNTP).
- `restarts`: the newest 8 boots, newest first. `reason` is `powerOn` (power applied or restored), `software` (API restart, update, settings), `crash` (panic), `watchdog`, `brownout` (supply voltage too low), `other` or `unknown`. `at` is `null` when the clock was never set in that session. `previousRunSeconds` is how long the session before ran, as last saved (saves run every 10 minutes and on a software restart).
- `lifetime.runSeconds`, `lifetime.asicErrors` and `fanStalls` save every 10 minutes, so a crash or power loss can lose up to 10 minutes of them.
- `asicErrors`: `lowDiff` is a nonce below the chip's own difficulty (a wrong hash). `invalidJob` is a nonce for a job the firmware did not send. `rxInvalid` is a frame with a bad length or preamble. `uartError` is a UART driver error.
- A fan stall is a fan duty of 20% or more with under 200 RPM for 15 seconds.
- `lastCrash`: the summary of the core dump in flash, or `null`. Decode the addresses with the ELF of the firmware whose SHA-256 starts with `elfSha256`. It stays until the next crash replaces it.

### System Configuration

#### PATCH `/api/system`
Update system configuration parameters.

**Request Body Example:**
```json
{
  "stratumURL": "stratum+tcp://newpool.example.com",
  "stratumPort": 4334,
  "stratumUser": "newuser.worker",
  "stratumPassword": "password",
  "fallbackStratumURL": "stratum+tcp://backup.example.com",
  "fallbackStratumPort": 4334,
  "fallbackStratumUser": "backup.worker",
  "fallbackStratumPassword": "password",
  "ssid": "NewWiFi",
  "wifiPass": "password123",
  "hostname": "my-miner",
  "coreVoltage": 1200,
  "frequency": 500,
  "flipscreen": 1,
  "overheat_mode": 0,
  "invertscreen": 0,
  "invertfanpolarity": 1,
  "autofanspeed": 1,
  "fanspeed": 60,
  "autotune": 1,
  "presetName": "efficiency"
}
```

**Response Example:**
```json
{
  "status": "success",
  "message": "Settings updated successfully",
  "updatedSettings": {
    "frequency": 500,
    "coreVoltage": 1200,
    "autofanspeed": 1,
    "fanspeed": 60,
    "stratumURL": "stratum+tcp://newpool.example.com",
    "stratumPort": 4334,
    "stratumUser": "newuser.worker",
    "stratumPassword": "***",
    "hostname": "my-miner",
    "presetName": "efficiency",
    "presetApplied": true
  },
  "timestamp": 1706798400
}
```

**Response Fields:**
- `status`: "success" indicates all settings were processed successfully
- `message`: Human-readable status message
- `updatedSettings`: Object containing only the settings that were actually changed
- `timestamp`: Unix timestamp of when the update occurred

**Notes:**
- Only settings that were included in the request and successfully updated are returned in `updatedSettings`
- Passwords are masked with "***" in the response for security
- If a preset is applied, `presetApplied` indicates whether it was successful
- The response is logged to the database as a settings update event

#### OPTIONS `/api/system`
Get allowed methods for system endpoint.

### System Control

#### OPTIONS `/api/system/restart`
Get allowed methods for restart endpoint (restart functionality currently commented out).

#### POST `/api/system/factory-reset`
Clear all owner settings and restart into first-start setup. Used by the factory's last QA step and by support.

**Request body (required):**
```json
{ "confirm": "factory-reset" }
```

- Clears Wi-Fi, hostname, both pools and payout addresses, best difficulty, theme and every other owner setting.
- Keeps the factory identity: ASIC model, device model, board version, serial, build date, and the factory tuning (frequency, voltage, fan, screen, autotune preset). These return to their factory values from the copy saved in the NVS namespace `factory`.
- Keeps the lifetime health records (highest frequency, voltage and temperature; overheat, overvolt and overpower counts).
- Sets `selftest` to 0, so the self test does not run for the owner.
- On a Touch, tells the display over BAP (register `0xFD`) to wipe its own settings.
- Returns 400 without the confirm field, 401 from a network that is not allowed, 500 if the factory copy is missing.

**Response Example:**
```json
{ "status": "success", "message": "Settings cleared. The device will restart into setup." }
```

### Theme Management

#### GET `/api/themes`
Get list of available themes.

**Response Example:**
```json
{
  "themes": [
    {
      "name": "THEME_ACS_DEFAULT",
      "description": "ACS Default green theme",
      "version": "1.0"
    },
    {
      "name": "THEME_BITAXE_RED", 
      "description": "Bitaxe red theme",
      "version": "1.0"
    },
    {
      "name": "THEME_SOLO_MINING_CO",
      "description": "Solo Mining Co theme",
      "version": "1.0"
    }
  ],
  "lastUpdated": 1706798400
}
```

#### GET `/api/themes/current`
Get current active theme configuration.

**Response Example:**
```json
{
  "themeName": "THEME_ACS_DEFAULT",
  "primaryColor": "#A7F3D0",
  "secondaryColor": "#A7F3D0", 
  "backgroundColor": "#161F1B",
  "textColor": "#A7F3D0",
  "borderColor": "#A7F3D0"
}
```

#### PATCH `/api/themes/{themeName}`
Change active theme.

**Path Parameters:**
- `themeName`: Theme identifier (e.g., "THEME_BITAXE_RED")

**Response Example:**
```json
{
  "themeName": "THEME_BITAXE_RED",
  "primaryColor": "#F80421",
  "secondaryColor": "#FC4D62",
  "backgroundColor": "#070D17", 
  "textColor": "#F80421",
  "borderColor": "#FC4D62"
}
```

#### OPTIONS `/api/themes`
Get allowed methods for themes endpoint.

### Event Logging

#### Event fields
Every event in the three logs below has these fields. Events written by older firmware have only
`timestamp`, `type`, `level`, `message` and `data`.

| Field | Meaning |
|---|---|
| `timestamp` | Unix seconds. Below 1700000000 means the clock was not set yet (no NTP). |
| `boot` | Boot number of the session that wrote the event (from `/api/system/diagnostics`). |
| `seq` | Event number in that boot. `boot` and `seq` together are the event id (`"14-8"`). |
| `uptime` | Seconds since that boot. |
| `type` | Area: `system`, `power`, `network`, `mining`, `settings`, `theme`. |
| `level` | `debug`, `info`, `warning`, `error` or `critical`. The firmware writes `"warn"` as `"warning"`. |
| `message` | What happened, in one line. |
| `data` | Details for this kind of event (object or string), if any. |
| `ctx` | The miner at that moment: `fw`, `freeHeap` (bytes), `rssi` (dBm), and once the miner runs `temp` and `vrTemp` (°C), `fanRpm`, `fanPct`, `frequency` (MHz), `voltage` (input mV), `power` (W), `hashRate` (GH/s), `pool` (`primary` or `fallback`), `overheat` (bool). Cached values only. |

Limits: the recent log keeps the newest 100 events, the error log 200 and the critical log 100.
`totalErrors` and `totalCritical` count every event since the log was last cleared.
An error or critical event is in the recent log and in its own log with the same `boot` and `seq`.

The live console (`/api/ws`, one browser at a time) streams the raw ESP-IDF log. It hides the
pool user and password of `mining.authorize`, shortens the user in `mining.submit` and hides
`Password: ...` values.

#### GET `/api/logs/recent`
Get recent system event logs.

**Query Parameters:**
- `limit` (optional): Maximum number of events to return (default: 50, max: 100)

**Response Example:**
```json
{
  "events": [
    {
      "timestamp": 1706798400,
      "type": "system",
      "level": "info",
      "message": "System started",
      "data": {"bootTime": 1706798400}
    },
    {
      "timestamp": 1706798460,
      "type": "theme",
      "level": "info", 
      "message": "Theme changed",
      "data": {"previousTheme": "THEME_ACS_DEFAULT", "newTheme": "THEME_BITAXE_RED"}
    },
    {
      "timestamp": 1706798520,
      "type": "mining",
      "level": "info",
      "message": "Mining status update",
      "data": {"hashrate": 120.5, "temperature": 65}
    }
  ],
  "count": 3
}
```

#### GET `/api/logs/error`
Get persistent error logs (errors and critical events only).

**Query Parameters:**
- `limit` (optional): Maximum number of errors to return (default: all errors)

**Response Example:**
```json
{
  "errors": [
    {
      "timestamp": 1706798600,
      "type": "system",
      "level": "error",
      "message": "ASIC communication failed",
      "data": {"attempts": 3, "lastResponse": "timeout"}
    },
    {
      "timestamp": 1706798700,
      "type": "network",
      "level": "critical",
      "message": "Pool connection lost",
      "data": {"reconnectAttempts": 5, "poolUrl": "stratum+tcp://pool.example.com"}
    }
  ],
  "count": 2,
  "totalErrors": 15,
  "lastError": 1706798700
}
```

#### GET `/api/logs/critical`
Get persistent critical logs (critical events only).

**Query Parameters:**
- `limit` (optional): Maximum number of critical events to return (default: all critical events)

**Response Example:**
```json
{
  "critical": [
    {
      "timestamp": 1706798600,
      "type": "power",
      "level": "critical",
      "message": "Overheat mode activated",
      "data": {"chipTemp": 85.0, "threshold": 80, "device": "DEVICE_MAX"}
    },
    {
      "timestamp": 1706798700,
      "type": "system",
      "level": "critical",
      "message": "Hardware failure detected",
      "data": {"component": "ASIC", "errorCode": "0xFF"}
    }
  ],
  "count": 2,
  "totalCritical": 8,
  "lastCritical": 1706798700
}
```

**Key Features:**
- **Critical-Only**: Only contains events with "critical" level
- **Triple Logging**: Critical events are automatically logged to recent logs, error logs, AND critical logs
- **Dedicated Storage**: Separate persistent storage for the most severe issues
- **Emergency Monitoring**: Designed for tracking system-threatening events

**Event Types:**
- `system`: System-level events (startup, shutdown, errors)
- `theme`: Theme change events
- `mining`: Mining-related events (hashrate, shares, etc.)
- `network`: Network connectivity events
- `power`: Power management events
- `user`: User-initiated actions

**Log Levels:**
- `debug`: Detailed debugging information
- `info`: General information messages
- `warning`: Warning conditions
- `error`: Error conditions
- `critical`: Critical system errors

### Firmware Updates

#### POST `/api/system/OTA`
Upload new firmware for over-the-air update.

**Content-Type:** `application/octet-stream`
**Body:** Binary firmware file

**Response:** 
- Success: "Firmware update complete, rebooting now!"
- Error: HTTP error with description

**Notes:**
- Not allowed in AP mode
- Device will reboot after successful update
- Validates firmware before applying
- Boots only an image whose project name matches the running firmware (`esp-miner`). Display (LCD) firmware, `ESP32_Bitaxe_Display`, is a valid ESP32-S3 image too; it gets HTTP 400 "This file is not miner firmware..." and the miner keeps its current firmware.
- An invalid image gets HTTP 400 "Not a valid miner firmware file".

#### POST `/api/system/OTAWWW`
Upload new web UI files to update the web interface.

**Content-Type:** `application/octet-stream`
**Body:** Binary SPIFFS image file

**Response:**
- Success: "WWW update complete"
- Error: HTTP error with description

**Notes:**
- Not allowed in AP mode
- Updates the www partition with new web interface files
- The body must be exactly the www partition size (2 MB, as `www.bin` is built). Any other size gets HTTP 400 "This file is not the web app (www.bin)" before the partition is erased.

### WebSocket

#### GET `/api/ws`
WebSocket connection for real-time log streaming.

**Protocol:** WebSocket
**Usage:** Provides real-time streaming of system logs

**Connection Example:**
```javascript
const ws = new WebSocket('ws://192.168.1.100/api/ws');
ws.onmessage = function(event) {
    console.log('Log:', event.data);
};
```

### Recovery Mode

#### GET `/recovery`
Access recovery mode interface.

**Response:** HTML recovery page

**Usage:** Accessible when the main web interface fails to load

### Static Files

#### GET `/*`
Serve static web interface files.

**Response:** HTML, CSS, JavaScript, images, etc.

**Notes:**
- Serves compressed (.gz) files when available
- Automatically redirects to root for captive portal detection
- Sets appropriate content types and caching headers

## Error Handling

### HTTP Status Codes

- **200 OK**: Successful request
- **302 Temporary Redirect**: Redirect to captive portal
- **400 Bad Request**: Invalid request data
- **401 Unauthorized**: Access denied (network restriction)
- **404 Not Found**: Endpoint not found (redirects to captive portal)
- **500 Internal Server Error**: Server error

### Error Response Format

```json
{
  "error": "Error description"
}
```

## Rate Limiting

No explicit rate limiting is implemented, but the server has limits on:
- Maximum 10 concurrent connections
- Maximum 20 URI handlers
- Request timeout handling

## Security Considerations

1. **Network Access**: API access is restricted to private IP ranges in STA mode
2. **AP Mode Protection**: Full access only when device is in AP mode
3. **Input Validation**: JSON parsing with error handling
4. **Firmware Validation**: OTA updates include validation before applying
5. **Memory Protection**: Bounded input sizes and memory allocation

## Usage Examples

### JavaScript/Fetch API

```javascript
// Get system info
const response = await fetch('/api/system/info');
const systemInfo = await response.json();
console.log('Hash rate:', systemInfo.hashRate);

// Change theme
await fetch('/api/themes/THEME_BITAXE_RED', {
    method: 'PATCH'
});

// Update configuration
const updateResponse = await fetch('/api/system', {
    method: 'PATCH',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
        frequency: 550,
        coreVoltage: 1250
    })
});
const updateResult = await updateResponse.json();
console.log('Update status:', updateResult.status);
console.log('Updated settings:', updateResult.updatedSettings);

// Get recent logs
const logs = await fetch('/api/logs/recent?limit=10');
const logData = await logs.json();
console.log('Recent events:', logData.events);

// Get error logs
const errorLogs = await fetch('/api/logs/error?limit=20');
const errorData = await errorLogs.json();
console.log('Error events:', errorData.errors);
console.log('Total errors:', errorData.totalErrors);

// Get critical logs
const criticalLogs = await fetch('/api/logs/critical?limit=10');
const criticalData = await criticalLogs.json();
console.log('Critical events:', criticalData.critical);
console.log('Total critical:', criticalData.totalCritical);
```

### cURL Examples

```bash
# Get system information
curl -X GET http://192.168.1.100/api/system/info

# Change theme
curl -X PATCH http://192.168.1.100/api/themes/THEME_BITAXE_RED

# Update configuration
curl -X PATCH http://192.168.1.100/api/system \
  -H "Content-Type: application/json" \
  -d '{"frequency": 550, "coreVoltage": 1250}'

# Get recent logs
curl -X GET "http://192.168.1.100/api/logs/recent?limit=20"

# Get error logs
curl -X GET "http://192.168.1.100/api/logs/error?limit=50"

# Get critical logs
curl -X GET "http://192.168.1.100/api/logs/critical?limit=25"

# Upload firmware (example)
curl -X POST http://192.168.1.100/api/system/OTA \
  --data-binary @firmware.bin \
  -H "Content-Type: application/octet-stream"
``` 