# acs-esp-miner

ESP-IDF firmware for ACS Bitaxe miners (fork of bitaxeorg/ESP-Miner, remote `upstream`).
Target: esp32s3. Toolchain: ESP-IDF v5.4 (pinned in `.devcontainer/Dockerfile` and CI).
The device serves a Preact + Vite + Tailwind web UI from the `www` SPIFFS partition.

## Layout

- `main/` — firmware app; `main/http_server/http_server.c` registers the HTTP API handlers
- `main/http_server/acs-os/` — web UI (Preact); `main/http_server/APIreadme.md` documents the API
- `components/` — `asic`, `stratum`, `connect`, `dns_server`; unit tests live in `components/*/test/`
- `test/` — ESP-IDF Unity test app that runs the component tests on a board
- `partitions.csv` — `www` is 2 MB SPIFFS; CI fails if the web bundle exceeds 75% of it

## Commands

Hardware-free (safe to run without asking):

| Task | Command |
|------|---------|
| Firmware build (also builds the web UI via `main/CMakeLists.txt`) | `idf.py build` |
| Merged factory image | `idf.py build && ./merge_bin.sh ./esp-miner-merged.bin` |
| Static analysis (clang-tidy with `.clang-tidy`; report in `warnings.txt`, ~550 warnings today) | `./clang_check.sh` |
| Web UI install | `cd main/http_server/acs-os && npm ci` |
| Web UI type check | `npm run typecheck` (in `acs-os/`) |
| Web UI tests (Vitest) | `npm test` (in `acs-os/`) |
| Web UI build | `npm run build` (in `acs-os/`; output in `dist/acs-os/`, gzipped) |
| Web UI lint | `npm run lint` (in `acs-os/`; currently 40 errors, not in CI yet) |
| Web UI format | `npm run format:check` / `npm run format` (in `acs-os/`; tree not yet formatted) |

Needs a board attached (ask before running):

| Task | Command |
|------|---------|
| Flash and monitor | `idf.py -p <PORT> flash monitor` |
| Flash image + config | `bitaxetool --config ./config-xxx.cvs --firmware ./esp-miner-merged.bin` |
| Component unit tests (on target) | `cd test && idf.py -DTEST_COMPONENTS="asic stratum" build flash monitor` |

## Notes

- `test/CMakeLists.txt` defaults `TEST_COMPONENTS` to `"bm1397 stratum"`; `bm1397` no longer exists, so pass the list explicitly.
- Use `./clang_check.sh`, never a bare `idf.py clang-check`. Bare, pyclang passes its own `-checks` and `-header-filter`, which override `.clang-tidy`. It also needs clang compile commands, so the script configures `build/clang` with its own sdkconfig; `IDF_TOOLCHAIN=clang` on the main build would switch the root `sdkconfig` to clang.
- CI sets `GITHUB_ACTIONS=true`, which makes `main/CMakeLists.txt` use the prebuilt `acs-os/dist` instead of running npm.
- Commit `acs-os/package-lock.json` with any dependency change: CI uses `npm ci`.
