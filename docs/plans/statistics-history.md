# Plan: On-device statistics history

**Type**: New Feature
**Status**: In Progress — decisions A1–A3 made 2026-12-08
**Created**: 2026-12-07
**Branch**: `feat/statistics-history` (from `staging`, after the Overview PR merges)

## Problem Statement

The Overview chart shows only what this browser recorded while the page was open. A new browser, a second user, or a phone shows an empty chart. The longest range is 6 hours, because the browser cannot keep more without the page open.

The firmware keeps no useful history. `GLOBAL_STATE->SYSTEM_MODULE.historical_hashrate` holds 100 entries for the hashrate average, not for display.

The Analytics page also shows "PSRAM: No" on every board. `GET_system_info` never emits `isPSRAMAvailable`.

## Proposed Solution

1. The firmware samples five values once a minute into a ring buffer: hashrate, ASIC temp, VR temp, power and fan speed.
2. The ring buffer holds 1,440 rows (24 hours) in PSRAM. Without PSRAM it holds a shorter window in internal RAM.
3. A new endpoint, `GET /api/system/statistics`, serves the buffer. Its JSON shape matches upstream ESP-Miner's endpoint of the same name.
4. `/api/system/info` adds `isPSRAMAvailable` and `statsWindowSeconds`.
5. The Overview chart loads the buffer once, merges it with the browser history, and offers 12 h and 24 h ranges.

## Acceptance Criteria

- [ ] `GET /api/system/statistics` returns `{"currentTimestamp", "labels", "statistics"}` with rows in time order, oldest first.
- [ ] `?columns=hashRate,temp` returns only those columns plus `timestamp`. An unknown column name is ignored.
- [ ] A board with PSRAM keeps 1,440 rows. Row 1,441 overwrites the oldest row.
- [ ] A board without PSRAM still serves the endpoint, with a shorter window. It does not crash or fail to boot.
- [ ] `/api/system/info` reports `isPSRAMAvailable` as 1 or 0. The Analytics page shows the true value.
- [x] After a page load, the Overview chart shows the device history at once, with no wait for polls.
- [x] The range control offers 30 min, 1 h, 2 h, 4 h, 6 h, 12 h and 24 h.
- [ ] Time when the miner was off or rebooting shows as a gap, not as a joined line.
- [ ] The web bundle stays under 75 % of the `www` partition (the CI check).
- [ ] The free internal heap after boot drops by less than 4 KB on a board with PSRAM.

## Out of Scope

- History that survives a reboot (no flash writes: wear and flash size).
- A WebSocket live stream (upstream `/api/ws/live`). Overview keeps its 10 s poll.
- A setting to change the sample rate or turn the feature off (see A4).
- Charts for temperature, power or fan on Overview. The endpoint serves them; a later page can draw them.
- Pool response time, error rate and other upstream columns that our firmware does not compute.
- A cherry-pick of upstream code. Our fork is 706 commits behind and uses cJSON, not yyjson.

## Technical Approach

**Firmware.** A new module `main/tasks/statistics_task.c` owns the ring buffer and a sampler task. The task wakes every 60 s and copies five values from `GLOBAL_STATE` into the next row, under a mutex. The HTTP handler takes the same mutex, copies the rows it needs, releases the mutex, and builds the JSON.

Each row stores numbers, not preformatted strings:

```c
typedef struct {
    uint32_t uptime_s;     // seconds since boot when sampled
    float    hashrate;     // GH/s
    float    asic_temp;    // °C
    float    vr_temp;      // °C
    float    power;        // W
    uint16_t fan_rpm;
} statistics_row_t;        // 24 bytes; 1,440 rows = 34.6 KB
```

`currentTimestamp` and the row timestamps are milliseconds since boot, as upstream sends them. The browser converts them to wall-clock time with `Date.now() - currentTimestamp + rowTimestamp`.

The JSON for 1,440 rows × 6 columns is about 100 KB. The handler streams it with `httpd_resp_send_chunk` in blocks of rows. It never builds the whole document in one cJSON tree.

**Web UI.** `history.ts` gets a pure function `parseStatistics(json, nowMs)` that returns `Reading[]`. `Overview.tsx` calls the endpoint once on mount and merges the result into the history. `CHART_RANGES` gains 12 h and 24 h; `RETENTION_SECONDS` follows the longest range. `toSeries` keeps 180 slots, so 24 h uses 8-minute slots.

**Key Files:**

- `main/tasks/statistics_task.c`, `statistics_task.h` (new) — ring buffer, sampler task, row copy-out
- `main/main.c` — create the sampler task next to `POWER_MANAGEMENT_task`
- `main/CMakeLists.txt` — add the new source file
- `main/http_server/http_server.c` — `GET_system_statistics` handler, `isPSRAMAvailable` and `statsWindowSeconds` in `GET_system_info`
- `main/http_server/APIreadme.md` — document the endpoint
- `components/` or `test/` — Unity tests for the ring buffer (see A6)
- `main/http_server/acs-os/src/components/Chart/history.ts` — ranges, `parseStatistics`, merge
- `main/http_server/acs-os/src/pages/Home/Overview.tsx` — fetch once on mount
- `main/http_server/acs-os/src/components/Chart/ChartCard.tsx` — footnote text
- `main/http_server/acs-os/src/utils/types/systemInfo.ts` — `statsWindowSeconds`

## Reuse Map

| Source | What to Reuse | How |
|--------|---------------|-----|
| upstream `main/tasks/statistics_task.c` (bitaxeorg/ESP-Miner, PR #898, GPL-3.0) | Ring buffer index logic, PSRAM allocation with `heap_caps_malloc(MALLOC_CAP_SPIRAM)`, mutex pattern | copy-and-adapt, keep GPL credit in the file header |
| upstream `GET /api/system/statistics` | Response shape: `currentTimestamp`, `labels`, `statistics`, `?columns=` | follow-pattern |
| `main/http_server/http_server.c` `GET_system_info` (line ~640) | cJSON object build, `set_cors_headers`, handler registration | follow-pattern |
| `main/self_test/self_test.c:295` | `esp_psram_is_initialized()` check | import |
| `main/tasks/power_management_task.h` | `chip_temp_avg`, `vr_temp`, `power`, `fan_rpm` fields | import |
| `GLOBAL_STATE->SYSTEM_MODULE.current_hashrate` | Hashrate source | import |
| `acs-os/src/components/Chart/history.ts` | `Reading`, `CHART_RANGES`, `toSeries`, `hideGaps`, `parseReadings` | extend |
| `acs-os/src/components/Chart/ChartCard.tsx` | Range control, empty state | extend |
| `acs-os/src/pages/Analytics/index.tsx:157` | Already reads `isPSRAMAvailable`; needs no change | import |

## Constraints

- DO NOT cherry-pick upstream commits. Port the buffer logic by hand into cJSON and our `GLOBAL_STATE`.
- DO NOT add yyjson or any new component dependency.
- DO NOT build the whole statistics response as one cJSON tree. Stream it in chunks.
- DO NOT hold the mutex while the handler sends data over the socket.
- DO NOT write samples to NVS or flash.
- DO NOT replace the browser history in `history.ts`. Merge device rows into it, so readings between samples stay.
- DO NOT rebuild `toSeries` or `hideGaps`. Extend `CHART_RANGES` only.
- `max_uri_handlers` is 20 and 16 are registered. One more handler fits; do not raise the limit.
- Keep the GPL-3.0 credit to bitaxeorg/ESP-Miner in the new C file header.

---

## Assumptions & Open Decisions

**Decided** (2026-12-08):

| #  | Decision | Default in this draft | Alternative | Why this default |
| -- | -------- | --------------------- | ----------- | ---------------- |
| A1 | Window and sample rate | Decided: 24 h at 1 sample per minute (1,440 rows) | 12 h at 30 s, or 48 h at 2 min | Covers a full day. 1 min matches the 8-minute slots that 24 h draws. |
| A2 | Board without PSRAM | Decided: keep 2 h (120 rows, 2.9 KB) in internal RAM | Turn the feature off and return an empty array, as upstream does | A short window still fills a fresh browser. 2.9 KB is safe for the heap. |
| A3 | Endpoint compatibility | Decided: same path and JSON shape as upstream, our own column names | Our own shape (for example, an object per row) | Tools that read upstream Bitaxe stats can read ours. Column names differ only where our fields differ. |

**Defaults** — leave them unless one is wrong:

| #  | Decision | Default in this draft | Alternative | Why this default |
| -- | -------- | --------------------- | ----------- | ---------------- |
| A4 | On or off by default | Always on; no setting | NVS `statsFrequency`, as upstream (off by default) | You asked for on by default. A setting adds a Settings story with no current need. |
| A5 | Row storage | Numbers (24-byte struct) | Preformatted strings, as upstream (about 120 bytes per row) | Five times smaller. cJSON formats the numbers at send time. |
| A6 | Where ring buffer tests live | Split the buffer into a pure C file and test it in the `test/` Unity app | Test only on a board by hand | The buffer logic has no hardware dependency. Unity tests catch wrap-around errors. |
| A7 | Timestamps | Milliseconds since boot, as upstream | Wall-clock time from SNTP | The firmware has no reliable clock without SNTP. The browser converts. |
| A8 | First sample | 60 s after boot, then every 60 s | Sample at once on boot | Hashrate is 0 for the first minute. A first row at 0 would draw a false dip. |
| A9 | Values while not mining | Sample anyway; hashrate is 0 | Skip the row | A zero shows that the miner stopped. A skipped row would look like a reboot gap. |
| A10 | Merge rule in the browser | Device rows replace browser readings in the same minute; browser readings in later minutes stay | Device rows only | The browser polls every 10 s, so its last few minutes are finer than the device's. |
| A11 | Older firmware without the endpoint | The fetch fails quietly; the chart uses browser history only | Show an error | The web UI can update apart from the firmware (`/api/system/OTAWWW`). |
| A12 | `statsWindowSeconds` in `/api/system/info` | Add it; the footnote reads "This miner keeps the last 24 hours" | Hard-code 24 h in the UI | Boards without PSRAM keep 2 h. The UI must say the true window. |
| A13 | Plan type | New Feature | Improvement to the Overview chart | Most of the work is a new firmware module. |
| A14 | Dependency on the Overview PR | Branch from `staging` after `feat/overview-status-first` merges | Stack on that branch | Web stories edit files that exist only on that branch. |

## Implementation Checklist

### Phase 1: Firmware

- [x] **Fix** Emit `isPSRAMAvailable` in `/api/system/info`
  - Files: `main/http_server/http_server.c`
  - Test: `curl /api/system/info` shows `"isPSRAMAvailable":1` on a board with PSRAM. Analytics shows "Yes".

- [x] **Core** Ring buffer module with Unity tests
  - Files: `components/statistics/` (pure C, no FreeRTOS) with `test/` Unity cases. Moved from `main/tasks/`: the `test/` app sees only `components/`.
  - Test: Unity cases for empty, partial, exactly full, wrap-around by one, and copy-out in time order. Each case fails with the wrap logic reversed.

- [x] **Core** Sampler task and allocation
  - Files: `main/tasks/statistics_task.c`, `statistics_task.h`, `main/main.c`, `main/CMakeLists.txt`. Uses a periodic `esp_timer`, not a FreeRTOS task: no stack to allocate.
  - Test: `idf.py build` passes. On a board, the log shows the window (24 h or 2 h) and the allocation type. Free internal heap drops by less than 4 KB with PSRAM.

- [x] **Core** `GET /api/system/statistics` handler with `?columns=`
  - Files: `main/http_server/http_server.c`
  - Test: `curl` returns valid JSON (`jq .` passes). Row count grows by 1 each minute. `?columns=temp` returns two labels. The response streams in chunks.

- [x] **Docs** Document the endpoint and the new info fields
  - Files: `main/http_server/APIreadme.md`
  - Test: The doc lists the path, the query parameter, an example response, the columns and their units.

### Phase 2: Web UI

- [x] **Core** Parse and merge device history
  - Files: `acs-os/src/components/Chart/history.ts`, `__tests__/history.test.ts`
  - Test: Vitest cases convert boot-relative ms to Unix seconds, drop rows with bad values, and merge per rule A10.

- [x] **UI** 12 h and 24 h ranges, backfill on mount, honest footnote
  - Files: `history.ts`, `ChartCard.tsx`, `pages/Home/Overview.tsx`, `utils/types/systemInfo.ts`
  - Test: Vitest for the new ranges (24 h → 480 s slots). In the dev server with the mock API, a fresh browser shows 24 h of data at once. The select and the segmented control fit at 320 px and 768 px.

### Phase 3: Verification

- [ ] **Test** Board verification
  - Files: none (record results in the Progress Log)
  - Board checks moved here from US-1, US-3 and US-4: `isPSRAMAvailable` is 1 and Analytics shows "Yes"; the boot log shows the window and allocation; free internal heap drops by less than 4 KB; rows grow by 1 a minute; `?columns=temp` gives two labels.
  - On-target Unity run: `cd test && idf.py -DCOMPONENTS="main statistics unity" -DTEST_COMPONENTS=statistics build flash monitor`.
  - Test: Flash a board with PSRAM. Run it 25 hours. Confirm 1,440 rows, the wrap, and a gap after a reboot. Flash or simulate a board without PSRAM and confirm a 2 h window and a normal boot. Confirm `npm run build` stays under the 75 % `www` limit.

---

## Progress Log

| Date | Item | Commit | Notes |
| ---- | ---- | ------ | ----- |
| 2026-12-08 | US-2 ring buffer and JSON rows | `51c1b7df` | 15 Unity cases pass on the host (IDF Unity + scratch shim). Three wrap mutants each fail. The `test/` app builds for esp32s3 with `-DCOMPONENTS="main statistics unity"`. |
| 2026-12-08 | US-1, US-3, US-4, US-5 firmware and docs | `945626ba` | `idf.py build` passes, no new warnings. Route is handler 19 of 20; `/*` stays last. Board checks are in US-8. |
| 2026-12-08 | US-6, US-7 web UI | `32a756bd` | Typecheck, lint, 46 Vitest tests pass. Bundle 304 KB (15 % of `www`). US-7 stays open: the 320 px / 768 px check in a browser is not done yet. |
| 2026-12-08 | Found: `test/` app broken on staging | — | `components/asic` needs `CONFIG_GPIO_ASIC_RESET` from main's Kconfig. Fails for every `TEST_COMPONENTS`. CI does not build `test/`. Not fixed here. |
| 2026-12-09 | US-7 browser review (mock history) | `dc074528` | Footnote and 768 px buttons pass. Fixed: the backfill ran once at mount and never retried, so a miner unreachable at page load left the chart empty; it now waits for `statsWindowSeconds` and retries on each poll. Fixed: the 320 px menu arrow, now a drawn chevron. US-7 stays open until the full-range fill is seen after the fix. |
| 2026-12-09 | US-7 closed; Overview header | this commit | Headless Chromium against the mock: 6 h and 24 h fill at once, 320 px menu has no sideways scroll. Status strip moves beside the title from 1400 px (new `wide` breakpoint) and stays on one line from 1100 px; a long pool address truncates instead. |

---

_Generated by `/create-plan`. Execute with `/iterate`. Firmware stories need a board: ask before flashing._

<!-- PLAN_JSON
{
  "name": "statistics-history",
  "type": "feature",
  "status": "in_progress",
  "branch": "feat/statistics-history",
  "stories": [
    {"id": "US-1", "title": "Emit isPSRAMAvailable in /api/system/info", "type": "fix", "files": ["main/http_server/http_server.c"], "dependsOn": [], "needsBoard": true, "passes": true},
    {"id": "US-2", "title": "Ring buffer module with Unity tests", "type": "core", "files": ["components/statistics/"], "dependsOn": [], "needsBoard": false, "passes": true},
    {"id": "US-3", "title": "Sampler task and allocation", "type": "core", "files": ["main/tasks/statistics_task.c", "main/tasks/statistics_task.h", "main/main.c", "main/CMakeLists.txt"], "dependsOn": ["US-2"], "needsBoard": true, "passes": true},
    {"id": "US-4", "title": "GET /api/system/statistics handler", "type": "core", "files": ["main/http_server/http_server.c"], "dependsOn": ["US-3"], "needsBoard": true, "passes": true},
    {"id": "US-5", "title": "Document the endpoint", "type": "docs", "files": ["main/http_server/APIreadme.md"], "dependsOn": ["US-4"], "needsBoard": false, "passes": true},
    {"id": "US-6", "title": "Parse and merge device history", "type": "core", "files": ["main/http_server/acs-os/src/components/Chart/history.ts"], "dependsOn": [], "needsBoard": false, "passes": true},
    {"id": "US-7", "title": "12 h and 24 h ranges, backfill on mount", "type": "ui", "files": ["main/http_server/acs-os/src/components/Chart/history.ts", "main/http_server/acs-os/src/components/Chart/ChartCard.tsx", "main/http_server/acs-os/src/pages/Home/Overview.tsx", "main/http_server/acs-os/src/utils/types/systemInfo.ts"], "dependsOn": ["US-6"], "needsBoard": false, "passes": true},
    {"id": "US-8", "title": "Board verification", "type": "test", "files": [], "dependsOn": ["US-4", "US-7"], "needsBoard": true, "passes": false}
  ]
}
PLAN_JSON -->

<!-- PLAN_META {"created": "2026-12-07", "estimate": "2h 24m on Opus 5.5, plus a 25-hour board soak", "needsYourCall": [], "decided": ["A1", "A2", "A3"]} -->
